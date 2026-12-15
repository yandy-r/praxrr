import { error, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase } from '#pcd/index.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';
import { parseOperationLayer } from '#pcd/index.ts';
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

  const scoringData = await qualityProfileQueries.scoring(cache, currentDatabaseId, profile.name);

  return {
    currentDatabase,
    profileName: profile.name,
    scoring: scoringData,
    canWriteToBase: canWriteToBase(currentDatabaseId),
  };
};

/** Strict integer parse for a form field: `null` for missing, empty, fractional or non-numeric input. */
function parseIntegerField(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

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

    // Parse without `|| default` coercion so 0/empty/garbage is validated, not silently replaced (YAN-495).
    const minimumScore = parseIntegerField(formData.get('minimumScore'));
    if (minimumScore === null) {
      return fail(400, { error: 'Minimum score must be an integer' });
    }
    const upgradeUntilScore = parseIntegerField(formData.get('upgradeUntilScore'));
    if (upgradeUntilScore === null) {
      return fail(400, { error: 'Upgrade until score must be an integer' });
    }
    const upgradeScoreIncrement = parseIntegerField(formData.get('upgradeScoreIncrement'));
    if (upgradeScoreIncrement === null || upgradeScoreIncrement < 1) {
      return fail(400, { error: 'Upgrade score increment must be at least 1' });
    }
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;
    const customFormatScoresJson = formData.get('customFormatScores') as string;

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    let customFormatScores: Array<{
      customFormatName: string;
      arrType: string;
      score: number | null;
    }> = [];
    try {
      customFormatScores = JSON.parse(customFormatScoresJson || '[]');
    } catch {
      return fail(400, { error: 'Invalid custom format scores format' });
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
      result = await qualityProfileQueries.updateScoring({
        databaseId: currentDatabaseId,
        cache,
        layer,
        profileName: profile.name,
        input: {
          minimumScore,
          upgradeUntilScore,
          upgradeScoreIncrement,
          customFormatScores,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update scoring';
      if (message.toLowerCase().includes('upgrade score increment')) {
        return fail(400, { error: message });
      }
      return internalActionFailure(err, {
        message: 'Failed to update scoring',
        source: 'quality-profiles/[databaseId]/[id]/scoring',
      });
    }

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to update scoring',
        source: 'quality-profiles/[databaseId]/[id]/scoring',
      });
    }

    return { success: true };
  },
};
