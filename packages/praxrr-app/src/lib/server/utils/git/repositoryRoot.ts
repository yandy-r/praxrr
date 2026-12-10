/**
 * Git repository root guards
 */

import { execGitSafe } from './exec.ts';
import { NotGitRepositoryError } from './errors.ts';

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
