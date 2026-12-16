import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { databaseInstancesQueries, type DatabaseInstance } from '#db/queries/databaseInstances.ts';
import {
  getBranches,
  getIncomingChanges,
  getRepoInfo,
  getStatus,
  isGitFetchError,
  isGitRepositoryRoot,
  isNotGitRepositoryError,
  readIncomingChanges,
  toGitFetchFailure,
  type GitFetchFailure,
} from '#utils/git/index.ts';
import type { GitStatus, IncomingChanges } from '#utils/git/types.ts';
import { logger } from '#logger/logger.ts';
import { listDraftEntityChanges } from '#pcd/ops/draftChanges.ts';
import { buildWorkingTreeFileChanges, capStatusUntracked } from '#pcd/ops/workingTreeFileChanges.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { parsePositiveInteger } from '#http/params.ts';

type ChangesResponse = components['schemas']['PcdChangesResponse'];
type ErrorResponse = components['schemas']['PcdErrorResponse'];

function fail(status: number, error: string): Response {
  const body: ErrorResponse = { error };
  return json(body, { status });
}

function emptyGitStatus(): GitStatus {
  return {
    branch: '',
    isDirty: false,
    ahead: 0,
    behind: 0,
    untracked: [],
    modified: [],
    deleted: [],
    staged: [],
  };
}

function emptyIncomingChanges(): IncomingChanges {
  return {
    hasUpdates: false,
    commitsBehind: 0,
    commits: [],
  };
}

/**
 * GET /api/v1/pcd/{databaseId}/changes
 *
 * Gather local git status, incoming changes, branch list, and repo metadata for a database.
 * Includes draft entity changes when PAT-based developer access is present. A source that is not a
 * Git repository root returns empty Git fields with `gitUnavailable: true` instead of failing.
 */
export const GET: RequestHandler = async ({ params }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) return fail(400, databaseIdResult.error);
  const id = databaseIdResult.value;

  const database = databaseInstancesQueries.getById(id);
  if (!database) return fail(404, 'Database not found');

  try {
    return json(await loadChanges(id, database));
  } catch (loadError) {
    await logger.error('Failed to load database changes', {
      source: 'DatabaseChanges',
      meta: { databaseId: id, error: loadError instanceof Error ? loadError.message : String(loadError) },
    });
    return fail(500, 'Failed to load database changes');
  }
};

async function loadChanges(id: number, database: DatabaseInstance): Promise<ChangesResponse> {
  let personalAccessToken: string | undefined;
  try {
    personalAccessToken = await getDecryptedDatabasePersonalAccessToken(id);
  } catch {
    personalAccessToken = undefined;
  }
  // Defaults are the non-Git fallback; they are replaced only when the repository can be read.
  let status: GitStatus = emptyGitStatus();
  let incomingChanges: IncomingChanges = emptyIncomingChanges();
  let branches: string[] = [];
  let gitUnavailable = true;
  let fetchError: GitFetchFailure | null = null;

  // A failed remote fetch (e.g. revoked token) is reported to the page instead of being shown as
  // "up to date"; incoming changes then fall back to the last fetched remote-tracking ref.
  const loadIncomingChanges = async (): Promise<IncomingChanges> => {
    try {
      return await getIncomingChanges(database.local_path, { personalAccessToken });
    } catch (fetchFailure) {
      if (!isGitFetchError(fetchFailure)) {
        throw fetchFailure;
      }
      fetchError = toGitFetchFailure(fetchFailure);
      await logger.warn('Database remote fetch failed while loading changes', {
        source: 'DatabaseChanges',
        meta: { databaseId: id, kind: fetchFailure.kind, detail: fetchFailure.detail },
      });
      return await readIncomingChanges(database.local_path);
    }
  };

  // A local-path source copied without `.git` can sit inside another repository (for example the
  // dev checkout); git would then report that parent repository, so require a repository root.
  if (await isGitRepositoryRoot(database.local_path)) {
    try {
      [status, incomingChanges, branches] = await Promise.all([
        getStatus(database.local_path),
        loadIncomingChanges(),
        getBranches(database.local_path),
      ]);
      gitUnavailable = false;
    } catch (gitError) {
      if (!isNotGitRepositoryError(gitError)) {
        throw gitError;
      }
      fetchError = null;
    }
  }

  const repoInfo = await getRepoInfo(database.repository_url, personalAccessToken);

  // Only fetch draft changes for developers
  let draftChanges = null;
  let untrackedOverflow = 0;
  if (database.has_personal_access_token || database.personal_access_token) {
    draftChanges = listDraftEntityChanges(id);

    // Append working-tree file changes (modified + untracked, excluding deps/ and ops/); untracked
    // entries are capped so a large untracked tree cannot flood the response (YAN-753).
    const fileChanges = buildWorkingTreeFileChanges(status, new Date().toISOString());
    draftChanges.push(...fileChanges.changes);
    untrackedOverflow = fileChanges.untrackedOverflow;
  }

  const capped = capStatusUntracked(status);

  return {
    status: capped.status,
    untrackedTotal: capped.untrackedTotal,
    untrackedOverflow,
    incomingChanges,
    branches,
    repoInfo,
    draftChanges,
    gitUnavailable,
    fetchError,
  };
}
