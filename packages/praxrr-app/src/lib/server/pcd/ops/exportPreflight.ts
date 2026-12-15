import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { logger } from '#logger/logger.ts';
import { isGitRepositoryRoot } from '#utils/git/write.ts';
import { execGit, type GitExecOptions } from '#utils/git/exec.ts';
import { getBranch, getStatus } from '#utils/git/read.ts';
import { classifyGitFetchFailure, GIT_FETCH_FAILURE_MESSAGES } from '#utils/git/errors.ts';
import { canWriteToBase } from './writer.ts';
import { isPcdValidationError } from '#pcd/core/errors.ts';
import { loadManifest } from '#pcd/manifest/manifest.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import type { ExportPreflight, ExportPreflightChecks, ExportPreflightStatus } from './exportTypes.ts';

/**
 * Make git give up on an HTTP remote that sends nothing for a minute. An export holds the database's
 * writer lock across its remote calls, so a stalled connection would otherwise block every write.
 */
export const GIT_STALL_LIMIT_ARGS = ['-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=60'] as const;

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

export async function fetchRemoteBranch(
  repoPath: string,
  remoteUrl: string,
  branch: string,
  options: GitExecOptions = {}
): Promise<void> {
  await execGit(
    [
      ...GIT_STALL_LIMIT_ARGS,
      'fetch',
      '--quiet',
      '--no-prune',
      remoteUrl,
      `refs/heads/${branch}:refs/remotes/origin/${branch}`,
    ],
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

export async function runPreflight(databaseId: number): Promise<ExportPreflight> {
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
    errors.push('Failed to load personal access token. Check the server logs for details.');
    await logger.warn('Failed to load personal access token for export preflight', {
      source: 'PCDExporter',
      meta: { databaseId, error: String(error) },
    });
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
    errors.push(isPcdValidationError(error) ? error.message : 'Manifest validation failed.');
    await logger.warn('Manifest preflight check failed', {
      source: 'PCDExporter',
      meta: { databaseId, error: String(error) },
    });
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
    errors.push(GIT_FETCH_FAILURE_MESSAGES[classifyGitFetchFailure(details)]);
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
