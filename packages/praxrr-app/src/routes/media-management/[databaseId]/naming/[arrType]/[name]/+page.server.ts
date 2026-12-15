import { error, redirect, fail, type Actions, type ServerLoad } from '@sveltejs/kit';
import type { OperationLayer, PCDCache, WriteResult } from '#pcd/index.ts';
import { canWriteToBase, getEditPageOverride } from '#pcd/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import {
  getLidarrByName,
  getRadarrByName,
  getSonarrByName,
  removeLidarrNaming,
  removeRadarrNaming,
  removeSonarrNaming,
  updateLidarrNaming,
  updateRadarrNaming,
  updateSonarrNaming,
} from '#pcd/entities/mediaManagement/naming/index.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { logger } from '#logger/logger.ts';
import { ARR_APPS } from '#shared/arr/capabilities.ts';
import { internalActionFailure } from '#http/actionFailure.ts';
import { resolveEditTarget } from '../../../arrEditRoute.ts';
import {
  parseLidarrNamingForm,
  parseRadarrNamingForm,
  parseSonarrNamingForm,
  type ParsedNamingForm,
} from './namingForms.ts';

const SOURCE = 'media-management/[databaseId]/naming/[arrType]/[name]';

interface WriteContext {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
}

/** A naming config read from the cache, with form parsing and writes bound to its Arr. */
interface FoundNaming<A extends string, T> {
  /** Serializable page data; `arrType` and `config` stay paired so the page can narrow its form. */
  view: { arrType: A; config: T };
  /** Parse the Arr-specific form fields; on success, returns the update to run. */
  prepareUpdate: (
    formData: FormData
  ) => { error: string } | { run: (context: WriteContext, name: string) => Promise<WriteResult> };
  remove: (context: WriteContext) => Promise<WriteResult>;
}

function bindHandlers<A extends string, T, F>(
  arrType: A,
  read: (cache: PCDCache, name: string) => Promise<T | null>,
  parse: (formData: FormData, current: T) => ParsedNamingForm<F>,
  update: (options: WriteContext & { current: T; input: F & { name: string } }) => Promise<WriteResult>,
  remove: (options: WriteContext & { current: T }) => Promise<WriteResult>
) {
  return async (cache: PCDCache, name: string): Promise<FoundNaming<A, T> | null> => {
    const current = await read(cache, name);
    if (!current) {
      return null;
    }
    return {
      view: { arrType, config: current },
      prepareUpdate: (formData) => {
        const parsed = parse(formData, current);
        if ('error' in parsed) {
          return parsed;
        }
        return {
          run: (context, newName) => update({ ...context, current, input: { ...parsed.fields, name: newName } }),
        };
      },
      remove: (context) => remove({ ...context, current }),
    };
  };
}

/** Explicit per-`arr_type` handlers; any other `arrType` route param is a 404. */
const FIND_NAMING = {
  radarr: bindHandlers('radarr', getRadarrByName, parseRadarrNamingForm, updateRadarrNaming, removeRadarrNaming),
  sonarr: bindHandlers('sonarr', getSonarrByName, parseSonarrNamingForm, updateSonarrNaming, removeSonarrNaming),
  lidarr: bindHandlers('lidarr', getLidarrByName, parseLidarrNamingForm, updateLidarrNaming, removeLidarrNaming),
};

export const load = (async ({ params, parent }) => {
  const target = resolveEditTarget(params, FIND_NAMING);
  if (!target.ok) {
    throw error(target.status, target.message);
  }

  const found = await target.handlers(target.cache, target.name);
  if (!found) {
    throw error(404, 'Naming config not found');
  }

  const parentData = await parent();

  return {
    naming: found.view,
    localOverride: getEditPageOverride(target.databaseId, 'naming', target.arrType, found.view.config.name),
    canWriteToBase: parentData.canWriteToBase,
  };
}) satisfies ServerLoad;

export const actions = {
  update: async ({ request, params }) => {
    const target = resolveEditTarget(params, FIND_NAMING);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, arrType, cache, name } = target;

    const found = await target.handlers(cache, name);
    if (!found) {
      return fail(404, { error: 'Naming config not found' });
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

    const prepared = found.prepareUpdate(formData);
    if ('error' in prepared) {
      return fail(400, { error: prepared.error });
    }

    let result;
    try {
      result = await prepared.run({ databaseId, cache, layer }, newName.trim());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update naming config';
      if (message.includes('already exists')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, { message: 'Failed to update naming config', source: SOURCE });
    }

    if (!result.success) {
      return internalActionFailure(result.error, { message: 'Failed to update naming config', source: SOURCE });
    }

    if (newName.trim() !== name) {
      try {
        arrSyncQueries.updateNamingConfigName(name, newName.trim(), { arrType, databaseId });
      } catch (err) {
        await logger.error(`Failed to sync updated ${ARR_APPS[arrType].label} naming config name`, {
          source: 'naming-update',
          meta: {
            databaseId,
            oldName: name,
            newName: newName.trim(),
            error: err instanceof Error ? err.message : String(err),
          },
        });
      }
    }

    throw redirect(303, `/media-management/${databaseId}/naming`);
  },

  delete: async ({ request, params }) => {
    const target = resolveEditTarget(params, FIND_NAMING);
    if (!target.ok) {
      return fail(target.status, { error: target.message });
    }
    const { databaseId, arrType, cache, name } = target;

    const found = await target.handlers(cache, name);
    if (!found) {
      return fail(404, { error: 'Naming config not found' });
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

    let result;
    try {
      result = await found.remove({ databaseId, cache, layer });
    } catch (err) {
      await logger.error(`Failed to delete ${ARR_APPS[arrType].label} naming config`, {
        source: 'naming-delete',
        meta: {
          databaseId,
          name,
          error: err instanceof Error ? err.message : String(err),
        },
      });
      return internalActionFailure(err, { message: 'Failed to delete naming config', source: SOURCE });
    }

    if (!result.success) {
      return internalActionFailure(result.error, { message: 'Failed to delete naming config', source: SOURCE });
    }

    throw redirect(303, `/media-management/${databaseId}/naming`);
  },
} satisfies Actions;
