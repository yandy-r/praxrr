/**
 * PCD Manager sync - pull updates and update checks
 */

import {
  checkForUpdates,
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
import { withDatabaseOverrideLock } from './databaseLock.ts';

const DISABLED_SYNC_ERROR = 'Database is disabled; re-enable it before syncing';

/** Outcome of the lock-held import + compile step that follows a pull. */
type ApplyPulledResult = { applied: true } | { applied: false; error: string };

export abstract class PCDManagerSync extends PCDManagerLifecycle {
  /**
   * Sync a PCD repository (pull updates)
   */
  async sync(id: number): Promise<SyncResult> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance) {
      throw new Error(`Database instance ${id} not found`);
    }
    // A disabled database is never imported or compiled here; re-enable owns its rebuild.
    if (!instance.enabled) {
      return { success: false, commitsBehind: 0, error: DISABLED_SYNC_ERROR };
    }

    try {
      if (isLocalRepositorySource(instance.repository_url)) {
        // Pre-pull snapshot for local-path sources (best-effort, non-blocking)
        await snapshotService.createAutoSnapshot({
          databaseId: id,
          trigger: 'pull',
          targetInstanceIds: null,
        });

        // Refresh the clone and dependencies under the writer lock, so a compile, import or unlink
        // on this database never sees a half-updated folder.
        const applied = await this.withLiveDatabaseLock(id, async () => {
          await refreshLocalRepositoryClone(instance.repository_url, instance.local_path);

          const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);
          await syncDependencies(instance.local_path, personalAccessToken);

          return await this.applyPulledChanges(id, 'Failed to import base ops after local-path sync');
        });
        if (!applied.applied) {
          return { success: false, commitsBehind: 0, error: applied.error };
        }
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

      // Pull, sync dependencies, import and recompile under the writer lock, so a compile, import or
      // unlink on this database never sees a half-updated folder.
      const applied = await this.withLiveDatabaseLock(id, async () => {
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

        // Import, seed, mark synced and recompile; leaves the post-pull marker in place on failure.
        return await this.applyPulledChanges(id, 'Failed to import base ops after sync');
      });
      if (!applied.applied) {
        return { success: false, commitsBehind: updateInfo.commitsBehind, error: applied.error };
      }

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
   * Run `fn` under the per-database writer lock, but only if the database still exists and is
   * enabled once the lock is held: an unlink or disable this sync queued behind skips the work
   * instead of writing into a removed or disabled database's folder.
   */
  private withLiveDatabaseLock(id: number, fn: () => Promise<ApplyPulledResult>): Promise<ApplyPulledResult> {
    return withDatabaseOverrideLock(id, async (): Promise<ApplyPulledResult> => {
      if (!databaseInstancesQueries.getById(id)?.enabled) {
        return { applied: false, error: DISABLED_SYNC_ERROR };
      }
      return await fn();
    });
  }

  /**
   * Import base ops, seed built-ins, mark synced and recompile, under the per-database writer lock
   * so a pull cannot overlap a bundle import, override, revert, re-enable or user write on the same
   * database. Re-reads the instance inside the lock: one that was disabled (or removed) while this
   * sync queued is skipped without importing or compiling.
   */
  private applyPulledChanges(id: number, importFailureLog: string): Promise<ApplyPulledResult> {
    return withDatabaseOverrideLock(id, async (): Promise<ApplyPulledResult> => {
      const current = databaseInstancesQueries.getById(id);
      if (!current?.enabled) {
        return { applied: false, error: DISABLED_SYNC_ERROR };
      }

      try {
        await importBaseOps(id, current.local_path);
      } catch (error) {
        await logger.error(importFailureLog, {
          source: 'PCDManager',
          meta: { error: String(error), databaseId: id },
        });
        const message = error instanceof Error ? error.message : String(error);
        return { applied: false, error: `Base op import failed: ${message}` };
      }

      await this.seedBuiltInBaseOpsWithOrchestration(id, 'sync');
      databaseInstancesQueries.updateSyncedAt(id);
      // Recompile cache (only if still enabled: a failed import rollback can disable it).
      await this.compileIfEnabled(current, current.local_path, 'sync');
      return { applied: true };
    });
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
}
