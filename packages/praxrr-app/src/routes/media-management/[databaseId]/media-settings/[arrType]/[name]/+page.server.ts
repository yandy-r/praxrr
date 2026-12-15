import { error, redirect, fail, type Actions, type ServerLoad } from '@sveltejs/kit';
import type { OperationLayer, PCDCache, WriteResult } from '#pcd/index.ts';
import { canWriteToBase, getEditPageOverride } from '#pcd/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import {
  getLidarrByName,
  getRadarrByName,
  getSonarrByName,
  removeLidarrMediaSettings,
  removeRadarrMediaSettings,
  removeSonarrMediaSettings,
  updateLidarrMediaSettings,
  updateRadarrMediaSettings,
  updateSonarrMediaSettings,
} from '#pcd/entities/mediaManagement/media-settings/index.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import type { PropersRepacks } from '#shared/pcd/mediaManagement.ts';
import { loadSectionModes } from '#lib/server/disclosure/loadSectionModes.ts';
import { MEDIA_SETTINGS_KEYS } from '#shared/disclosure/sectionKeys.ts';
import { internalActionFailure } from '#http/actionFailure.ts';
import { resolveEditTarget } from '../../../arrEditRoute.ts';

const SOURCE = 'media-management/[databaseId]/media-settings/[arrType]/[name]';

interface MediaSettingsInput {
  name: string;
  propersRepacks: PropersRepacks;
  enableMediaInfo: boolean;
}

interface WriteContext {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
}

/** A config read from the cache, with update/delete bound to its Arr-specific writers. */
interface FoundMediaSettings<T> {
  config: T;
  update: (context: WriteContext, input: MediaSettingsInput) => Promise<WriteResult>;
  remove: (context: WriteContext) => Promise<WriteResult>;
}

function bindHandlers<T>(
  read: (cache: PCDCache, name: string) => Promise<T | null>,
  update: (options: WriteContext & { current: T; input: MediaSettingsInput }) => Promise<WriteResult>,
  remove: (options: WriteContext & { current: T }) => Promise<WriteResult>
) {
  return async (cache: PCDCache, name: string): Promise<FoundMediaSettings<T> | null> => {
    const current = await read(cache, name);
    if (!current) {
      return null;
    }
    return {
      config: current,
      update: (context, input) => update({ ...context, current, input }),
      remove: (context) => remove({ ...context, current }),
    };
  };
}

/** Explicit per-`arr_type` handlers; any other `arrType` route param is a 404. */
const FIND_MEDIA_SETTINGS = {
  radarr: bindHandlers(getRadarrByName, updateRadarrMediaSettings, removeRadarrMediaSettings),
  sonarr: bindHandlers(getSonarrByName, updateSonarrMediaSettings, removeSonarrMediaSettings),
  lidarr: bindHandlers(getLidarrByName, updateLidarrMediaSettings, removeLidarrMediaSettings),
};

export const load = (async ({ params, parent, locals }) => {
  const target = resolveEditTarget(params, FIND_MEDIA_SETTINGS);
  if (!target.ok) {
    throw error(target.status, target.message);
  }

  const found = await target.handlers(target.cache, target.name);
  if (!found) {
    throw error(404, 'Media settings config not found');
  }

  const parentData = await parent();
  const mediaSettingsSectionModes = loadSectionModes(locals.user?.id, MEDIA_SETTINGS_KEYS);

  return {
    arrType: target.arrType,
    mediaSettingsConfig: found.config,
    localOverride: getEditPageOverride(target.databaseId, 'mediaSettings', target.arrType, found.config.name),
    canWriteToBase: parentData.canWriteToBase,
    mediaSettingsSectionModes,
  };
}) satisfies ServerLoad;

export const actions = {
  update: async ({ request, params }) => {
    const target = resolveEditTarget(params, FIND_MEDIA_SETTINGS);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, arrType, cache, name } = target;

    const found = await target.handlers(cache, name);
    if (!found) {
      return fail(404, { error: 'Media settings config not found' });
    }

    const formData = await request.formData();
    const newName = formData.get('name') as string;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (!newName?.trim()) {
      return fail(400, { error: 'Name is required' });
    }

    if (layer === 'base' && !canWriteToBase(databaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const propersRepacks = formData.get('propersRepacks') as PropersRepacks;
    const enableMediaInfo = formData.get('enableMediaInfo') === 'true';

    let result;
    try {
      result = await found.update(
        { databaseId, cache, layer },
        {
          name: newName.trim(),
          propersRepacks: propersRepacks || 'doNotPrefer',
          enableMediaInfo,
        }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update media settings config';
      if (message.includes('already exists')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, { message: 'Failed to update media settings config', source: SOURCE });
    }

    if (!result.success) {
      return internalActionFailure(result.error, { message: 'Failed to update media settings config', source: SOURCE });
    }

    if (newName.trim() !== name) {
      arrSyncQueries.updateMediaSettingsConfigName(name, newName.trim(), { arrType, databaseId });
    }

    throw redirect(303, `/media-management/${databaseId}/media-settings`);
  },

  delete: async ({ request, params }) => {
    const target = resolveEditTarget(params, FIND_MEDIA_SETTINGS);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, cache, name } = target;

    const found = await target.handlers(cache, name);
    if (!found) {
      return fail(404, { error: 'Media settings config not found' });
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

    const result = await found.remove({ databaseId, cache, layer });

    if (!result.success) {
      return internalActionFailure(result.error, { message: 'Failed to delete media settings config', source: SOURCE });
    }

    throw redirect(303, `/media-management/${databaseId}/media-settings`);
  },
} satisfies Actions;
