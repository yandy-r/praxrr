import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { logger } from '#logger/logger.ts';
import { stage, commit, configureIdentity } from '#utils/git/write.ts';
import { execGit } from '#utils/git/exec.ts';
import { getStatus } from '#utils/git/read.ts';
import { classifyGitFetchFailure } from '#utils/git/errors.ts';
import { withDatabaseOverrideLock } from '../core/databaseLock.ts';
import { compile } from '../database/compiler.ts';
import { buildExportSnapshotCache, deriveEntityChanges, loadOpMetadatas } from './exportSnapshot.ts';
import { removeSnapshotEntityYaml, writeSnapshotEntityYaml } from './snapshotEntityFiles.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { GIT_STALL_LIMIT_ARGS, runPreflight, validateExportFilePaths } from './exportPreflight.ts';
import { buildExportPlan, EXPORTED_SQL_DIR } from './exportPlan.ts';
import type { ExportFailure, ExportPlan, ExportResult, PreviewResult } from './exportTypes.ts';

export { fetchRemoteBranch, getAheadBehind, validateExportFilePaths } from './exportPreflight.ts';
export { nextExportOpNumber } from './exportPlan.ts';

const EXPORT_FAILED_MESSAGE = 'Failed to export changes. Check the server logs for details.';

const PUSH_FAILURE_MESSAGES = {
  auth:
    'Git push failed: the remote repository rejected the credentials or denied write access. ' +
    'Check the personal access token in the database settings.',
  network: 'Git push failed: the remote repository could not be reached. Check network access and try again.',
};

/** A push the user can fix. `message` is pre-authored; `cause` is the raw git error for the log. */
class ExportPushError extends Error {}

function rejected(error: string): ExportFailure {
  return { success: false, kind: 'rejected', error };
}

async function cloneForExport(sourcePath: string, targetPath: string, workdir: string): Promise<void> {
  await execGit(['clone', '--quiet', sourcePath, targetPath], workdir);
}

async function pushHeadToBranch(repoPath: string, branch: string, personalAccessToken?: string): Promise<void> {
  try {
    await execGit([...GIT_STALL_LIMIT_ARGS, 'push', 'origin', `HEAD:refs/heads/${branch}`], repoPath, {
      personalAccessToken,
    });
  } catch (error) {
    const kind = classifyGitFetchFailure(error instanceof Error ? error.message : String(error));
    if (kind === 'unknown') throw error;
    throw new ExportPushError(PUSH_FAILURE_MESSAGES[kind], { cause: error });
  }
}

export async function previewDraftOps(
  databaseId: number,
  opIds: number[],
  message: string,
  filePaths: string[] = []
): Promise<PreviewResult> {
  const database = databaseInstancesQueries.getById(databaseId);
  if (!database) {
    return rejected('Database not found');
  }

  if (opIds.length === 0 && filePaths.length === 0) {
    return rejected('No changes selected');
  }

  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return rejected('Commit message is required');
  }

  const preflight = await runPreflight(databaseId);
  const gitIdentity = {
    name: database.git_user_name?.trim() ?? '',
    email: database.git_user_email?.trim() ?? '',
  };

  if (!preflight.ok) {
    return {
      success: true,
      preview: {
        ok: false,
        errors: preflight.errors,
        checks: preflight.checks,
        status: preflight.status,
        commitMessage: trimmedMessage,
        gitIdentity,
      },
    };
  }

  const filePathError = await validateExportFilePaths(database.local_path, filePaths, preflight.status);
  if (filePathError) {
    return rejected(filePathError);
  }

  let plan: ExportPlan | null = null;
  if (opIds.length > 0) {
    const planResult = await buildExportPlan(databaseId, opIds, trimmedMessage, database.local_path);
    if (!planResult.success) {
      return rejected(planResult.error);
    }
    plan = planResult.plan;
  }

  return {
    success: true,
    preview: {
      ok: true,
      errors: [],
      checks: preflight.checks,
      status: preflight.status,
      filename: plan?.filename,
      filepath: plan?.filepath,
      content: plan?.fileContent,
      contentHash: plan?.contentHash,
      opIds: plan?.opIds,
      opCount: plan?.opIds.length ?? 0,
      filePaths: filePaths.length > 0 ? filePaths : undefined,
      exportedAt: plan?.exportedAt,
      commitMessage: trimmedMessage,
      gitIdentity,
    },
  };
}

