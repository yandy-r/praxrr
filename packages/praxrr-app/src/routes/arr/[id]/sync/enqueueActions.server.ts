import { fail } from '@sveltejs/kit';
import type { Actions } from '@sveltejs/kit';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrSyncQueries } from '$db/queries/arrSync.ts';
import { logger } from '$logger/logger.ts';
import { enqueueJob } from '$lib/server/jobs/queueService.ts';
import { buildJobDisplayName } from '$lib/server/jobs/display.ts';
import { METADATA_PROFILE_UNSUPPORTED_ERROR, supportsMetadataProfiles } from './syncSectionStatus.server.ts';

const SYNC_ENQUEUE_FAILED_ERROR = 'Failed to queue the sync. Check the server logs for details.';

export const enqueueActions = {
  syncDelayProfiles: async ({ params }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }

    try {
      arrSyncQueries.setDelayProfilesStatusPending(id);
      const queued = enqueueJob({
        jobType: 'arr.sync.delayProfiles',
        runAt: new Date().toISOString(),
        payload: { instanceId: id },
        source: 'manual',
      });

      await logger.info(`Queued delay profiles sync for "${instance.name}"`, {
        source: 'sync',
        meta: {
          jobId: queued.id,
          instanceId: id,
          instanceName: instance.name,
          displayName: buildJobDisplayName('arr.sync.delayProfiles', { instanceId: id }),
        },
      });

      return { success: true, message: 'Delay profiles sync queued', jobId: queued.id };
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      await logger.error(`Delay profiles sync enqueue failed for "${instance.name}"`, {
        source: 'sync',
        meta: { instanceId: id, error: errorMsg },
      });
      return fail(500, { error: SYNC_ENQUEUE_FAILED_ERROR });
    }
  },

  syncQualityProfiles: async ({ params }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }

    try {
      arrSyncQueries.setQualityProfilesStatusPending(id);
      const queued = enqueueJob({
        jobType: 'arr.sync.qualityProfiles',
        runAt: new Date().toISOString(),
        payload: { instanceId: id },
        source: 'manual',
      });

      await logger.info(`Queued quality profiles sync for "${instance.name}"`, {
        source: 'sync',
        meta: {
          jobId: queued.id,
          instanceId: id,
          instanceName: instance.name,
          displayName: buildJobDisplayName('arr.sync.qualityProfiles', { instanceId: id }),
        },
      });

      return { success: true, message: 'Quality profiles sync queued', jobId: queued.id };
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      await logger.error(`Quality profiles sync enqueue failed for "${instance.name}"`, {
        source: 'sync',
        meta: { instanceId: id, error: errorMsg },
      });
      return fail(500, { error: SYNC_ENQUEUE_FAILED_ERROR });
    }
  },

  syncMediaManagement: async ({ params }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }

    try {
      arrSyncQueries.setMediaManagementStatusPending(id);
      const queued = enqueueJob({
        jobType: 'arr.sync.mediaManagement',
        runAt: new Date().toISOString(),
        payload: { instanceId: id },
        source: 'manual',
      });

      await logger.info(`Queued media management sync for "${instance.name}"`, {
        source: 'sync',
        meta: {
          jobId: queued.id,
          instanceId: id,
          instanceName: instance.name,
          displayName: buildJobDisplayName('arr.sync.mediaManagement', { instanceId: id }),
        },
      });

      return { success: true, message: 'Media management sync queued', jobId: queued.id };
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      await logger.error(`Media management sync enqueue failed for "${instance.name}"`, {
        source: 'sync',
        meta: { instanceId: id, error: errorMsg },
      });
      return fail(500, { error: SYNC_ENQUEUE_FAILED_ERROR });
    }
  },

  syncMetadataProfiles: async ({ params }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }
    if (!supportsMetadataProfiles(instance.type)) {
      return fail(400, { error: METADATA_PROFILE_UNSUPPORTED_ERROR });
    }

    try {
      const jobType = 'arr.sync.metadataProfiles';

      arrSyncQueries.setMetadataProfilesStatusPending(id);
      const queued = enqueueJob({
        jobType,
        runAt: new Date().toISOString(),
        payload: { instanceId: id },
        source: 'manual',
      });

      await logger.info(`Queued metadata profiles sync for "${instance.name}"`, {
        source: 'sync',
        meta: {
          jobId: queued.id,
          instanceId: id,
          instanceName: instance.name,
          displayName: buildJobDisplayName(jobType, { instanceId: id }),
        },
      });

      return { success: true, message: 'Metadata profiles sync queued', jobId: queued.id };
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      await logger.error(`Metadata profiles sync enqueue failed for "${instance.name}"`, {
        source: 'sync',
        meta: { instanceId: id, error: errorMsg },
      });

      return fail(500, { error: SYNC_ENQUEUE_FAILED_ERROR });
    }
  },
} satisfies Actions;
