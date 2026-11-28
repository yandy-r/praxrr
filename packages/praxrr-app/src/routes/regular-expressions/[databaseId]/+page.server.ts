import { error } from '@sveltejs/kit';
import type { ServerLoad } from '@sveltejs/kit';
import { buildLocallyModifiedLookup, canWriteToBase, pcdManager } from '$pcd/index.ts';
import * as regularExpressionQueries from '$pcd/entities/regularExpressions/index.ts';

export const load: ServerLoad = async ({ params }) => {
  const { databaseId } = params;

  if (!databaseId) {
    throw error(400, 'Missing database ID');
  }

  const databases = pcdManager.getAll();

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const currentDatabase = databases.find((db) => db.id === currentDatabaseId);

  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  // Load regular expressions for the current database, flagging rows with local overrides
  const isLocallyModified = buildLocallyModifiedLookup(currentDatabaseId);
  const regularExpressions = (await regularExpressionQueries.list(cache)).map((row) => ({
    ...row,
    locallyModified: isLocallyModified('regularExpression', undefined, row.name),
  }));

  return {
    databases,
    currentDatabase,
    regularExpressions,
    canWriteToBase: canWriteToBase(currentDatabaseId),
  };
};
