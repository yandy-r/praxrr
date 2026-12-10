/**
 * Local-path repository sources (Git clones and plain directory copies)
 */

import { buildGitEnv, execGitSafe } from './exec.ts';
import { isGitRepositoryRoot } from './repositoryRoot.ts';
import { logger } from '#logger/logger.ts';

function isWindowsDrivePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

export function resolveLocalRepositoryPath(repositoryUrl: string): string | null {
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

export async function cloneLocalGitRepository(
  repositoryUrl: string,
  targetPath: string,
  branch?: string
): Promise<void> {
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

export async function copyLocalDirectory(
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
