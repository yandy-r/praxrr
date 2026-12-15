import { isGitFetchError, RepositoryAccessError } from '#utils/git/errors.ts';
import { isPcdValidationError } from './errors.ts';

const MISSING_BRANCH_PATTERN = /remote branch .* not found/i;

/**
 * User-safe message for a known link or dependency failure (repository access, git fetch, missing
 * branch, invalid manifest), or null when the error is unexpected. Null means the raw text may
 * embed file paths, SQL or git output: log it and show a fixed message instead.
 */
export function repositoryErrorMessage(error: unknown): string | null {
  if (error instanceof RepositoryAccessError || isGitFetchError(error) || isPcdValidationError(error)) {
    return error.message;
  }
  if (error instanceof Error && MISSING_BRANCH_PATTERN.test(error.message)) {
    return 'Branch not found in the repository. Check the branch name and try again.';
  }
  return null;
}
