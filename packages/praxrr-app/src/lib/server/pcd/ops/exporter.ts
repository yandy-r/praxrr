import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { EXPORT_BATCH_METADATA_KEY, pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { logger } from '#logger/logger.ts';
import { stage, commit, configureIdentity, isGitRepositoryRoot } from '#utils/git/write.ts';
import { execGit, type GitExecOptions } from '#utils/git/exec.ts';
import { getBranch, getStatus } from '#utils/git/read.ts';
import { compile } from '../database/compiler.ts';
import { entityNameToSlug } from '../migration/slug.ts';
import { buildExportSnapshotCache, deriveEntityChanges, loadOpMetadatas } from './exportSnapshot.ts';
import { removeSnapshotEntityYaml, writeSnapshotEntityYaml } from './snapshotEntityFiles.ts';
import { canWriteToBase } from './writer.ts';
import { listDraftEntityChanges } from './draftChanges.ts';
import { isRepoOpNumberSequence } from './sequenceBands.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { getMaxOpNumber } from '#pcd/utils/git.ts';
import { loadManifest } from '#pcd/manifest/manifest.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';

type ExportResult =
  | { success: true; filename: string | null; opId: number | null; dropped: number; fileCount: number }
  | { success: false; error: string };

type ExportPreflightChecks = {
  repoExists: boolean;
  manifestValid: boolean;
  remoteReachable: boolean;
  clean: boolean;
  upToDate: boolean;
  ahead: number;
  behind: number;
  identitySet: boolean;
  canWriteToBase: boolean;
  branch: string | null;
};

type ExportPreflightStatus = Awaited<ReturnType<typeof getStatus>>;

type ExportPreflight = {
  ok: boolean;
  errors: string[];
  checks: ExportPreflightChecks;
  status?: ExportPreflightStatus;
};

type ExportPlan = {
  filename: string;
  filepath: string;
  fileContent: string;
  dbSql: string;
  metadataJson: string;
  contentHash: string;
  opIds: number[];
  exportedAt: string;
  opNumber: number;
  ops: Array<NonNullable<ReturnType<typeof pcdOpsQueries.getById>>>;
};

type ExportPreview = {
  ok: boolean;
  errors: string[];
  checks: ExportPreflightChecks;
  status?: ExportPreflightStatus;
  filename?: string;
  filepath?: string;
  content?: string;
  contentHash?: string;
  opIds?: number[];
  opCount?: number;
  filePaths?: string[];
  exportedAt?: string;
  commitMessage?: string;
  gitIdentity?: { name: string; email: string };
};

type PreviewResult = { success: true; preview: ExportPreview } | { success: false; error: string };

type ParsedMetadata = {
  operation?: string;
  entity?: string;
  name?: string;
  group_id?: string;
};

const EXPORTED_SQL_DIR = 'ops';

function isCleanEnough(status: ExportPreflightStatus): boolean {
  if (!status.isDirty) return true;
  // Staged files indicate a manual git operation in progress — block export
  if (status.staged.length > 0) return false;
  // Modified and untracked files are OK — the clone only has committed state,
  // and selected file changes get explicitly copied into the clone
  return true;
}

const FILE_CHANGE_EXCLUDED_PREFIXES = ['deps/', 'ops/'];

function isInside(root: string, path: string): boolean {
  return path.startsWith(root.endsWith('/') ? root : `${root}/`);
}

/**
 * Confine caller-supplied export file paths to working-tree changes inside the repo.
 * Each path must be a plain relative path listed as modified/untracked by git status,
 * resolve to a regular (non-symlink) file, and stay under the repo's real path.
 */
export async function validateExportFilePaths(
  repoPath: string,
  filePaths: string[],
  status: Pick<ExportPreflightStatus, 'modified' | 'untracked'> | undefined
): Promise<string | null> {
  if (filePaths.length === 0) return null;
  if (!status) return 'Repository status unavailable; cannot export file changes.';

  const allowed = new Set(
    [...status.modified, ...status.untracked].filter(
      (fp) => !FILE_CHANGE_EXCLUDED_PREFIXES.some((prefix) => fp.startsWith(prefix))
    )
  );

  let root: string;
  try {
    root = await Deno.realPath(repoPath);
  } catch {
    return 'Repository not found on disk.';
  }

  for (const fp of filePaths) {
    const invalid = `Invalid file path: ${JSON.stringify(fp)}`;
    if (
      typeof fp !== 'string' ||
      fp.startsWith('/') ||
      /[\\\0]/.test(fp) ||
      fp.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
    ) {
      return invalid;
    }
    if (!allowed.has(fp)) return invalid;
    try {
      const info = await Deno.lstat(`${root}/${fp}`);
      if (!info.isFile || info.isSymlink) return invalid;
      if (!isInside(root, await Deno.realPath(`${root}/${fp}`))) return invalid;
    } catch {
      return invalid;
    }
  }
  return null;
}

function buildHeader(message: string, opIds: number[], exportedAt: string): string {
  const ids = opIds.join(', ');
  return [
    '-- @operation: export',
    '-- @entity: batch',
    `-- @name: ${message}`,
    `-- @exportedAt: ${exportedAt}`,
    `-- @opIds: ${ids}`,
  ].join('\n');
}

function buildMetadataJson(message: string, opIds: number[], exportedAt: string): string {
  return JSON.stringify({
    operation: 'export',
    entity: 'batch',
    name: message,
    exported_at: exportedAt,
    op_ids: opIds,
    // Import matches only entities/-derived ops, so nothing refreshes this op's
    // last_seen_in_repo_at; the flag exempts it from markBaseOrphaned.
    // Entity YAML is regenerated on export now.
    // ponytail: per-entity export rows would retire this flag.
    [EXPORT_BATCH_METADATA_KEY]: true,
  });
}

function opLabel(op: { metadata?: string | null }): string | null {
  if (!op.metadata) return null;
  try {
    const parsed = JSON.parse(op.metadata) as ParsedMetadata;
    if (!parsed.operation || !parsed.entity || !parsed.name) return null;
    return `${parsed.operation} ${parsed.entity} "${parsed.name}"`;
  } catch {
    return null;
  }
}

function formatOpBlock(op: { id: number; metadata?: string | null; sql: string }): string {
  const label = opLabel(op);
  const trimmedSql = op.sql.trim().replace(/;\s*$/, '');
  const title = label ? ` ( ${label} )` : '';
  return [`-- --- BEGIN op ${op.id}${title}`, `${trimmedSql};`, `-- --- END op ${op.id}`].join('\n');
}

function buildChangeMaps(databaseId: number) {
  const changes = listDraftEntityChanges(databaseId);
  const changeByKey = new Map(changes.map((change) => [change.key, change]));
  const changeByOpId = new Map<number, string>();
  const groupMap = new Map<string, string[]>();

  for (const change of changes) {
    for (const op of change.ops) {
      changeByOpId.set(op.id, change.key);
    }
    if (change.groupId) {
      const entries = groupMap.get(change.groupId) ?? [];
      entries.push(change.key);
      groupMap.set(change.groupId, entries);
    }
  }

  return { changes, changeByKey, changeByOpId, groupMap };
}

export async function fetchRemoteBranch(
  repoPath: string,
  remoteUrl: string,
  branch: string,
  options: GitExecOptions = {}
): Promise<void> {
  await execGit(
    ['fetch', '--quiet', '--no-prune', remoteUrl, `refs/heads/${branch}:refs/remotes/origin/${branch}`],
    repoPath,
    options
  );
}

export async function getAheadBehind(repoPath: string, branch: string): Promise<{ ahead: number; behind: number }> {
  const output = await execGit(['rev-list', '--left-right', '--count', `origin/${branch}...HEAD`], repoPath);
  const parts = output.split('\t').map((value) => parseInt(value, 10) || 0);
  return {
    behind: parts[0] || 0,
    ahead: parts[1] || 0,
  };
}

async function runPreflight(databaseId: number): Promise<ExportPreflight> {
  const database = databaseInstancesQueries.getById(databaseId);
  const checks: ExportPreflightChecks = {
    repoExists: false,
    manifestValid: false,
    remoteReachable: false,
    clean: false,
    upToDate: false,
    ahead: 0,
    behind: 0,
    identitySet: false,
    canWriteToBase: false,
    branch: null,
  };
  const errors: string[] = [];
  let status: ExportPreflightStatus | undefined = undefined;
  let personalAccessToken: string | undefined;

  try {
    personalAccessToken = await getDecryptedDatabasePersonalAccessToken(databaseId);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    errors.push(`Failed to load personal access token: ${detail}`);
  }

  if (!database) {
    return {
      ok: false,
      errors: ['Database not found'],
      checks,
      status,
    };
  }

  checks.canWriteToBase = canWriteToBase(databaseId);
  if (!checks.canWriteToBase) {
    errors.push('This database cannot publish changes.');
  }

  const gitUserName = database.git_user_name?.trim() ?? '';
  const gitUserEmail = database.git_user_email?.trim() ?? '';
  if (gitUserName && gitUserEmail) {
    checks.identitySet = true;
  } else {
    errors.push('Git author name and email are required to export changes.');
  }

  try {
    await Deno.stat(database.local_path);
    checks.repoExists = true;
  } catch {
    errors.push('Repository not found on disk.');
  }

  if (!checks.repoExists) {
    return { ok: false, errors, checks, status };
  }

  // Git would otherwise walk up to an enclosing repository and stage, commit, or push there.
  if (!(await isGitRepositoryRoot(database.local_path))) {
    errors.push('Repository is not a Git repository.');
    return { ok: false, errors, checks, status };
  }

  try {
    await loadManifest(database.local_path);
    checks.manifestValid = true;
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Manifest validation failed.');
  }

  try {
    const branch = await getBranch(database.local_path);
    checks.branch = branch || null;
    if (!branch) {
      errors.push('Repository is not on a branch.');
    } else {
      await fetchRemoteBranch(database.local_path, database.repository_url, branch, { personalAccessToken });
      checks.remoteReachable = true;

      status = await getStatus(database.local_path);
      const { ahead, behind } = await getAheadBehind(database.local_path, branch);
      status = { ...status, ahead, behind };
      checks.ahead = ahead;
      checks.behind = behind;

      checks.clean = isCleanEnough(status);
      if (!checks.clean) {
        errors.push('Repository has uncommitted changes.');
      }

      checks.upToDate = ahead === 0 && behind === 0;
      if (behind > 0) {
        errors.push(`Repository is behind remote by ${behind} commit${behind === 1 ? '' : 's'}.`);
      }
      if (ahead > 0) {
        errors.push(`Repository has ${ahead} unpushed commit${ahead === 1 ? '' : 's'}.`);
      }
    }
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    errors.push(`Failed to reach remote repository: ${details}`);
    await logger.warn('Remote repository preflight check failed', {
      source: 'PCDExporter',
      meta: { databaseId, path: database.local_path, error: details },
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    checks,
    status,
  };
}

function resolveSelectedOps(databaseId: number, opIds: number[]) {
  const { changeByKey, changeByOpId, groupMap } = buildChangeMaps(databaseId);
  const selectedKeys = new Set<string>();
  for (const opId of opIds) {
    const key = changeByOpId.get(opId);
    if (key) selectedKeys.add(key);
  }

  if (selectedKeys.size === 0) {
    return { ops: [], selectedKeys };
  }

  const queue = Array.from(selectedKeys);
  while (queue.length > 0) {
    const key = queue.shift();
    if (!key) continue;
    const change = changeByKey.get(key);
    if (!change) continue;

    if (change.groupId && groupMap.has(change.groupId)) {
      for (const groupKey of groupMap.get(change.groupId) ?? []) {
        if (!selectedKeys.has(groupKey)) {
          selectedKeys.add(groupKey);
          queue.push(groupKey);
        }
      }
    }

    if (change.requires && change.requires.length > 0) {
      for (const requirement of change.requires) {
        const required = changeByKey.get(requirement.key);
        if (!required || required.operation !== 'create') continue;
        if (!selectedKeys.has(required.key)) {
          selectedKeys.add(required.key);
          queue.push(required.key);
        }
      }
    }
  }

  const opMap = new Map<number, ReturnType<typeof pcdOpsQueries.getById>>();
  for (const key of selectedKeys) {
    const change = changeByKey.get(key);
    if (!change) continue;
    for (const op of change.ops) {
      const row = pcdOpsQueries.getById(op.id);
      if (!row || row.database_id !== databaseId || row.origin !== 'base' || row.state !== 'draft') {
        continue;
      }
      opMap.set(row.id, row);
    }
  }

  const ops = Array.from(opMap.values())
    .filter((op): op is NonNullable<typeof op> => !!op)
    .sort((a, b) => (a.sequence ?? a.id) - (b.sequence ?? b.id));

  return { ops, selectedKeys };
}

/**
 * Op number for the next export batch: one past both the highest committed op file and the highest
 * repo op number among published base ops. Repos whose ops/ history was emptied (entities-only) can
 * still hold DB rows with legacy low sequences; the batch row must stay above both or the cache
 * recompile throws "Duplicate order number" (regression guard). Only published ops carry repo
 * op-file numbering: drafts live in their own high band and must not drag the number up, and
 * neither do synthetic YAML entity ops (their band starts at YAML_SEQUENCE_BASE).
 */
export function nextExportOpNumber(databaseId: number, maxRepoOpNumber: number): number {
  const maxDbSequence = pcdOpsQueries
    .listByDatabase(databaseId, 'base')
    .filter((op) => op.state === 'published')
    .map((op) => op.sequence ?? op.id)
    .filter(isRepoOpNumberSequence)
    .reduce((max, sequence) => Math.max(max, sequence), 0);
  return Math.max(maxRepoOpNumber, maxDbSequence) + 1;
}

async function buildExportPlan(
  databaseId: number,
  opIds: number[],
  message: string,
  repoPath: string,
  exportedAtOverride?: string | null
): Promise<{ success: true; plan: ExportPlan } | { success: false; error: string }> {
  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return { success: false, error: 'Commit message is required' };
  }

  const { ops } = resolveSelectedOps(databaseId, opIds);
  if (ops.length === 0) {
    return { success: false, error: 'No draft operations selected' };
  }

  const fallbackTimestamp = new Date().toISOString();
  const exportedAt =
    exportedAtOverride && !Number.isNaN(Date.parse(exportedAtOverride))
      ? new Date(exportedAtOverride).toISOString()
      : fallbackTimestamp;
  const opIdList = ops.map((op) => op.id);
  const header = buildHeader(trimmedMessage, opIdList, exportedAt);
  const body = ops.map((op) => formatOpBlock(op)).join('\n\n');
  const fileContent = `${header}\n\n${body}\n`;
  const dbSql = body.trim();
  const metadataJson = buildMetadataJson(trimmedMessage, opIdList, exportedAt);
  const contentHash = await crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(`${dbSql}\n${metadataJson}`))
    .then((hashBuffer) =>
      Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    );

  const opNumber = nextExportOpNumber(databaseId, await getMaxOpNumber(repoPath));
  // Export numbering is based on committed export-artifact history in ops/ only.
  // Import no longer reads ops/ as a source; these files are retained for audit history.
  const filename = `${opNumber}.${entityNameToSlug(trimmedMessage)}.sql`;

  return {
    success: true,
    plan: {
      filename,
      filepath: `${EXPORTED_SQL_DIR}/${filename}`,
      fileContent,
      dbSql,
      metadataJson,
      contentHash,
      opIds: opIdList,
      exportedAt,
      opNumber,
      ops,
    },
  };
}

async function cloneForExport(sourcePath: string, targetPath: string, workdir: string): Promise<void> {
  await execGit(['clone', '--quiet', sourcePath, targetPath], workdir);
}

async function pushHeadToBranch(repoPath: string, branch: string, personalAccessToken?: string): Promise<void> {
  await execGit(['push', 'origin', `HEAD:refs/heads/${branch}`], repoPath, { personalAccessToken });
}

export async function previewDraftOps(
  databaseId: number,
  opIds: number[],
  message: string,
  filePaths: string[] = []
): Promise<PreviewResult> {
  const database = databaseInstancesQueries.getById(databaseId);
  if (!database) {
    return { success: false, error: 'Database not found' };
  }

  if (opIds.length === 0 && filePaths.length === 0) {
    return { success: false, error: 'No changes selected' };
  }

  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return { success: false, error: 'Commit message is required' };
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
    return { success: false, error: filePathError };
  }

  // Build ops plan if there are ops
  let plan: ExportPlan | null = null;
  if (opIds.length > 0) {
    const planResult = await buildExportPlan(databaseId, opIds, trimmedMessage, database.local_path);
    if (!planResult.success) {
      return { success: false, error: planResult.error };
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

export async function exportDraftOps(
  databaseId: number,
  opIds: number[],
  message: string,
  exportedAtOverride?: string | null,
  filePaths: string[] = []
): Promise<ExportResult> {
  const database = databaseInstancesQueries.getById(databaseId);
  if (!database) {
    return { success: false, error: 'Database not found' };
  }

  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return { success: false, error: 'Commit message is required' };
  }

  if (opIds.length === 0 && filePaths.length === 0) {
    return { success: false, error: 'No changes selected' };
  }

  const preflight = await runPreflight(databaseId);
  if (!preflight.ok) {
    return {
      success: false,
      error: preflight.errors.length > 0 ? preflight.errors[0] : 'Export preflight failed',
    };
  }

  const filePathError = await validateExportFilePaths(database.local_path, filePaths, preflight.status);
  if (filePathError) {
    return { success: false, error: filePathError };
  }

  // Build ops plan if there are ops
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
      return { success: false, error: planResult.error };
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
    return { success: false, error: 'Failed to load personal access token' };
  }
  if (!branch) {
    return { success: false, error: 'Repository is not on a branch.' };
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

      // Write SQL file if there are ops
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
      await execGit(['pull', '--ff-only'], database.local_path, { personalAccessToken });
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
      meta: { databaseId, error: String(error) },
    });
    return { success: false, error: String(error) };
  }
}
