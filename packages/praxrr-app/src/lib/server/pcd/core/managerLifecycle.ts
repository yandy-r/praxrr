/**
 * PCD Manager lifecycle - link and unlink PCD repositories
 */

import { clone } from '#utils/git/index.ts';
import { DatabaseInstanceValidationError, databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import type { DatabaseInstance } from '#db/queries/databaseInstances.ts';
import { isValidScheduleIntervalMinutes, SYNC_STRATEGY_RANGE_ERROR } from '#jobs/scheduleUtils.ts';
import { loadManifest } from '../manifest/manifest.ts';
import { getPCDPath } from '../utils/operations.ts';
import { processDependencies } from '../git/dependencies.ts';
import { invalidate } from '../database/compiler.ts';
import { logger } from '#logger/logger.ts';
import type { LinkOptions } from './types.ts';
import { importBaseOps } from '../ops/importBaseOps.ts';
import { cleanupJobsForDatabase } from '#lib/server/jobs/cleanup.ts';
import { encryptDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { PCDManagerBase } from './managerBase.ts';
import { withDatabaseOverrideLock } from './databaseLock.ts';

export abstract class PCDManagerLifecycle extends PCDManagerBase {
  /**
   * Link a new PCD repository
   */
  async link(options: LinkOptions): Promise<DatabaseInstance> {
    // Reject before cloning; databaseInstancesQueries.create enforces the same bound.
    if (options.syncStrategy !== undefined && !isValidScheduleIntervalMinutes(options.syncStrategy)) {
      throw new DatabaseInstanceValidationError(SYNC_STRATEGY_RANGE_ERROR);
    }

    await logger.debug('Starting database link operation', {
      source: 'PCDManager',
      meta: {
        name: options.name,
        repositoryUrl: options.repositoryUrl,
        branch: options.branch,
      },
    });

    const uuid = crypto.randomUUID();
    const localPath = getPCDPath(uuid);
    let createdDatabaseId: number | null = null;

    try {
      // Clone the repository and detect if it's private
      const isPrivate = await clone(options.repositoryUrl, localPath, options.branch, options.personalAccessToken);

      // Validate manifest (loadManifest throws if invalid)
      await loadManifest(localPath);

      // Process dependencies (clone and validate)
      await processDependencies(localPath, options.personalAccessToken);

      let encryptedPersonalAccessToken: Awaited<ReturnType<typeof encryptDatabasePersonalAccessToken>> | undefined;
      if (options.personalAccessToken) {
        encryptedPersonalAccessToken = await encryptDatabasePersonalAccessToken(options.personalAccessToken);
      }

      const id = databaseInstancesQueries.create(
        {
          uuid,
          name: options.name,
          repositoryUrl: options.repositoryUrl,
          localPath,
          syncStrategy: options.syncStrategy,
          autoPull: options.autoPull,
          personalAccessToken: options.personalAccessToken,
          isPrivate,
          localOpsEnabled: options.localOpsEnabled,
          gitUserName: options.gitUserName,
          gitUserEmail: options.gitUserEmail,
          conflictStrategy: options.conflictStrategy as 'override' | 'align' | 'ask' | undefined,
        },
        encryptedPersonalAccessToken
          ? {
              ciphertext: encryptedPersonalAccessToken.credential.ciphertext,
              nonce: encryptedPersonalAccessToken.credential.nonce,
              keyVersion: encryptedPersonalAccessToken.credential.keyVersion,
            }
          : undefined
      );
      createdDatabaseId = id;

      const instance = databaseInstancesQueries.getById(id);
      if (!instance) {
        throw new Error('Failed to retrieve created database instance');
      }

      await importBaseOps(id, localPath);
      await this.seedBuiltInBaseOpsWithOrchestration(id, 'link');

      // Compile cache (only if enabled)
      await this.compileIfEnabled(instance, localPath, 'link');

      return instance;
    } catch (error) {
      if (createdDatabaseId !== null) {
        try {
          databaseInstancesQueries.delete(createdDatabaseId);
        } catch (cleanupError) {
          await logger.warn('Failed to rollback database instance after link failure', {
            source: 'PCDManager',
            meta: {
              databaseId: createdDatabaseId,
              error: String(cleanupError),
            },
          });
        }
      }
      // Cleanup on failure - remove cloned directory
      try {
        await Deno.remove(localPath, { recursive: true });
      } catch (cleanupError) {
        console.error(`Failed to remove cloned PCD directory ${localPath} after link failure:`, cleanupError);
      }
      throw error;
    }
  }

  /**
   * Unlink a PCD repository.
   *
   * Runs under the per-database writer lock, so it waits for an in-flight import, export, pull or
   * compile to finish instead of deleting the database out from under it. Work that queued behind
   * the unlink re-reads the instance once it gets the lock and finds it gone (compile refuses to
   * register a cache for a deleted database).
   */
  unlink(id: number): Promise<void> {
    return withDatabaseOverrideLock(id, async () => {
      const instance = databaseInstancesQueries.getById(id);
      if (!instance) {
        throw new Error(`Database instance ${id} not found`);
      }

      // Invalidate cache first
      invalidate(id);

      cleanupJobsForDatabase(id);

      databaseInstancesQueries.delete(id);

      // Then cleanup filesystem
      try {
        await Deno.remove(instance.local_path, { recursive: true });
      } catch (error) {
        // Log but don't throw - database entry is already deleted
        console.error(`Failed to remove PCD directory ${instance.local_path}:`, error);
      }
    });
  }
}
