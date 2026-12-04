import { logger } from '$logger/logger.ts';
import { type TrashGuideSource, trashGuideSourcesQueries } from '$db/queries/trashGuideSources.ts';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { trashGuideSyncQueries } from '$db/queries/trashGuideSync.ts';
import { triggerSyncs } from '$sync/processor.ts';
import {
  checkForUpdates as checkGitForUpdates,
  isLocalRepositorySource,
  resetToCommit,
  type UpdateInfo,
} from '$utils/git/index.ts';
import { fetchTrashGuideSource } from './fetcher.ts';
import { parseTrashGuideEntities } from './parser.ts';
import { TrashGuideManagerCache } from './managerCache.ts';
import { isUsableParse, TrashGuideSourceNotFoundError, type TrashGuideSyncResult } from './managerTypes.ts';

export abstract class TrashGuideManagerSync extends TrashGuideManagerCache {
  async sync(id: number): Promise<TrashGuideSyncResult> {
    const source = this.getSourceOrThrow(id);
    const isLocalSource = isLocalRepositorySource(source.repository_url);

    let updates: UpdateInfo = {
      hasUpdates: !isLocalSource,
      commitsBehind: 0,
      commitsAhead: 0,
      latestRemoteCommit: isLocalSource ? 'local' : '',
      currentLocalCommit: isLocalSource ? 'local' : '',
    };

    if (!isLocalSource) {
      try {
        updates = await checkGitForUpdates(source.local_path);
      } catch (error) {
        await logger.warn('Failed TRaSH source pre-sync update check', {
          source: 'TrashGuideManager',
          meta: {
            sourceId: source.id,
            localPath: source.local_path,
            error: error instanceof Error ? error.message : String(error),
          },
        });
        // Continue with fetch/parse sync flow even if pre-check cannot be resolved.
      }
    }

    // Track progress so the catch path knows whether the clone moved ahead of the cache.
    let fetched = false;
    let persisted = false;

    try {
      const fetchResult = await fetchTrashGuideSource({
        repository_url: source.repository_url,
        local_path: source.local_path,
        branch: source.branch,
        arr_type: source.arr_type,
      });
      fetched = true;
      const parsed = await parseTrashGuideEntities({
        arr_type: fetchResult.arr_type,
        discovery: fetchResult.discovery,
      });

      if (!isUsableParse(parsed)) {
        // Never persist or fan out on a total parse failure: cache and mappings still hold the
        // last good entities, and reporting success here would mark everything upstream_deleted.
        // Log metadata only — no raw file contents.
        await logger.error('TRaSH source parse failed; no entities persisted', {
          source: 'TrashGuideManager',
          meta: {
            sourceId: source.id,
            parsedFiles: parsed.parsed_files,
            failedFiles: parsed.failed_files,
          },
        });
        // The fetch already advanced the clone to the new upstream head. Put it back on the last
        // successfully synced commit so the clone matches the cache and the next update check still
        // reports commitsBehind > 0 (otherwise the job would skip and never retry).
        await this.restoreCloneToLastSyncedCommit(source, isLocalSource);
        return {
          success: false,
          commitsBehind: updates.commitsBehind,
          parseStatus: 'failed',
          parsedFiles: parsed.parsed_files,
          failedFiles: parsed.failed_files,
          activeOperations: 0,
          removedEntities: 0,
          renamedEntities: 0,
          error: `TRaSH parse failed for every discovered file (${parsed.failed_files})`,
          failureKind: 'parse',
        };
      }

      const transformed = await this.persistSourceSyncData(source, parsed, { retainPrior: true });
      persisted = true;

      await this.triggerPullSync(source.id);

      return {
        success: true,
        commitsBehind: updates.commitsBehind,
        parseStatus: parsed.status,
        parsedFiles: parsed.parsed_files,
        failedFiles: parsed.failed_files,
        activeOperations: transformed.activeOperations.length,
        removedEntities: transformed.removedEntities.length,
        renamedEntities: transformed.renamedEntities.length,
      };
    } catch (error) {
      await logger.error('TRaSH source sync failed', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          arrType: source.arr_type,
          localPath: source.local_path,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      if (fetched && !persisted) {
        // The clone may have advanced without the cache following; realign it so the next update
        // check still sees the source as behind and retries.
        await this.restoreCloneToLastSyncedCommit(source, isLocalSource);
      }
      return {
        success: false,
        commitsBehind: updates.commitsBehind,
        parseStatus: 'failed',
        parsedFiles: 0,
        failedFiles: 0,
        activeOperations: 0,
        removedEntities: 0,
        renamedEntities: 0,
        error: error instanceof Error ? error.message : String(error),
        failureKind: 'run',
      };
    }
  }

  async checkForUpdates(id: number): Promise<UpdateInfo> {
    const source = this.getSourceOrThrow(id);
    if (isLocalRepositorySource(source.repository_url)) {
      return {
        hasUpdates: false,
        commitsBehind: 0,
        commitsAhead: 0,
        latestRemoteCommit: 'local',
        currentLocalCommit: 'local',
      };
    }

    return await checkGitForUpdates(source.local_path);
  }

  protected getSourceOrThrow(id: number): TrashGuideSource {
    const source = trashGuideSourcesQueries.getById(id);
    if (!source) {
      throw new TrashGuideSourceNotFoundError(id);
    }
    return source;
  }

  protected async triggerPullSync(sourceId: number): Promise<void> {
    const source = this.getSourceOrThrow(sourceId);
    this.ensureSyncConfigRows(source);

    const marked = trashGuideSyncQueries.setStatusPendingBySource(sourceId);
    if (marked <= 0) {
      return;
    }

    await triggerSyncs({ event: 'on_pull' });
  }

  protected ensureSyncConfigRows(source: TrashGuideSource): void {
    const instances = arrInstancesQueries.getByType(source.arr_type);
    for (const instance of instances) {
      const existing = trashGuideSyncQueries.getConfig(instance.id, source.id);
      if (existing) {
        continue;
      }

      trashGuideSyncQueries.saveConfig({
        instanceId: instance.id,
        sourceId: source.id,
        trigger: 'on_pull',
      });
    }
  }

  /**
   * Move a git-backed clone back to the last successfully synced commit when a sync fetched new
   * upstream content but did not persist it. Without this the clone sits at the new head, the
   * pre-sync update check reports nothing behind, and the failed content is never retried.
   * Best effort: a failure here is logged as an error and never masks the sync result.
   */
  private async restoreCloneToLastSyncedCommit(source: TrashGuideSource, isLocalSource: boolean): Promise<void> {
    if (isLocalSource || !source.last_commit_hash) {
      return;
    }
    try {
      await resetToCommit(source.local_path, source.last_commit_hash);
    } catch (error) {
      await logger.error('Failed to reset TRaSH clone to last synced commit after unpersisted sync', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          localPath: source.local_path,
          commit: source.last_commit_hash,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
}
