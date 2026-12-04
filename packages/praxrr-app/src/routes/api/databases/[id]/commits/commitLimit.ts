const DEFAULT_COMMIT_LIMIT = 50;
const MAX_COMMIT_LIMIT = 200;

export function parseCommitLimit(rawLimit: string | null): number | null {
  if (rawLimit === null) {
    return DEFAULT_COMMIT_LIMIT;
  }

  const limit = Number(rawLimit);
  if (/\D/.test(rawLimit) || limit < 1) {
    return null;
  }

  return Math.min(limit, MAX_COMMIT_LIMIT);
}