/**
 * Commit and push the selected drafts, then supersede them. Holds the per-database writer lock from
 * planning to bookkeeping, so an op edited or dropped meanwhile is never marked as exported.
 */
export function exportDraftOps(
  databaseId: number,
  opIds: number[],
  message: string,
  exportedAtOverride?: string | null,
  filePaths: string[] = []
): Promise<ExportResult> {
  return withDatabaseOverrideLock(databaseId, () =>
    exportDraftOpsLocked(databaseId, opIds, message, exportedAtOverride, filePaths)
  );
}

async function exportDraftOpsLocked(
  databaseId: number,
  opIds: number[],
  message: string,
  exportedAtOverride: string | null | undefined,
  filePaths: string[]
): Promise<ExportResult> {
  const database = databaseInstancesQueries.getById(databaseId);
  if (!database) {
    return rejected('Database not found');
  }

  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return rejected('Commit message is required');
  }

  if (opIds.length === 0 && filePaths.length === 0) {
    return rejected('No changes selected');
  }

  const preflight = await runPreflight(databaseId);
  if (!preflight.ok) {
    return rejected(preflight.errors.length > 0 ? preflight.errors[0] : 'Export preflight failed');
  }

  const filePathError = await validateExportFilePaths(database.local_path, filePaths, preflight.status);
  if (filePathError) {
    return rejected(filePathError);
  }

  let plan: ExportPlan | null = null;
  if (opIds.length > 0) {
    const planResult = await buildExportPlan(
      databaseId,
      opIds,
      trimmedMessage,
      database.local_path,
      exportedAtOverride
    );
    if (!planResult.success) {
      return rejected(planResult.error);
    }
    plan = planResult.plan;
  }

  const gitUserName = database.git_user_name?.trim() ?? '';
  const gitUserEmail = database.git_user_email?.trim() ?? '';
  const branch = preflight.checks.branch ?? '';
  let personalAccessToken: string | undefined;
  try {
    personalAccessToken = await getDecryptedDatabasePersonalAccessToken(databaseId);
  } catch {
    return rejected('Failed to load personal access token');
  }
  if (!branch) {
    return rejected('Repository is not on a branch.');
  }

  try {
    const tempDir = await Deno.makeTempDir({ prefix: 'praxrr-export-' });
    const repoDir = `${tempDir}/repo`;
    let sourcePath = database.local_path;
    try {
      sourcePath = await Deno.realPath(database.local_path);
    } catch (error) {
      await logger.warn('Falling back to stored repository path after realPath resolution failure', {
        source: 'PCDExporter',
        meta: {
          databaseId,
          path: database.local_path,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      // fall back to the stored path
    }

    try {
      await cloneForExport(sourcePath, repoDir, tempDir);
      // Clean URL only: the token is supplied per command so it never lands in .git/config.
      await execGit(['remote', 'set-url', 'origin', database.repository_url], repoDir);

      const toStage: string[] = [];

      if (plan) {
        const filepath = `${repoDir}/${EXPORTED_SQL_DIR}/${plan.filename}`;
        await Deno.mkdir(`${repoDir}/${EXPORTED_SQL_DIR}`, { recursive: true });
        await Deno.writeTextFile(filepath, plan.fileContent);
        toStage.push(filepath);
      }

      // Copy file changes from source working tree to clone
      if (filePaths.length > 0) {
        for (const fp of filePaths) {
          const src = `${sourcePath}/${fp}`;
          const dest = `${repoDir}/${fp}`;
          // Tracked symlinks in the clone must not redirect the write outside it:
          // create parents one segment at a time and refuse any symlink on the way.
          let current = repoDir;
          for (const segment of fp.split('/')) {
            current = `${current}/${segment}`;
            const info = await Deno.lstat(current).catch(() => null);
            if (info?.isSymlink) throw new Error(`Invalid file path: ${JSON.stringify(fp)}`);
            if (!info && current !== dest) await Deno.mkdir(current);
          }
          // Re-check right before copying: the source may have changed since validation.
          const srcInfo = await Deno.lstat(src);
          if (!srcInfo.isFile || srcInfo.isSymlink) {
            throw new Error(`Invalid file path: ${JSON.stringify(fp)}`);
          }
          await Deno.copyFile(src, dest);
          toStage.push(dest);
        }
      }

      // Regenerate canonical entity YAML: import reads only entities/ YAML, so
      // the clone's tree must mirror the post-export state for every affected entity.
      // The snapshot replays published base ops plus exactly the selected drafts
      // (tweaks and user layers stay excluded: canonical upstream state only).
      if (plan) {
        const replayOpIds = new Set(
          pcdOpsQueries
            .listByDatabaseAndOrigin(databaseId, 'base')
            .filter((op) => op.state === 'published')
            .map((op) => op.id)
        );
        for (const op of plan.ops) replayOpIds.add(op.id);

        let snapshotCache: Awaited<ReturnType<typeof buildExportSnapshotCache>> | null = null;
        try {
          snapshotCache = await buildExportSnapshotCache(sourcePath, databaseId, replayOpIds);
          const { toWrite, toRemove } = deriveEntityChanges(
            loadOpMetadatas(databaseId, new Set(plan.ops.map((op) => op.id)))
          );
          for (const ref of toWrite) {
            toStage.push(await writeSnapshotEntityYaml(repoDir, snapshotCache, ref));
          }
          for (const ref of toRemove) {
            const removed = await removeSnapshotEntityYaml(repoDir, ref, databaseId);
            if (removed) toStage.push(removed);
          }
        } finally {
          snapshotCache?.close();
        }
      }

      await stage(repoDir, toStage);
      await configureIdentity(repoDir, gitUserName, gitUserEmail);
      await commit(repoDir, trimmedMessage);
      await pushHeadToBranch(repoDir, branch, personalAccessToken);
    } finally {
      try {
        await Deno.remove(tempDir, { recursive: true });
      } catch {
        // ignore cleanup failure
      }
    }

    try {
      // Restore exported files to committed state so pull can fast-forward.
      // The pull will bring in the commit we just pushed with the new content.
      if (filePaths.length > 0) {
        const trackedFiles: string[] = [];
        const untrackedFiles: string[] = [];
        const localStatus = await getStatus(database.local_path);
        const untrackedSet = new Set(localStatus.untracked);
        for (const fp of filePaths) {
          if (untrackedSet.has(fp)) {
            untrackedFiles.push(fp);
          } else {
            trackedFiles.push(fp);
          }
        }
        if (trackedFiles.length > 0) {
          await execGit(['checkout', '--', ...trackedFiles], database.local_path);
        }
        for (const fp of untrackedFiles) {
          try {
            await Deno.remove(`${database.local_path}/${fp}`);
          } catch {
            // ignore if already gone
          }
        }
      }
      await execGit([...GIT_STALL_LIMIT_ARGS, 'pull', '--ff-only'], database.local_path, { personalAccessToken });
    } catch (error) {
      await logger.warn('Failed to update local repo after export', {
        source: 'PCDExporter',
        meta: { databaseId, error: String(error) },
      });
    }

    // Ops bookkeeping (only if there were ops)
    let newOpId: number | null = null;
    if (plan) {
      newOpId = pcdOpsQueries.create({
        databaseId,
        origin: 'base',
        state: 'published',
        source: 'repo',
        filename: plan.filename,
        opNumber: plan.opNumber,
        sequence: plan.opNumber,
        sql: plan.dbSql,
        metadata: plan.metadataJson,
        contentHash: plan.contentHash,
        lastSeenInRepoAt: plan.exportedAt,
      });

      const batchId = uuid();
      for (const op of plan.ops) {
        pcdOpsQueries.update(op.id, { state: 'superseded', supersededByOpId: newOpId });
        pcdOpHistoryQueries.create({
          opId: op.id,
          databaseId,
          batchId,
          status: 'superseded',
        });
      }
    }

    if (database.enabled) {
      await compile(database.local_path, databaseId);
    }

    await logger.info('Exported changes to repository', {
      source: 'PCDExporter',
      meta: {
        databaseId,
        databaseName: database.name,
        filename: plan?.filename ?? null,
        opId: newOpId,
        opsExported: plan?.opIds.length ?? 0,
        fileCount: filePaths.length,
      },
    });

    return {
      success: true,
      filename: plan?.filename ?? null,
      opId: newOpId,
      dropped: plan?.opIds.length ?? 0,
      fileCount: filePaths.length,
    };
  } catch (error) {
    await logger.error('Failed to export changes', {
      source: 'PCDExporter',
      meta: { databaseId, error: String(error instanceof ExportPushError ? error.cause : error) },
    });
    return {
      success: false,
      kind: error instanceof ExportPushError ? 'rejected' : 'internal',
      error: error instanceof ExportPushError ? error.message : EXPORT_FAILED_MESSAGE,
    };
  }
}
