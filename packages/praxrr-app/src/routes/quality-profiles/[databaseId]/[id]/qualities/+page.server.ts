import { error, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
import type { QualitiesEditorData } from '#shared/pcd/display.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export const load: PageServerLoad = async ({ params }) => {
  const { databaseId, id } = params;

  if (!databaseId || !id) {
    throw error(400, 'Missing required parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const profileId = parseInt(id, 10);
  if (isNaN(profileId)) {
    throw error(400, 'Invalid profile ID');
  }

  const currentDatabase = pcdManager.getById(currentDatabaseId);
  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const profile = await cache.kb
    .selectFrom('quality_profiles')
    .select('name')
    .where('id', '=', profileId)
    .executeTakeFirst();

  if (!profile) {
    throw error(404, 'Quality profile not found');
  }

  const ladder = await qualityProfileQueries.qualities(cache, currentDatabaseId, profile.name);
  const { candidates, targetArrTypes, arrTargetUnresolved } = await qualityProfileQueries.availableQualityCandidates(
    cache,
    profile.name,
    ladder
  );
  const qualitiesData: QualitiesEditorData = {
    ...ladder,
    availableQualities: candidates,
    targetArrTypes,
    arrTargetUnresolved,
  };

  return {
    currentDatabase,
    qualities: qualitiesData,
    profileName: profile.name,
    canWriteToBase: canWriteToBase(currentDatabaseId),
  };
};

export const actions: Actions = {
  update: async ({ request, params }) => {
    const { databaseId, id } = params;

    if (!databaseId || !id) {
      return fail(400, { error: 'Missing required parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }

    const profileId = parseInt(id, 10);
    if (isNaN(profileId)) {
      return fail(400, { error: 'Invalid profile ID' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const formData = await request.formData();

    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;
    const orderedItemsJson = formData.get('orderedItems') as string;

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let orderedItems: Array<{
      type: 'quality' | 'group';
      name: string;
      position: number;
      enabled: boolean;
      upgradeUntil: boolean;
      members?: Array<{ name: string }>;
    }> = [];
    try {
      orderedItems = JSON.parse(orderedItemsJson || '[]');
    } catch {
      return fail(400, { error: 'Invalid ordered items format' });
    }

    // Validate: only one item can have upgradeUntil set to true
    const upgradeUntilCount = orderedItems.filter((item) => item.upgradeUntil).length;
    if (upgradeUntilCount > 1) {
      return fail(400, { error: 'Only one quality can be marked as "upgrade until"' });
    }

    const profile = await cache.kb
      .selectFrom('quality_profiles')
      .select('name')
      .where('id', '=', profileId)
      .executeTakeFirst();

    if (!profile) {
      return fail(404, { error: 'Quality profile not found' });
    }

    let result;
    try {
      result = await qualityProfileQueries.updateQualities({
        databaseId: currentDatabaseId,
        cache,
        layer,
        profileName: profile.name,
        input: {
          orderedItems,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update qualities';
      if (message.toLowerCase().includes('upgrade until')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update qualities',
        source: 'quality-profiles/[databaseId]/[id]/qualities',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update qualities',
        source: 'quality-profiles/[databaseId]/[id]/qualities',
      });
    }

    return { success: true };
  },
};
