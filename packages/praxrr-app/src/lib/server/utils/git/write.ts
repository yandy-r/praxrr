/**
 * Git repository commands
 */

import { buildGitEnv, execGit, execGitSafe, redactGitOutput, type GitExecOptions } from './exec.ts';
import { GitFetchError, NotGitRepositoryError, classifyGitFetchFailure, isNotGitRepositoryError } from './errors.ts';
import type { RepoInfo } from './types.ts';
import { getCachedRepoInfo } from '../github/cache.ts';
import { logger } from '#logger/logger.ts';

type GitHubApiError = {
  message: string;
  rateLimited: boolean;
};

function isWindowsDrivePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

function resolveLocalRepositoryPath(repositoryUrl: string): string | null {
  const normalized = repositoryUrl.trim();
  if (!normalized) {
    return null;
  }

  if (normalized.startsWith('file://')) {
    try {
      return decodeURIComponent(new URL(normalized).pathname);
    } catch {
      return null;
    }
  }

  if (
    normalized.startsWith('/') ||
    normalized.startsWith('./') ||
    normalized.startsWith('../') ||
    isWindowsDrivePath(normalized)
  ) {
    return normalized;
  }

  return null;
}

/**
 * Determine whether a repository URL points to a local repository source.
 *
 * @param repositoryUrl - Repository URL or path.
 * @returns True if the value can be resolved as a local path.
 */
export function isLocalRepositorySource(repositoryUrl: string): boolean {
  return resolveLocalRepositoryPath(repositoryUrl) !== null;
}

async function copyPathRecursive(sourcePath: string, targetPath: string): Promise<void> {
  const sourceStat = await Deno.stat(sourcePath);

  if (sourceStat.isFile) {
    await Deno.copyFile(sourcePath, targetPath);
    return;
  }

  if (!sourceStat.isDirectory) {
    throw new Error(`Unsupported local repository entry type at "${sourcePath}"`);
  }

  await Deno.mkdir(targetPath, { recursive: true });
  for await (const entry of Deno.readDir(sourcePath)) {
    const entrySourcePath = `${sourcePath}/${entry.name}`;
    const entryTargetPath = `${targetPath}/${entry.name}`;
    await copyPathRecursive(entrySourcePath, entryTargetPath);
  }
}

const LOCAL_CLONE_TIMEOUT_MS = 30_000;

/**
 * Determine whether `path` is itself the top level of a Git repository (or a bare repository).
 *
 * Git walks up to the nearest enclosing repository, so a plain directory nested inside another
 * repository (for example a copied local-path source under a dev checkout) would otherwise report
 * the parent repository's state. Returns false for missing paths and non-repositories.
 *
 * @param path - Directory to check.
 * @returns True only when `path` resolves to the repository root.
 */
export async function isGitRepositoryRoot(path: string): Promise<boolean> {
  const isBare = await execGitSafe(['rev-parse', '--is-bare-repository'], path);
  if (isBare === 'true') {
    return true;
  }
  if (isBare !== 'false') {
    return false;
  }

  const topLevel = await execGitSafe(['rev-parse', '--show-toplevel'], path);
  if (!topLevel) {
    return false;
  }

  try {
    const [sourcePath, repositoryRoot] = await Promise.all([Deno.realPath(path), Deno.realPath(topLevel)]);
    return sourcePath === repositoryRoot;
  } catch {
    return false;
  }
}

/**
 * Throw {@link NotGitRepositoryError} unless `repoPath` is itself a repository root, so git
 * commands never run against an enclosing parent repository.
 *
 * @param repoPath - Directory git commands will run in.
 * @throws NotGitRepositoryError when `repoPath` is not a repository root.
 */
export async function assertGitRepositoryRoot(repoPath: string): Promise<void> {
  if (!(await isGitRepositoryRoot(repoPath))) {
    throw new NotGitRepositoryError('Git command refused: not a git repository root');
  }
}

