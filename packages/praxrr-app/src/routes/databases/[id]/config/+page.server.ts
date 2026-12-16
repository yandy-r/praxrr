import { error, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import {
  readManifest,
  writeManifest,
  validateManifest,
  readReadme,
  writeReadme,
  type Manifest,
  syncDependencies,
  compile,
  ManifestValidationError,
} from '#pcd/index.ts';
import { repositoryErrorMessage } from '#pcd/core/repositoryErrors.ts';
import { internalActionFailure } from '#http/actionFailure.ts';
import { logger } from '#logger/logger.ts';
import { parseMarkdown } from '#utils/markdown/markdown.ts';
import { withDatabaseOverrideLock } from '#pcd/core/databaseLock.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';

export const load: PageServerLoad = async ({ parent }) => {
  const { database } = await parent();

  if (!database.has_personal_access_token && !database.personal_access_token) {
    error(403, 'Config page requires a personal access token');
  }

  let manifest: Manifest | null = null;
  let readmeRaw: string | null = null;
  let readmeHtml: string | null = null;

  try {
    manifest = await readManifest(database.local_path);
  } catch {
    // Manifest might not exist yet
  }

  readmeRaw = await readReadme(database.local_path);
  if (readmeRaw) {
    readmeHtml = parseMarkdown(readmeRaw);
  }

  return {
    manifest,
    readmeRaw,
    readmeHtml,
  };
};

export const actions: Actions = {
  save: async ({ request, params }) => {
    const id = parseInt(params.id, 10);
    const database = databaseInstancesQueries.getById(id);

    if (!database) {
      return fail(404, { error: 'Database not found' });
    }

    if (!database.has_personal_access_token && !database.personal_access_token) {
      return fail(403, { error: 'Personal access token required' });
    }

    const formData = await request.formData();
    const manifestJson = formData.get('manifest') as string;
    const readme = formData.get('readme') as string;

    try {
      const manifest = JSON.parse(manifestJson);
      validateManifest(manifest);
      // Write the manifest, README and dependencies under the per-database writer lock, so a
      // compile, import or unlink on this database cannot run against a half-updated folder.
      const failure = await withDatabaseOverrideLock(id, async () => {
        // Re-read inside the lock: the writer this queued behind may have unlinked or disabled it.
        const current = databaseInstancesQueries.getById(id);
        if (!current) return fail(404, { error: 'Database not found' });

        await writeManifest(current.local_path, manifest);
        await writeReadme(current.local_path, readme);

        try {
          const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(id);
          await syncDependencies(current.local_path, personalAccessToken);
        } catch (error) {
          const knownError = repositoryErrorMessage(error);
          if (knownError) {
            await logger.warn('Dependency sync rejected', { source: 'databases/[id]/config', meta: { id, error } });
            return fail(400, { error: `Failed to sync dependencies: ${knownError}` });
          }
          return internalActionFailure(error, {
            message: 'Failed to sync dependencies. Check the server logs for details.',
            source: 'databases/[id]/config',
            meta: { id },
          });
        }

        if (current.enabled) {
          try {
            await compile(current.local_path, id);
          } catch (error) {
            return internalActionFailure(error, {
              message: 'Failed to rebuild cache. Check the server logs for details.',
              source: 'databases/[id]/config',
              meta: { id },
            });
          }
        }
        return null;
      });
      if (failure) return failure;

      return { success: true };
    } catch (err) {
      if (err instanceof SyntaxError) {
        return fail(400, { error: 'Manifest is not valid JSON' });
      }
      if (err instanceof ManifestValidationError) {
        return fail(400, { error: err.message });
      }
      return internalActionFailure(err, {
        message: 'Failed to save config',
        source: 'databases/[id]/config',
        meta: { id },
      });
    }
  },
};
