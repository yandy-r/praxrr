import { pcdManager, type PCDCache } from '#pcd/index.ts';

export function validateDatabaseExists(databaseId: number): { exists: true } | { error: string; status: number } {
  const database = pcdManager.getById(databaseId);
  if (!database) {
    return { error: 'Database not found', status: 404 };
  }

  return { exists: true };
}

export function getDatabase(databaseId: number): { value: PCDCache } | { error: string; status: number } {
  const database = validateDatabaseExists(databaseId);
  if ('error' in database) {
    return database;
  }

  const cache = pcdManager.getCache(databaseId);
  if (!cache) {
    return { error: 'Database cache not available', status: 500 };
  }

  return { value: cache };
}
