/**
 * PCD Manager sync - pull updates, update checks, and branch switching
 */

import {
  checkForUpdates,
  checkout,
  refreshLocalRepositoryClone,
  isGitFetchError,
  isLocalRepositorySource,
  pull,
  type UpdateInfo,
} from '#utils/git/index.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { syncDependencies } from '../git/dependencies.ts';
import { clearPostPullPending, hasPostPullPending, markPostPullPending } from '../git/postPullMarker.ts';
import { logger } from '#logger/logger.ts';
import type { SyncResult } from './types.ts';
import { isPcdValidationError } from './errors.ts';
import { importBaseOps } from '../ops/importBaseOps.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { snapshotService } from '../snapshots/service.ts';
import { PCDManagerLifecycle } from './managerLifecycle.ts';

export abstract class PCDManagerSync extends PCDManagerLifecycle {
  /**
   * Sync a PCD repository (pull updates)
   */
  async sync(id: number): Promise<SyncResult> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance) {
      throw new Error(`Database instance ${id} not found`);
    }

    try {
      if (isLocalRepositorySource(instance.repository_url)) {
        // Pre-pull snapshot for local-path sources (best-effort, non-blocking)
        await snapshotService.createAutoSnapshot({
          databaseId: id,
          trigger: 'pull',
          targetInstanceIds: null,
        });

        await refreshLocalRepositoryClone(instance.repository_url, instance.local_path);

        const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);
        await syncDependencies(instance.local_path, personalAccessToken);

        let importedBaseOps = true;
        let baseOpsError: string | undefined;
        try {
          await importBaseOps(id, instance.local_path);
        } catch (error) {
          importedBaseOps = false;
          baseOpsError = error instanceof Error ? error.message : String(error);
          await logger.error('Failed to import base ops after local-path sync', {
            source: 'PCDManager',
            meta: { error: String(error), databaseId: id },
          });
        }

        if (!importedBaseOps) {
          return {
            success: false,
            commitsBehind: 0,
            error: `Base op import failed: ${baseOpsError ?? 'unknown error'}`,
          };
        }

        await this.seedBuiltInBaseOpsWithOrchestration(id, 'sync');
        databaseInstancesQueries.updateSyncedAt(id);
        await this.compileIfEnabled(instance, instance.local_path, 'sync');
        await this.triggerPullSync(id);

        await logger.info('Synchronized local-path database source', {
          source: 'PCDManager',
          meta: {
            databaseId: id,
            repositoryUrl: instance.repository_url,
          },
        });

        return {
          success: true,
          commitsBehind: 0,
        };
      }

      const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);

      // Check for updates first
      const updateInfo = await checkForUpdates(instance.local_path, { personalAccessToken });

      // A previous sync pulled but failed before finishing (e.g. a dependency fetch failed); the
      // clone now matches the remote, so finish that work instead of reporting "up to date".
      const postPullPending = await hasPostPullPending(instance.local_path);

      if (!updateInfo.hasUpdates && !postPullPending) {
        // Already up to date
        databaseInstancesQueries.updateSyncedAt(id);
        return {
          success: true,
          commitsBehind: 0,
        };
      }

      if (updateInfo.hasUpdates) {
        // Pre-pull snapshot for remote sources (best-effort, non-blocking)
        await snapshotService.createAutoSnapshot({
          databaseId: id,
          trigger: 'pull',
          targetInstanceIds: null,
        });

        // Cleared only once every post-pull step below has completed.
        await markPostPullPending(instance.local_path);

        // Pull updates
        await pull(instance.local_path, { personalAccessToken });
      }

      // Sync dependencies (schema, etc.) if versions changed
      await syncDependencies(instance.local_path, personalAccessToken);

      let importedBaseOps = true;
      let baseOpsError: string | undefined;
      try {
        await importBaseOps(id, instance.local_path);
      } catch (error) {
        importedBaseOps = false;
        baseOpsError = error instanceof Error ? error.message : String(error);
        await logger.error('Failed to import base ops after sync', {
          source: 'PCDManager',
          meta: { error: String(error), databaseId: id },
        });
      }

      if (!importedBaseOps) {
        return {
          success: false,
          commitsBehind: updateInfo.commitsBehind,
          error: `Base op import failed: ${baseOpsError ?? 'unknown error'}`,
        };
      }

      await this.seedBuiltInBaseOpsWithOrchestration(id, 'sync');

      // Update last_synced_at
      databaseInstancesQueries.updateSyncedAt(id);

      // Recompile cache (only if enabled)
      await this.compileIfEnabled(instance, instance.local_path, 'sync');

      // Trigger arr syncs for configs with on_pull trigger
      await this.triggerPullSync(id);

      await clearPostPullPending(instance.local_path);

      return {
        success: true,
        commitsBehind: updateInfo.commitsBehind,
      };
    } catch (error) {
      return {
        success: false,
        commitsBehind: 0,
        error: error instanceof Error ? error.message : 'Unknown error',
        ...(isGitFetchError(error) ? { fetchFailureKind: error.kind } : {}),
        ...(isPcdValidationError(error) ? { validationFailure: true } : {}),
      };
    }
  }

  /**
   * Whether a previous sync pulled but did not finish its post-pull work (dependency sync, base-op
   * import, compilation). A sync run will complete it even when the remote has no new commits.
   */
  async hasPendingPostPullWork(id: number): Promise<boolean> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance || isLocalRepositorySource(instance.repository_url)) {
      return false;
    }
    return await hasPostPullPending(instance.local_path);
  }

  /**
   * Check for available updates without pulling. Throws GitFetchError when the remote fetch fails.
   */
  async checkForUpdates(id: number): Promise<UpdateInfo> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance) {
      throw new Error(`Database instance ${id} not found`);
    }

    if (isLocalRepositorySource(instance.repository_url)) {
      return {
        hasUpdates: false,
        commitsBehind: 0,
        commitsAhead: 0,
        latestRemoteCommit: 'local',
        currentLocalCommit: 'local',
      };
    }

    const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);
    return await checkForUpdates(instance.local_path, { personalAccessToken });
  }

  /**
   * Switch branch for a PCD
   */
  async switchBranch(id: number, branch: string): Promise<boolean> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance) {
      throw new Error(`Database instance ${id} not found`);
    }

    await checkout(instance.local_path, branch);
    const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);
    await pull(instance.local_path, { personalAccessToken });
    try {
      await importBaseOps(id, instance.local_path);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await logger.error('Failed to import base ops after branch switch', {
        source: 'PCDManager',
        meta: { error: message, databaseId: id },
      });
      throw new Error(`Failed to import base ops after branch switch: ${message}`);
    }

    await this.seedBuiltInBaseOpsWithOrchestration(id, 'switchBranch');
    databaseInstancesQueries.updateSyncedAt(id);

    return true;
  }
}
