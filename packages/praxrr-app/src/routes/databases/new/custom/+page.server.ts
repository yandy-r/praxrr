import { fail, redirect } from '@sveltejs/kit';
import type { Actions, ServerLoad } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { repositoryErrorMessage } from '#pcd/core/repositoryErrors.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { logger } from '#logger/logger.ts';
import { schedulePcdSyncForDatabase } from '#lib/server/jobs/init.ts';
import { isValidScheduleIntervalMinutes, SYNC_STRATEGY_RANGE_ERROR } from '#jobs/scheduleUtils.ts';

function getFirstNonEmptyFormValue(formData: FormData, key: string): string | undefined {
  const values = formData
    .getAll(key)
    .map((value) => value.toString().trim())
    .filter((value) => value.length > 0);
  return values.length > 0 ? values[0] : undefined;
}

const NOVELTY_HOSTS: ReadonlyArray<readonly [type: string, hosts: readonly string[]]> = [
  ['youtube', ['youtube.com', 'youtu.be']],
  ['twitter', ['twitter.com', 'x.com']],
  ['reddit', ['reddit.com']],
];

/** Novelty-page type when the URL's hostname is (a subdomain of) a known non-repository site. */
function noveltyHostType(url: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const [type, hosts] of NOVELTY_HOSTS) {
    if (hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) return type;
  }
  return null;
}

export const load: ServerLoad = ({ url }) => {
  const name = url.searchParams.get('name') || '';
  const branch = url.searchParams.get('branch') || '';
  const syncStrategy = url.searchParams.get('sync_strategy') || '';
  const autoPull = url.searchParams.get('auto_pull') || '';
  const localOpsEnabled = url.searchParams.get('local_ops_enabled') || '';
  const gitUserName = url.searchParams.get('git_user_name') || '';
  const gitUserEmail = url.searchParams.get('git_user_email') || '';

  return {
    formData: {
      name,
      branch,
      syncStrategy,
      autoPull,
      localOpsEnabled,
      gitUserName,
      gitUserEmail,
    },
  };
};

export const actions = {
  default: async ({ request }) => {
    const formData = await request.formData();

    const name = getFirstNonEmptyFormValue(formData, 'name');
    const repositoryUrl = getFirstNonEmptyFormValue(formData, 'repository_url');
    const branch = getFirstNonEmptyFormValue(formData, 'branch');
    const syncStrategy = parseInt(formData.get('sync_strategy')?.toString() || '0', 10);
    const autoPull = formData.get('auto_pull') === '1';
    const localOpsEnabled = formData.get('local_ops_enabled') === '1';
    const personalAccessToken = getFirstNonEmptyFormValue(formData, 'personal_access_token');
    const gitUserName = getFirstNonEmptyFormValue(formData, 'git_user_name');
    const gitUserEmail = getFirstNonEmptyFormValue(formData, 'git_user_email');
    const conflictStrategy = formData.get('conflict_strategy')?.toString().trim() || 'override';

    if (!name || !repositoryUrl) {
      await logger.warn('Attempted to link database with missing required fields', {
        source: 'databases/new/custom',
        meta: { name, repositoryUrl },
      });

      return fail(400, {
        error: 'Name and repository URL are required',
        values: { name, repository_url: repositoryUrl },
      });
    }
    if (!isValidScheduleIntervalMinutes(syncStrategy)) {
      return fail(400, {
        error: SYNC_STRATEGY_RANGE_ERROR,
        values: { name, repository_url: repositoryUrl },
      });
    }
    const requiresGitIdentity = !!personalAccessToken && !localOpsEnabled;
    if (requiresGitIdentity && (!gitUserName || !gitUserEmail)) {
      return fail(400, {
        error: 'Git author name and email are required when PAT is set and Local Ops Only is disabled',
        values: {
          name,
          repository_url: repositoryUrl,
          branch: branch ?? '',
          git_user_name: gitUserName ?? '',
          git_user_email: gitUserEmail ?? '',
        },
      });
    }

    // Check for common non-GitHub URLs and redirect to bruh page
    const bruhParams = new URLSearchParams({
      name: name,
      branch: branch || '',
      sync_strategy: syncStrategy.toString(),
      auto_pull: autoPull ? '1' : '0',
      local_ops_enabled: localOpsEnabled ? '1' : '0',
      git_user_name: gitUserName || '',
      git_user_email: gitUserEmail || '',
    });

    const bruhType = noveltyHostType(repositoryUrl);
    if (bruhType) {
      redirect(
        303,
        `/databases/bruh?url=${encodeURIComponent(repositoryUrl)}&type=${bruhType}&${bruhParams.toString()}`
      );
    }

    if (databaseInstancesQueries.nameExists(name)) {
      await logger.warn('Attempted to link database with duplicate name', {
        source: 'databases/new/custom',
        meta: { name },
      });

      return fail(400, {
        error: 'A database with this name already exists',
        values: { name, repository_url: repositoryUrl },
      });
    }

    try {
      await logger.debug('Link database request parsed', {
        source: 'databases/new/custom',
        meta: {
          name,
          repositoryUrl,
          hasPersonalAccessToken: !!personalAccessToken,
          patValueCount: formData.getAll('personal_access_token').length,
        },
      });

      const instance = await pcdManager.link({
        name,
        repositoryUrl,
        branch,
        syncStrategy,
        autoPull,
        personalAccessToken,
        localOpsEnabled,
        gitUserName,
        gitUserEmail,
        conflictStrategy,
      });

      await logger.info(`Linked new database: ${name}`, {
        source: 'databases/new/custom',
        meta: { id: instance.id, name, repositoryUrl },
      });

      schedulePcdSyncForDatabase(instance.id);

      redirect(303, '/databases');
    } catch (error) {
      // Re-throw redirect errors (they're not actual errors)
      if (error && typeof error === 'object' && 'status' in error && 'location' in error) {
        throw error;
      }

      const knownError = repositoryErrorMessage(error);
      if (knownError) {
        await logger.warn('Rejected database link', {
          source: 'databases/new/custom',
          meta: { error, name, repositoryUrl },
        });

        return fail(400, {
          error: knownError,
          values: { name, repository_url: repositoryUrl },
        });
      }

      await logger.error('Failed to link database', {
        source: 'databases/new/custom',
        meta: {
          error,
          name,
          repositoryUrl,
          hasPersonalAccessToken: !!personalAccessToken,
        },
      });

      return fail(500, {
        error: 'Failed to link database. Check the repository URL, branch and credentials, then try again.',
        values: { name, repository_url: repositoryUrl },
      });
    }
  },
} satisfies Actions;
