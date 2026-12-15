/**
 * Git repository commands
 */

import { buildGitEnv, execGit, execGitSafe, redactGitOutput, type GitExecOptions } from './exec.ts';
import { GitFetchError, RepositoryAccessError, classifyGitFetchFailure, isNotGitRepositoryError } from './errors.ts';
import type { RepoInfo } from './types.ts';
import { getCachedRepoInfo } from '../github/cache.ts';
import { logger } from '#logger/logger.ts';
import { assertGitRepositoryRoot, isGitRepositoryRoot } from './repositoryRoot.ts';
import { cloneLocalGitRepository, copyLocalDirectory, resolveLocalRepositoryPath } from './localSource.ts';
import { validateRepository } from './githubValidation.ts';

export { isGitRepositoryRoot, assertGitRepositoryRoot } from './repositoryRoot.ts';
export { isLocalRepositorySource, refreshLocalRepositoryClone } from './localSource.ts';

/**
 * Clone a git repository
 * Returns true if private, false if public
 */
export async function clone(
  repositoryUrl: string,
  targetPath: string,
  branch?: string,
  personalAccessToken?: string
): Promise<boolean> {
  const localRepositoryPath = resolveLocalRepositoryPath(repositoryUrl);
  if (localRepositoryPath) {
    const sourceStat = await Deno.stat(localRepositoryPath).catch(() => null);
    if (!sourceStat || !sourceStat.isDirectory) {
      throw new RepositoryAccessError('Local repository path does not exist or is not a directory');
    }

    if (await isGitRepositoryRoot(localRepositoryPath)) {
      await cloneLocalGitRepository(repositoryUrl, targetPath, branch);
    } else {
      await copyLocalDirectory(repositoryUrl, localRepositoryPath, targetPath, branch);
    }

    return false;
  }

  let isPrivate = !!personalAccessToken;
  try {
    isPrivate = await validateRepository(repositoryUrl, personalAccessToken);
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    // GitHub API rate limits should not block clone attempts; git clone is authoritative.
    if (!message.includes('rate limit')) {
      throw error;
    }
    await logger.warn('GitHub API validation rate-limited; continuing with git clone fallback', {
      source: 'Git',
      meta: { repositoryUrl, hasPersonalAccessToken: !!personalAccessToken },
    });
  }

  const args = ['clone'];
  if (branch) args.push('--branch', branch);

  // The token is passed per command (see buildGitEnv), never embedded in the URL: git would
  // persist an embedded credential as remote.origin.url in the clone's .git/config.
  args.push(repositoryUrl, targetPath);

  const command = new Deno.Command('git', {
    args,
    stdout: 'piped',
    stderr: 'piped',
    env: buildGitEnv({ personalAccessToken }),
  });

  const { code, stderr } = await command.output();
  if (code !== 0) {
    throw new Error(`Git clone failed: ${redactGitOutput(new TextDecoder().decode(stderr), { personalAccessToken })}`);
  }

  return isPrivate;
}

/**
 * Run a remote fetch and surface failures as a {@link GitFetchError} (credential-free message,
 * redacted detail). A missing repository still throws `NotGitRepositoryError`.
 */
async function execFetch(args: string[], repoPath: string, options: GitExecOptions): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  try {
    await execGit(args, repoPath, options);
  } catch (error) {
    if (isNotGitRepositoryError(error)) {
      throw error;
    }
    // execGit already redacts credentials from its message; redact again in case the error came
    // from elsewhere (e.g. buildGitEnv rejecting a malformed token).
    const detail = redactGitOutput(error instanceof Error ? error.message : String(error), options);
    throw new GitFetchError(classifyGitFetchFailure(detail), detail);
  }
}

/**
 * Fetch from remote. Throws {@link GitFetchError} when the fetch fails (for example a revoked or
 * expired personal access token), so callers never mistake a failed fetch for "no updates".
 */
export async function fetch(repoPath: string, options: GitExecOptions = {}): Promise<void> {
  await execFetch(['fetch', '--quiet'], repoPath, options);
}

/**
 * Fetch tags from remote. Throws {@link GitFetchError} on failure.
 */
export async function fetchTags(repoPath: string, options: GitExecOptions = {}): Promise<void> {
  // --no-prune: with fetch.prune=true, `--tags` would delete local tags missing upstream.
  await execFetch(['fetch', '--tags', '--no-prune', '--quiet'], repoPath, options);
}

/**
 * Pull from remote
 */