async function cloneLocalGitRepository(repositoryUrl: string, targetPath: string, branch?: string): Promise<void> {
  const args = ['clone'];
  if (branch) {
    args.push('--branch', branch);
  }
  args.push(repositoryUrl, targetPath);

  const child = new Deno.Command('git', {
    args,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: buildGitEnv(),
  }).spawn();

  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    try {
      child.kill();
    } catch {
      // Process already exited.
    }
  }, LOCAL_CLONE_TIMEOUT_MS);

  try {
    const { code, stderr } = await child.output();
    if (timedOut) {
      throw new Error(`Local Git clone timed out after ${LOCAL_CLONE_TIMEOUT_MS}ms`);
    }
    if (code !== 0) {
      const detail = new TextDecoder().decode(stderr).trim();
      throw new Error(`Local Git clone failed${detail ? `: ${detail}` : ''}`);
    }
  } catch (error) {
    await Deno.remove(targetPath, { recursive: true }).catch(() => {});
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function warnIgnoredLocalBranch(
  repositoryUrl: string,
  localRepositoryPath: string,
  branch: string
): Promise<void> {
  await logger.warn('Ignoring branch selection for non-Git local repository path clone', {
    source: 'Git',
    meta: { repositoryUrl, localRepositoryPath, branch },
  });
}

async function copyLocalDirectory(
  repositoryUrl: string,
  localRepositoryPath: string,
  targetPath: string,
  branch?: string
): Promise<void> {
  if (branch) {
    await warnIgnoredLocalBranch(repositoryUrl, localRepositoryPath, branch);
  }
  await copyPathRecursive(localRepositoryPath, targetPath);
}

/**
 * Refresh an existing target directory with files from a local repository path.
 *
 * @param repositoryUrl - Local repository URL/path.
 * @param targetPath - Destination directory to sync into.
 * @throws Error when repository path is invalid or not a directory.
 */
export async function refreshLocalRepositoryClone(repositoryUrl: string, targetPath: string): Promise<void> {
  const localRepositoryPath = resolveLocalRepositoryPath(repositoryUrl);
  if (!localRepositoryPath) {
    throw new Error(`Repository URL is not a local source path: ${repositoryUrl}`);
  }

  const sourceStat = await Deno.stat(localRepositoryPath).catch(() => null);
  if (!sourceStat || !sourceStat.isDirectory) {
    throw new Error(`Local repository path does not exist or is not a directory: ${localRepositoryPath}`);
  }

  const branch = await execGitSafe(['branch', '--show-current'], targetPath);

  try {
    await Deno.remove(targetPath, { recursive: true });
  } catch {
    // Fresh install path.
  }

  if (await isGitRepositoryRoot(localRepositoryPath)) {
    await cloneLocalGitRepository(repositoryUrl, targetPath, branch || undefined);
  } else {
    await copyPathRecursive(localRepositoryPath, targetPath);
  }
}

async function parseGitHubErrorResponse(response: Response): Promise<{
  message: string;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  resetAtEpoch: number | null;
}> {
  let apiMessage = '';
  try {
    const payload = await response.json();
    if (payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string') {
      apiMessage = payload.message;
    }
  } catch {
    // Ignore JSON parse failures and rely on status/headers.
  }

  const messageLower = apiMessage.toLowerCase();
  const retryAfterRaw = response.headers.get('retry-after');
  const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : null;
  const resetAtRaw = response.headers.get('x-ratelimit-reset');
  const resetAtEpoch = resetAtRaw ? Number.parseInt(resetAtRaw, 10) : null;
  const remaining = response.headers.get('x-ratelimit-remaining');
  const hasRateLimitMessage = messageLower.includes('rate limit') || messageLower.includes('secondary rate limit');

  const rateLimited =
    response.status === 429 || (response.status === 403 && (remaining === '0' || hasRateLimitMessage));

  return {
    message: apiMessage,
    rateLimited,
    retryAfterSeconds: retryAfterSeconds !== null && Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
    resetAtEpoch: resetAtEpoch !== null && Number.isFinite(resetAtEpoch) ? resetAtEpoch : null,
  };
}

function formatRateLimitMessage(
  context: 'authenticated' | 'unauthenticated',
  retryAfterSeconds: number | null,
  resetAtEpoch: number | null
): string {
  let hint = '';
  if (retryAfterSeconds !== null && retryAfterSeconds > 0) {
    hint = ` Retry after ~${retryAfterSeconds} seconds.`;
  } else if (resetAtEpoch !== null && resetAtEpoch > 0) {
    hint = ` Rate limit resets around ${new Date(resetAtEpoch * 1000).toISOString()}.`;
  }

  if (context === 'authenticated') {
    return `GitHub API rate limit exceeded for the supplied Personal Access Token.${hint}`;
  }

  return `GitHub API rate limit exceeded for unauthenticated requests.${hint} Add a Personal Access Token to avoid this limit.`;
}

async function classifyGitHubResponseError(
  response: Response,
  context: 'authenticated' | 'unauthenticated'
): Promise<GitHubApiError> {
  const parsed = await parseGitHubErrorResponse(response);

  // Prioritize explicit auth failures so invalid/expired tokens are not mislabeled as rate limits.
  if (context === 'authenticated' && response.status === 401) {
    return {
      message: 'Unable to access repository. Please check your Personal Access Token.',
      rateLimited: false,
    };
  }

  if (parsed.rateLimited) {
    return {
      message: formatRateLimitMessage(context, parsed.retryAfterSeconds, parsed.resetAtEpoch),
      rateLimited: true,
    };
  }

  if (context === 'authenticated') {
    if (response.status === 404) {
      return {
        message:
          'Repository not found or inaccessible with this Personal Access Token. Verify the URL and token permissions.',
        rateLimited: false,
      };
    }

    if (response.status === 403) {
      return {
        message:
          'GitHub denied access to this repository with the supplied Personal Access Token. Check token permissions.',
        rateLimited: false,
      };
    }
  } else {
    if (response.status === 404) {
      return {
        message: 'Repository not found. If this repository is private, provide a Personal Access Token.',
        rateLimited: false,
      };
    }

    if (response.status === 403) {
      return {
        message:
          'GitHub denied unauthenticated access to this repository. It may be private or access-restricted. Provide a Personal Access Token.',
        rateLimited: false,
      };
    }
  }

  const suffix = parsed.message ? ` (${parsed.message})` : '';
  return {
    message: `GitHub API error: ${response.status}${suffix}`,
    rateLimited: false,
  };
}

/**
 * Validate that a repository URL is accessible and detect if it's private
 */
async function validateRepository(repositoryUrl: string, personalAccessToken?: string): Promise<boolean> {
  const githubPattern = /^https:\/\/github\.com\/([\w-]+)\/([\w-]+)\/?$/;
  const normalizedUrl = repositoryUrl.replace(/\.git$/, '');
  const match = normalizedUrl.match(githubPattern);

  if (!match) {
    throw new Error('Repository URL must be a valid GitHub repository (https://github.com/username/repo)');
  }

  const [, owner, repo] = match;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}`;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Praxrr',
  };

  // If we have a PAT, use it directly to avoid burning unauthenticated rate limit
  if (personalAccessToken) {
    const authResponse = await globalThis.fetch(apiUrl, {
      headers: { ...headers, Authorization: `Bearer ${personalAccessToken}` },
    });

    if (authResponse.ok) {
      const data = await authResponse.json();
      return data.private === true;
    }

    const classified = await classifyGitHubResponseError(authResponse, 'authenticated');
    throw new Error(classified.message);
  }

  // No PAT — try unauthenticated
  const response = await globalThis.fetch(apiUrl, { headers });

  if (response.ok) {
    const data = await response.json();
    return data.private === true;
  }

  const classified = await classifyGitHubResponseError(response, 'unauthenticated');
  throw new Error(classified.message);
}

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
      throw new Error(`Local repository path does not exist or is not a directory: ${localRepositoryPath}`);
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
