import type { components } from '#api/v1.d.ts';
import { pcdManager } from '#pcd/index.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';

type ProfileByDatabase = components['schemas']['ProfileByDatabase'];

/**
 * Get all quality profile names from all enabled Praxrr databases
 */
export async function getPraxrrProfileNames(): Promise<Set<string>> {
  const profileNames = new Set<string>();
  const databases = pcdManager.getAll().filter((db) => db.enabled);

  for (const db of databases) {
    const dbCache = pcdManager.getCache(db.id);
    if (!dbCache?.isBuilt()) continue;

    try {
      const names = await qualityProfileQueries.names(dbCache);
      for (const name of names) {
        profileNames.add(name);
      }
    } catch {
      // Cache query failed, skip this database
    }
  }

  return profileNames;
}

/**
 * Get profiles grouped by database
 */
export async function getProfilesByDatabase(): Promise<ProfileByDatabase[]> {
  const profilesByDatabase: ProfileByDatabase[] = [];
  const databases = pcdManager.getAll().filter((db) => db.enabled);

  for (const db of databases) {
    const dbCache = pcdManager.getCache(db.id);
    if (!dbCache?.isBuilt()) continue;

    try {
      const names = await qualityProfileQueries.names(dbCache);
      profilesByDatabase.push({
        databaseId: db.id,
        databaseName: db.name,
        profiles: names,
      });
    } catch {
      // Skip if cache query fails
    }
  }

  return profilesByDatabase;
}