export async function pull(repoPath: string, options: GitExecOptions = {}): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  await execGit(['pull'], repoPath, options);
}

/**
 * Push to remote
 */
export async function push(repoPath: string, options: GitExecOptions = {}): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  await execGit(['push'], repoPath, options);
}

/**
 * Checkout a branch
 */
export async function checkout(repoPath: string, branch: string): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  await execGit(['checkout', branch], repoPath);
}

/**
 * Reset repository to match remote (discards local changes)
 */
export async function resetToRemoteBranch(
  repoPath: string,
  branch: string,
  options: GitExecOptions = {}
): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  const remoteBranchRef = `origin/${branch}`;

  // --no-prune: a user/system `fetch.prune=true` would otherwise prune the very ref this refspec
  // writes and fail the fetch.
  await execGit(
    ['fetch', '--quiet', '--no-prune', 'origin', `${branch}:refs/remotes/origin/${branch}`],
    repoPath,
    options
  );
  await execGit(['reset', '--hard'], repoPath);
  await execGit(['clean', '-fdx'], repoPath);
  await execGit(['checkout', '-B', branch, remoteBranchRef], repoPath);
  await execGit(['reset', '--hard', remoteBranchRef], repoPath);
  await execGit(['clean', '-fdx'], repoPath);
}

const COMMIT_ID_PATTERN = /^[0-9a-f]{40}([0-9a-f]{24})?$/i;

/**
 * Hard-reset the working tree and current branch to a specific commit (discards local changes).
 * Only full object ids are accepted so a stored value can never be interpreted as an option or ref.
 * The trailing `--` marks `commit` as a revision, not a path. `--end-of-options` is not used here:
 * git 2.43 (Ubuntu 24.04) rejects it after `--hard` in `git reset`.
 */
export async function resetToCommit(repoPath: string, commit: string): Promise<void> {
  if (!COMMIT_ID_PATTERN.test(commit)) {
    throw new Error('Refusing to reset: not a full commit id');
  }
  await assertGitRepositoryRoot(repoPath);
  await execGit(['reset', '--hard', commit, '--'], repoPath);
  await execGit(['clean', '-fdx'], repoPath);
}

/**
 * Stage files
 */
export async function stage(repoPath: string, filepaths: string[]): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  for (const filepath of filepaths) {
    // Convert to relative path if it starts with the repo path
    const relativePath = filepath.startsWith(repoPath + '/') ? filepath.slice(repoPath.length + 1) : filepath;
    await execGit(['add', '--', relativePath], repoPath);
  }
}

/**
 * Commit staged changes
 */
export async function commit(repoPath: string, message: string): Promise<void> {
  await assertGitRepositoryRoot(repoPath);
  await execGit(['commit', '-m', message], repoPath);
}

/**
 * Configure local git author identity for the repository
 */
export async function configureIdentity(repoPath: string, name: string, email: string): Promise<void> {
  const trimmedName = name.trim();
  const trimmedEmail = email.trim();

  if (!trimmedName || !trimmedEmail) {
    throw new Error('Git author name and email are required');
  }

  await assertGitRepositoryRoot(repoPath);

  await execGit(['config', 'user.name', trimmedName], repoPath);
  await execGit(['config', 'user.email', trimmedEmail], repoPath);
}

/**
 * Get repository info from GitHub API (cached)
 */
export async function getRepoInfo(
  repositoryUrl: string,
  personalAccessToken?: string | null
): Promise<RepoInfo | null> {
  return getCachedRepoInfo(repositoryUrl, personalAccessToken);
}

/**
 * Return `url` without any userinfo (`user:token@`). Non-URL values (local paths, scp-style SSH
 * remotes) are returned unchanged.
 */
export function stripUrlCredentials(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || (!parsed.username && !parsed.password)) {
    return url;
  }
  parsed.username = '';
  parsed.password = '';
  return parsed.toString();
}

/**
 * Remove credentials embedded in a clone's `remote.origin.url` (written by older versions that
 * cloned with `https://<token>@github.com/...`). Returns true when the URL was rewritten.
 * Best-effort: a missing repository or remote is not an error.
 */
export async function scrubRemoteCredentials(repoPath: string): Promise<boolean> {
  const current = await execGitSafe(['config', '--local', '--get', 'remote.origin.url'], repoPath);
  if (!current) {
    return false;
  }
  const clean = stripUrlCredentials(current);
  if (clean === current) {
    return false;
  }
  await execGit(['remote', 'set-url', 'origin', clean], repoPath);
  return true;
}
