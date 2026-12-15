import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from '@sveltejs/kit';
import { trashGuideManager } from '#lib/server/trashguide/index.ts';
import { TrashGuideSourceConflictError, TrashGuideSourceValidationError } from '#lib/server/trashguide/manager.ts';
import { TrashGuideFetcherError } from '#lib/server/trashguide/types.ts';
import { repositoryErrorMessage } from '#pcd/core/repositoryErrors.ts';
import { internalActionFailure } from '#http/actionFailure.ts';
import { logger } from '#logger/logger.ts';
import { isValidScheduleIntervalMinutes, SYNC_STRATEGY_RANGE_ERROR } from '#jobs/scheduleUtils.ts';

const UNUSABLE_SOURCE_MESSAGE =
  'This repository is not a usable TRaSH Guides source: its metadata.json is missing, invalid or does not cover the selected Arr type.';

/** Fetch failures the user can fix. Any other code is unexpected and returns a generic 500. */
const FETCH_ERROR_MESSAGES: Partial<Record<TrashGuideFetcherError['code'], string>> = {
  repository_url_invalid: 'Repository URL must be a valid GitHub repository (https://github.com/username/repo)',
  git_ref_error: 'Branch not found in the repository. Check the branch name and try again.',
  git_auth_error: 'Repository not found or access denied. Check the repository URL; it must be public.',
  git_network_error: 'The repository could not be reached. Check network access and try again.',
  metadata_missing: UNUSABLE_SOURCE_MESSAGE,
  metadata_invalid: UNUSABLE_SOURCE_MESSAGE,
  metadata_path_missing: UNUSABLE_SOURCE_MESSAGE,
  arr_type_unsupported: UNUSABLE_SOURCE_MESSAGE,
};

export const actions = {
  default: async ({ request }) => {
    const formData = await request.formData();

    const name = formData.get('name')?.toString().trim() || '';
    const arrType = formData.get('arr_type')?.toString().trim() || '';
    const repositoryUrl = formData.get('repository_url')?.toString().trim() || '';
    const branch = formData.get('branch')?.toString().trim() || 'master';
    const scoreProfile = formData.get('score_profile')?.toString().trim() || 'default';
    const syncStrategy = parseInt(formData.get('sync_strategy')?.toString() || '60', 10);
    const autoPull = formData.get('auto_pull') === '1';

    if (!name) {
      return fail(400, { error: 'Name is required' });
    }

    if (!arrType || (arrType !== 'radarr' && arrType !== 'sonarr')) {
      return fail(422, { error: 'Arr type must be radarr or sonarr' });
    }

    if (!isValidScheduleIntervalMinutes(syncStrategy)) {
      return fail(400, { error: SYNC_STRATEGY_RANGE_ERROR });
    }

    try {
      await trashGuideManager.createSource({
        name,
        repositoryUrl,
        branch,
        arrType,
        scoreProfile,
        syncStrategy,
        autoPull,
        enabled: true,
      });

      await logger.info(`Added TRaSH Guide source: ${name}`, {
        source: 'databases/new/trash-guide',
        meta: { name, arrType, scoreProfile },
      });

      redirect(303, '/databases');
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && 'location' in error) {
        throw error;
      }

      if (error instanceof TrashGuideSourceConflictError) {
        return fail(400, {
          error:
            error.conflictField === 'name'
              ? 'A source with this name already exists'
              : 'A TRaSH Guide source for this Arr type already exists',
        });
      }

      if (error instanceof TrashGuideSourceValidationError) {
        return fail(422, { error: error.message });
      }

      const knownError =
        error instanceof TrashGuideFetcherError
          ? (FETCH_ERROR_MESSAGES[error.code] ?? repositoryErrorMessage(error.cause))
          : null;
      if (knownError) {
        await logger.warn('Rejected TRaSH Guide source', {
          source: 'databases/new/trash-guide',
          meta: { error, name, arrType, repositoryUrl },
        });

        return fail(400, { error: knownError });
      }

      return internalActionFailure(error, {
        message: 'Failed to add TRaSH Guide source',
        source: 'databases/new/trash-guide',
        meta: { name, arrType, repositoryUrl },
      });
    }
  },
} satisfies Actions;
