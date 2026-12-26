import { json, error, type RequestHandler } from '@sveltejs/kit';
import { qualityGoalBindingQueries } from '#db/queries/qualityGoalBindings.ts';
import { qualityGoalApplyJournalQueries } from '#db/queries/qualityGoalApplyJournal.ts';
import { toWireBinding } from '#lib/server/goals/responses.ts';
import { mapJournalRowToApplyStatus } from '#lib/server/goals/applyStatus.ts';
import type { components } from '#api/v1.d.ts';
import { parsePositiveInteger } from '#http/params.ts';

type GoalBindingResponse = components['schemas']['GoalBindingResponse'];

/**
 * GET /api/v1/goals/binding?databaseId=&profileName=&arrType= — the persisted goal binding for a
 * profile, or `{ binding: null }` when the profile is not goal-governed.
 */
export const GET: RequestHandler = ({ url }) => {
  const profileName = url.searchParams.get('profileName');
  const arrType = url.searchParams.get('arrType');

  const databaseIdResult = parsePositiveInteger(url.searchParams.get('databaseId'), 'databaseId');
  if ('error' in databaseIdResult) {
    throw error(400, 'databaseId query parameter must be a positive integer');
  }
  const databaseId = databaseIdResult.value;
  if (profileName === null || profileName.trim() === '') {
    throw error(400, 'profileName query parameter is required');
  }
  if (arrType !== 'radarr' && arrType !== 'sonarr' && arrType !== 'lidarr') {
    throw error(400, 'arrType query parameter must be one of: radarr, sonarr, lidarr');
  }

  const row = qualityGoalBindingQueries.get(databaseId, profileName, arrType);
  const journal = qualityGoalApplyJournalQueries.getLatest(databaseId, profileName, arrType);

  return json({
    binding: row ? toWireBinding(row) : null,
    applyStatus: journal ? mapJournalRowToApplyStatus(journal) : null,
  } satisfies GoalBindingResponse);
};
