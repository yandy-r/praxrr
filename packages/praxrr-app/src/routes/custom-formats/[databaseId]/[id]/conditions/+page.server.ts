import { error, redirect, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import * as customFormatQueries from '#pcd/entities/customFormats/index.ts';
import * as regularExpressionQueries from '#pcd/entities/regularExpressions/index.ts';
import { getLanguagesWithSupport } from '#lib/server/sync/mappings.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import type { ConditionData } from '#shared/pcd/display.ts';
import { isArrType } from '#shared/pcd/types.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: ServerLoad = async ({ params }) => {
  const { databaseId, id } = params;

  if (!databaseId || !id) {
    throw error(400, 'Missing required parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const formatId = parseInt(id, 10);
  if (isNaN(formatId)) {
    throw error(400, 'Invalid format ID');
  }

  const currentDatabase = pcdManager.getById(currentDatabaseId);
  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const format = await customFormatQueries.getById(cache, formatId);
  if (!format) {
    throw error(404, 'Custom format not found');
  }

  const [conditions, patterns] = await Promise.all([
    customFormatQueries.getConditionsForEvaluation(cache, format.name),
    regularExpressionQueries.list(cache),
  ]);

  const availableLanguages = getLanguagesWithSupport();

  return {
    currentDatabase,
    format,
    conditions,
    availablePatterns: patterns.map((p) => ({ id: p.id, name: p.name, pattern: p.pattern })),
    availableLanguages,
    canWriteToBase: canWriteToBase(currentDatabaseId),
  };
};

export const actions: Actions = {
  update: async ({ request, params }) => {
    const { databaseId, id } = params;

    if (!databaseId || !id) {
      return fail(400, { error: 'Missing parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    const formatId = parseInt(id, 10);

    if (isNaN(currentDatabaseId) || isNaN(formatId)) {
      return fail(400, { error: 'Invalid parameters' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const format = await customFormatQueries.getById(cache, formatId);
    if (!format) {
      return fail(404, { error: 'Custom format not found' });
    }

    const originalConditions = await customFormatQueries.getConditionsForEvaluation(cache, format.name);

    const formData = await request.formData();

    const conditionsJson = formData.get('conditions') as string;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    let conditions: ConditionData[] = [];
    try {
      conditions = JSON.parse(conditionsJson || '[]');
    } catch {
      return fail(400, { error: 'Invalid conditions format' });
    }

    const names = conditions.map((c) => c.name.trim().toLowerCase());
    const uniqueNames = new Set(names);
    if (uniqueNames.size !== names.length) {
      return fail(400, { error: 'Condition names must be unique' });
    }

    const hasMissingArrType = conditions.some((c) => !isArrType(c.arrType));
    if (hasMissingArrType) {
      return fail(400, { error: 'Each condition must have at least one Arr type selected' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let result;
    try {
      result = await customFormatQueries.updateConditions({
        databaseId: currentDatabaseId,
        cache,
        layer,
        formatName: format.name,
        originalConditions,
        conditions,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update conditions';
      if (message.toLowerCase().includes('condition')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update conditions',
        source: 'custom-formats/[databaseId]/[id]/conditions',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update conditions',
        source: 'custom-formats/[databaseId]/[id]/conditions',
      });
    }

    throw redirect(303, `/custom-formats/${databaseId}/${id}/conditions`);
  },
};
