import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import {
  assertGitRepositoryRoot,
  getCommits,
  getStatus,
  isGitFetchError,
  isNotGitRepositoryError,
  toGitFetchFailure,
  type GitFetchFailure,
} from '#utils/git/index.ts';
import type { GitStatus } from '#utils/git/types.ts';
import { logger } from '#logger/logger.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { parsePositiveInteger } from '#http/params.ts';
import { parseCommitLimit } from './commitLimit.ts';

type CommitsResponse = components['schemas']['PcdCommitsResponse'];
type ErrorResponse = components['schemas']['PcdErrorResponse'];

function fail(status: number, error: string): Response {
  const body: ErrorResponse = { error };
  return json(body, { status });
}

/**
 * GET /api/v1/pcd/{databaseId}/commits
 *
 * Return recent commits for the selected database repository.
 * The limit defaults to 50 and positive integer limits above 200 are capped.
 * Uses remote commits when local branch is behind and no local unpushed changes exist.
 * A source that is not a Git repository root returns no commits with `gitUnavailable: true`.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) return fail(400, databaseIdResult.error);
  const id = databaseIdResult.value;

  const database = databaseInstancesQueries.getById(id);
  if (!database) return fail(404, 'Database not found');

  const limit = parseCommitLimit(url.searchParams.get('limit'));
  if (limit === null) return fail(400, 'limit must be a positive integer');

  let branch = '';
  let commits: Awaited<ReturnType<typeof getCommits>> = [];
  let gitUnavailable = false;
  let fetchError: GitFetchFailure | null = null;

  try {
    // A copied local-path source nested inside another repository must not report (or fetch) the
    // parent repository; treat anything that is not a repository root as a non-Git source.
    await assertGitRepositoryRoot(database.local_path);
    const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(id).catch(() => undefined);
    let status: GitStatus;
    try {
      status = await getStatus(database.local_path, { fetch: true, personalAccessToken });
    } catch (fetchFailure) {
      if (!isGitFetchError(fetchFailure)) {
        throw fetchFailure;
      }
      // Report the failed fetch instead of silently listing stale commits as current.
      fetchError = toGitFetchFailure(fetchFailure);
      await logger.warn('Database remote fetch failed while loading commits', {
        source: 'DatabaseCommits',
        meta: { databaseId: id, kind: fetchFailure.kind, detail: fetchFailure.detail },
      });
      status = await getStatus(database.local_path);
    }
    branch = status.branch;
    const remoteRef = branch ? `origin/${branch}` : null;
    const shouldUseRemote = status.behind > 0 && status.ahead === 0 && remoteRef;
    try {
      commits = await getCommits(database.local_path, limit, shouldUseRemote ? remoteRef : 'HEAD');
    } catch {
      commits = await getCommits(database.local_path, limit);
    }
  } catch (gitError) {
    if (!isNotGitRepositoryError(gitError)) {
      await logger.error('Failed to load database commits', {
        source: 'DatabaseCommits',
        meta: { databaseId: id, error: gitError instanceof Error ? gitError.message : String(gitError) },
      });
      return fail(500, 'Failed to load database commits');
    }
    gitUnavailable = true;
    fetchError = null;
  }

  const body: CommitsResponse = {
    commits,
    branch,
    repositoryUrl: database.repository_url,
    gitUnavailable,
    fetchError,
  };
  return json(body);
};
