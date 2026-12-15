import { error, redirect, fail, type Actions, type ServerLoad } from '@sveltejs/kit';
import { canWriteToBase, getEditPageOverride } from '#pcd/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import {
  getAvailableQualities,
  getLidarrByName,
  getRadarrByName,
  getSonarrByName,
  removeLidarrQualityDefinitions,
  removeRadarrQualityDefinitions,
  removeSonarrQualityDefinitions,
  updateLidarrQualityDefinitions,
  updateRadarrQualityDefinitions,
  updateSonarrQualityDefinitions,
} from '#pcd/entities/mediaManagement/quality-definitions/index.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { internalActionFailure } from '#http/actionFailure.ts';
import { resolveEditTarget } from '../../../arrEditRoute.ts';
import { failWithDomainError } from '../../domainError.ts';

const SOURCE = 'media-management/[databaseId]/quality-definitions/[arrType]/[name]';

/** Explicit per-`arr_type` handlers; any other `arrType` route param is a 404. */
const QUALITY_DEFINITIONS_HANDLERS = {
  radarr: { read: getRadarrByName, update: updateRadarrQualityDefinitions, remove: removeRadarrQualityDefinitions },
  sonarr: { read: getSonarrByName, update: updateSonarrQualityDefinitions, remove: removeSonarrQualityDefinitions },
  lidarr: { read: getLidarrByName, update: updateLidarrQualityDefinitions, remove: removeLidarrQualityDefinitions },
};

export const load = (async ({ params, parent }) => {
  const target = resolveEditTarget(params, QUALITY_DEFINITIONS_HANDLERS);
  if (!target.ok) {
    throw error(target.status, target.message);
  }

  const qualityDefinitionsConfig = await target.handlers.read(target.cache, target.name);
  if (!qualityDefinitionsConfig) {
    throw error(404, 'Quality definitions config not found');
  }

  const availableQualities = await getAvailableQualities(target.cache, target.arrType);
  const parentData = await parent();

  return {
    arrType: target.arrType,
    qualityDefinitionsConfig,
    localOverride: getEditPageOverride(
      target.databaseId,
      'qualityDefinitions',
      target.arrType,
      qualityDefinitionsConfig.name
    ),
    availableQualities,
    canWriteToBase: parentData.canWriteToBase,
  };
}) satisfies ServerLoad;

export const actions = {
  update: async ({ request, params }) => {
    const target = resolveEditTarget(params, QUALITY_DEFINITIONS_HANDLERS);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, arrType, handlers, cache, name } = target;

    const current = await handlers.read(cache, name);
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

    if (layer === 'base' && !canWriteToBase(databaseId)) {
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
      result = await handlers.update({
        databaseId,
        cache,
        layer,
        current,
        input: {
          name: newName.trim(),
          entries,
        },
      });
    } catch (err) {
      return failWithDomainError(err, 'Failed to update quality definitions config', SOURCE);
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update quality definitions config',
        source: SOURCE,
      });
    }

    if (newName.trim() !== name) {
      arrSyncQueries.updateQualityDefinitionsConfigName(name, newName.trim(), { arrType, databaseId });
    }

    throw redirect(303, `/media-management/${databaseId}/quality-definitions`);
  },

  delete: async ({ request, params }) => {
    const target = resolveEditTarget(params, QUALITY_DEFINITIONS_HANDLERS);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, handlers, cache, name } = target;

    const current = await handlers.read(cache, name);
    if (!current) {
      return fail(404, { error: 'Quality definitions config not found' });
    }

    const formData = await request.formData();
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (layer === 'base' && !canWriteToBase(databaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const result = await handlers.remove({ databaseId, cache, layer, current });

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to delete quality definitions config',
        source: SOURCE,
      });
    }

    throw redirect(303, `/media-management/${databaseId}/quality-definitions`);
  },
} satisfies Actions;
