import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import type { DatabaseInstance } from '#db/queries/databaseInstances.ts';
import { logger } from '#logger/logger.ts';
import { pcdManager } from '#pcd/index.ts';

type DatabaseSummary = components['schemas']['PcdDatabaseSummary'];
type DatabaseListResponse = components['schemas']['PcdDatabaseListResponse'];
type ErrorResponse = components['schemas']['PcdErrorResponse'];

/** Public view of a database row: no credentials, clone path, or Git identity. */
function toSummary(database: DatabaseInstance): DatabaseSummary {
  return {
    id: database.id,
    uuid: database.uuid,
    name: database.name,
    repositoryUrl: database.repository_url,
    enabled: !!database.enabled,
    isPrivate: !!database.is_private,
    localOpsEnabled: !!database.local_ops_enabled,
    hasPersonalAccessToken: !!database.has_personal_access_token,
    lastSyncedAt: database.last_synced_at,
  };
}

/**
 * GET /api/v1/pcd
 *
 * List every linked PCD database, ordered by name.
 */
export const GET: RequestHandler = async () => {
  try {
    const body: DatabaseListResponse = { databases: pcdManager.getAll().map(toSummary) };
    return json(body);
  } catch (error) {
    await logger.error('Failed to list databases', {
      source: 'PcdDatabasesApi',
      meta: { error: error instanceof Error ? error.message : String(error) },
    });
    const body: ErrorResponse = { error: 'Failed to list databases' };
    return json(body, { status: 500 });
  }
};
