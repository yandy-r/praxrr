import { error, redirect, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import { getRadarrByName, getAvailableQualities } from '#pcd/entities/mediaManagement/quality-definitions/read.ts';
import {
  updateRadarrQualityDefinitions,
  removeRadarrQualityDefinitions,
} from '#pcd/entities/mediaManagement/quality-definitions/index.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
  const { databaseId, name } = params;

  if (!databaseId || !name) {
    throw error(400, 'Missing parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const decodedName = name;
  const qualityDefinitionsConfig = await getRadarrByName(cache, decodedName);

  if (!qualityDefinitionsConfig) {
    throw error(404, 'Quality definitions config not found');
  }

  const availableQualities = await getAvailableQualities(cache, 'radarr');
  const parentData = await parent();

  return {
    qualityDefinitionsConfig,
    availableQualities,
    canWriteToBase: parentData.canWriteToBase,
  };
};

export const actions: Actions = {
  update: async ({ request, params }) => {
    const { databaseId, name } = params;

    if (!databaseId || !name) {
      return fail(400, { error: 'Missing parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const decodedName = name;
    const current = await getRadarrByName(cache, decodedName);
    if (!current) {
      return fail(404, { error: 'Quality definitions config not found' });
    }

    const formData = await request.formData();
    const newName = formData.get('name') as string;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;
    const entriesJson = formData.get('entries') as string;

    if (!newName?.trim()) {
      return fail(400, { error: 'Name is required' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let entries;
    try {
      entries = JSON.parse(entriesJson || '[]');
    } catch {
      return fail(400, { error: 'Invalid entries data' });
    }

    let result;
    try {
      result = await updateRadarrQualityDefinitions({
        databaseId: currentDatabaseId,
        cache,
        layer,
        current,
        input: {
          name: newName.trim(),
          entries,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update quality definitions config';
      if (message.includes('already exists') || message.toLowerCase().includes('duplicate')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update quality definitions config',
        source: 'media-management/[databaseId]/quality-definitions/radarr/[name]',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update quality definitions config',
        source: 'media-management/[databaseId]/quality-definitions/radarr/[name]',
      });
    }

    if (newName.trim() !== decodedName) {
      arrSyncQueries.updateQualityDefinitionsConfigName(decodedName, newName.trim(), {
        arrType: 'radarr',
        databaseId: currentDatabaseId,
      });
    }

    throw redirect(303, `/media-management/${databaseId}/quality-definitions`);
  },

  delete: async ({ request, params }) => {
    const { databaseId, name } = params;

    if (!databaseId || !name) {
      return fail(400, { error: 'Missing parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const decodedName = name;
    const current = await getRadarrByName(cache, decodedName);
    if (!current) {
      return fail(404, { error: 'Quality definitions config not found' });
    }

    const formData = await request.formData();
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const result = await removeRadarrQualityDefinitions({
      databaseId: currentDatabaseId,
      cache,
      layer,
      current,
    });

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to delete quality definitions config',
        source: 'media-management/[databaseId]/quality-definitions/radarr/[name]',
      });
    }

    throw redirect(303, `/media-management/${databaseId}/quality-definitions`);
  },
};
