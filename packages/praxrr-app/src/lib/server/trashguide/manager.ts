import { config } from '#config';
import { logger } from '#logger/logger.ts';
import { type TrashGuideSource, trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import type { TrashGuideEntityCacheInput } from '#db/queries/trashGuideEntityCache.ts';
import { isValidScheduleIntervalMinutes, SYNC_STRATEGY_RANGE_ERROR } from '#jobs/scheduleUtils.ts';
import { fetchTrashGuideSource } from './fetcher.ts';
import { parseTrashGuideEntities } from './parser.ts';
import type { TrashGuideParsedEntity, TrashGuideSupportedArrType } from './types.ts';
import { isTrashGuideSupportedArrType } from './types.ts';
import { TrashGuideManagerSync } from './managerSync.ts';
import {
  assertParseUsable,
  TrashGuideSourceConflictError,
  TrashGuideSourceNotFoundError,
  TrashGuideSourceValidationError,
  type TrashGuideLinkOptions,
  type TrashGuideSourceCreateInput,
  type TrashGuideSourceResponse,
  type TrashGuideSourceUpdateInput,
} from './managerTypes.ts';

export {
  TrashGuideSourceConflictError,
  TrashGuideSourceNotFoundError,
  TrashGuideSourceValidationError,
  type TrashGuideLinkOptions,
  type TrashGuideSourceCreateInput,
  type TrashGuideSourceEntityCounts,
  type TrashGuideSourceResponse,
  type TrashGuideSourceUpdateInput,
  type TrashGuideSourceValidationErrorCode,
  type TrashGuideSyncFailure,
  type TrashGuideSyncResult,
  type TrashGuideSyncSuccess,
  type UsableParseResult,
} from './managerTypes.ts';

const TRASHGUIDE_CLONES_DIR = `${config.paths.data}/trashguide`;
const DEFAULT_BRANCH = 'master';

class TrashGuideManager extends TrashGuideManagerSync {
  async initialize(): Promise<void> {
    await Deno.mkdir(TRASHGUIDE_CLONES_DIR, { recursive: true });

    const sources = trashGuideSourcesQueries.getAll();
    let missingLocalClones = 0;

    for (const source of sources) {
      let localCloneAvailable = true;
      try {
        await Deno.stat(source.local_path);
      } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
          localCloneAvailable = false;
          missingLocalClones += 1;
          await logger.warn('TRaSH source clone directory missing', {
            source: 'TrashGuideManager',
            meta: { sourceId: source.id, localPath: source.local_path },
          });
        } else {
          throw error;
        }
      }

      this.ensureSyncConfigRows(source);
      if (localCloneAvailable) {
        await this.backfillMissingCustomFormatGroups(source);
      }
    }

    await logger.info('TRaSH guide manager initialized', {
      source: 'TrashGuideManager',
      meta: {
        sources: sources.length,
        missingLocalClones,
      },
    });
  }

  listSources(): TrashGuideSourceResponse[] {
    return trashGuideSourcesQueries.getAll().map((source) => this.toSourceResponse(source));
  }

  getSource(id: number): TrashGuideSourceResponse {
    return this.toSourceResponse(this.getSourceOrThrow(id));
  }

  async createSource(input: TrashGuideSourceCreateInput): Promise<TrashGuideSourceResponse> {
    const arrType = this.parseArrType(input.arrType);
    this.assertSyncStrategy(input.syncStrategy);
    this.assertCreateConflicts({
      name: input.name,
      repositoryUrl: input.repositoryUrl,
      branch: input.branch ?? DEFAULT_BRANCH,
      arrType,
    });

    let source: TrashGuideSource;
    try {
      source = await this.link({
        name: input.name,
        repositoryUrl: input.repositoryUrl,
        branch: input.branch,
        arrType,
        scoreProfile: input.scoreProfile,
        syncStrategy: input.syncStrategy,
        autoPull: input.autoPull,
        enabled: input.enabled,
      });
    } catch (error) {
      if (this.isNameConflictError(error)) {
        throw new TrashGuideSourceConflictError('name', `TRaSH source name already exists: ${input.name}`);
      }

      throw error;
    }

    return this.toSourceResponse(this.getSourceOrThrow(source.id));
  }

  async updateSource(id: number, input: TrashGuideSourceUpdateInput): Promise<TrashGuideSourceResponse> {
    const current = this.getSourceOrThrow(id);
    this.assertSyncStrategy(input.syncStrategy);

    if (input.arrType !== undefined) {
      const nextArrType = this.parseArrType(input.arrType);
      if (nextArrType !== current.arr_type) {
        throw new TrashGuideSourceValidationError(
          'arr_type_mismatch',
          'TRaSH source arrType cannot be changed once created'
        );
      }
    }

    const nextName = input.name ?? current.name;
    const nextRepositoryUrl = input.repositoryUrl ?? current.repository_url;
    const nextBranch = input.branch ?? current.branch;
    const nextArrType = current.arr_type;

    this.assertUpdateConflicts(id, {
      name: nextName,
      repositoryUrl: nextRepositoryUrl,
      branch: nextBranch,
      arrType: nextArrType,
    });

    const shouldReinitializeClone = input.repositoryUrl !== undefined && input.repositoryUrl !== current.repository_url;
    const updateInput = {
      name: input.name,
      repositoryUrl: input.repositoryUrl,
      branch: input.branch,
      scoreProfile: input.scoreProfile,
      enabled: input.enabled,
      syncStrategy: input.syncStrategy,
      autoPull: input.autoPull,
    };

    let updated = false;
    let tempClonePath: string | null = null;

    try {
      if (shouldReinitializeClone) {
        const clonePath = `${TRASHGUIDE_CLONES_DIR}/${crypto.randomUUID()}`;
        tempClonePath = clonePath;

        const fetchResult = await fetchTrashGuideSource({
          repository_url: nextRepositoryUrl,
          local_path: clonePath,
          branch: nextBranch,
          arr_type: current.arr_type,
        });
        const parsed = await parseTrashGuideEntities({
          arr_type: fetchResult.arr_type,
          discovery: fetchResult.discovery,
        });
        assertParseUsable(parsed);

        const nextSource = {
          ...current,
          repository_url: nextRepositoryUrl,
          branch: fetchResult.branch,
          local_path: clonePath,
        };

        // Different repository: prior cache rows belong to another repo, so never retain them.
        await this.persistSourceSyncData(nextSource, parsed, { retainPrior: false });

        updated = trashGuideSourcesQueries.update(id, {
          ...updateInput,
          branch: fetchResult.branch,
          localPath: clonePath,
        });
      } else {
        updated = trashGuideSourcesQueries.update(id, updateInput);
      }

      if (!updated) {
        throw new TrashGuideSourceNotFoundError(id);
      }
    } catch (error) {
      if (this.isNameConflictError(error)) {
        throw new TrashGuideSourceConflictError('name', `TRaSH source name already exists: ${nextName}`);
      }

      if (tempClonePath !== null) {
        try {
          await Deno.remove(tempClonePath, { recursive: true });
        } catch (cleanupError) {
          if (!(cleanupError instanceof Deno.errors.NotFound)) {
            await logger.warn('Failed to cleanup temporary TRaSH clone path after update failure', {
              source: 'TrashGuideManager',
              meta: {
                sourceId: id,
                clonePath: tempClonePath,
                error: String(cleanupError),
              },
            });
          }
        }
      }

      throw error;
    }

    if (shouldReinitializeClone && current.local_path) {
      try {
        await Deno.remove(current.local_path, { recursive: true });
      } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) {
          await logger.warn('Failed to replace TRaSH source clone during update', {
            source: 'TrashGuideManager',
            meta: {
              sourceId: id,
              oldPath: current.local_path,
              error: String(error),
            },
          });
        }
      }
    }

    return this.toSourceResponse(this.getSourceOrThrow(id));
  }

  async deleteSource(id: number): Promise<void> {
    await this.unlink(id);
  }

  async link(options: TrashGuideLinkOptions): Promise<TrashGuideSource> {
    const clonePath = `${TRASHGUIDE_CLONES_DIR}/${crypto.randomUUID()}`;
    let sourceId: number | null = null;

    try {
      const fetchResult = await fetchTrashGuideSource({
        repository_url: options.repositoryUrl,
        local_path: clonePath,
        branch: options.branch,
        arr_type: options.arrType,
      });
      const parsed = await parseTrashGuideEntities({
        arr_type: fetchResult.arr_type,
        discovery: fetchResult.discovery,
      });
      assertParseUsable(parsed);

      sourceId = trashGuideSourcesQueries.create({
        name: options.name,
        repositoryUrl: options.repositoryUrl,
        branch: fetchResult.branch,
        localPath: clonePath,
        arrType: fetchResult.arr_type,
        scoreProfile: options.scoreProfile,
        syncStrategy: options.syncStrategy,
        autoPull: options.autoPull,
        enabled: options.enabled,
      });

      const source = this.getSourceOrThrow(sourceId);
      await this.persistSourceSyncData(source, parsed, { retainPrior: false });
      this.ensureSyncConfigRows(source);

      await this.triggerPullSync(source.id);

      return source;
    } catch (error) {
      if (sourceId !== null) {
        try {
          trashGuideSourcesQueries.delete(sourceId);
        } catch (cleanupError) {
          await logger.warn('Failed to rollback TRaSH source row after link failure', {
            source: 'TrashGuideManager',
            meta: {
              sourceId,
              error: String(cleanupError),
            },
          });
        }
      }

      try {
        await Deno.remove(clonePath, { recursive: true });
      } catch (cleanupError) {
        if (!(cleanupError instanceof Deno.errors.NotFound)) {
          await logger.warn('Failed to cleanup TRaSH clone path after link failure', {
            source: 'TrashGuideManager',
            meta: { clonePath, error: String(cleanupError) },
          });
        }
      }

      throw error;
    }
  }

  async unlink(id: number): Promise<void> {
    const source = this.getSourceOrThrow(id);
    trashGuideSourcesQueries.delete(id);

    try {
      await Deno.remove(source.local_path, { recursive: true });
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) {
        await logger.warn('Failed to remove TRaSH source clone during unlink', {
          source: 'TrashGuideManager',
          meta: {
            sourceId: id,
            localPath: source.local_path,
            error: String(error),
          },
        });
      }
    }
  }

  private parseArrType(arrType: string): TrashGuideSupportedArrType {
    if (!isTrashGuideSupportedArrType(arrType)) {
      throw new TrashGuideSourceValidationError('arr_type_invalid', `Invalid TRaSH source arrType: ${arrType}`);
    }

    return arrType;
  }

  private assertSyncStrategy(syncStrategy: number | undefined): void {
    if (syncStrategy !== undefined && !isValidScheduleIntervalMinutes(syncStrategy)) {
      throw new TrashGuideSourceValidationError('sync_strategy_invalid', SYNC_STRATEGY_RANGE_ERROR);
    }
  }

  private assertCreateConflicts(input: {
    name: string;
    repositoryUrl: string;
    branch: string;
    arrType: TrashGuideSupportedArrType;
  }): void {
    if (trashGuideSourcesQueries.nameExists(input.name)) {
      throw new TrashGuideSourceConflictError('name', `TRaSH source name already exists: ${input.name}`);
    }

    if (this.repositoryConflictExists(input.repositoryUrl, input.branch, input.arrType)) {
      throw new TrashGuideSourceConflictError(
        'repository',
        'TRaSH source repository already exists for this branch and arrType'
      );
    }
  }

  private assertUpdateConflicts(
    sourceId: number,
    input: {
      name: string;
      repositoryUrl: string;
      branch: string;
      arrType: TrashGuideSupportedArrType;
    }
  ): void {
    if (trashGuideSourcesQueries.nameExists(input.name, sourceId)) {
      throw new TrashGuideSourceConflictError('name', `TRaSH source name already exists: ${input.name}`);
    }

    if (this.repositoryConflictExists(input.repositoryUrl, input.branch, input.arrType, sourceId)) {
      throw new TrashGuideSourceConflictError(
        'repository',
        'TRaSH source repository already exists for this branch and arrType'
      );
    }
  }

  private repositoryConflictExists(
    repositoryUrl: string,
    branch: string,
    arrType: TrashGuideSupportedArrType,
    excludeSourceId?: number
  ): boolean {
    return trashGuideSourcesQueries.getAll().some((source) => {
      if (excludeSourceId !== undefined && source.id === excludeSourceId) {
        return false;
      }

      return source.repository_url === repositoryUrl && source.branch === branch && source.arr_type === arrType;
    });
  }

  private isNameConflictError(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }

    const message = error.message.toLowerCase();
    return message.includes('unique') && message.includes('trash_guide_sources.name');
  }

  private toSourceResponse(source: TrashGuideSource): TrashGuideSourceResponse {
    return {
      id: source.id,
      name: source.name,
      repositoryUrl: source.repository_url,
      branch: source.branch,
      arrType: source.arr_type,
      scoreProfile: source.score_profile,
      autoPull: source.auto_pull,
      enabled: source.enabled,
      syncStrategy: source.sync_strategy,
      lastSyncedAt: source.last_synced_at,
      lastCommitHash: source.last_commit_hash,
      entityCounts: this.getEntityCounts(source.id),
    };
  }

  protected async toCacheRows(
    sourceId: number,
    entities: readonly TrashGuideParsedEntity[]
  ): Promise<TrashGuideEntityCacheInput[]> {
    const cacheRows: TrashGuideEntityCacheInput[] = [];

    for (const entity of entities) {
      const jsonData = JSON.stringify(entity);
      const contentHash = await computeContentHash(jsonData);
      cacheRows.push({
        sourceId,
        trashId: entity.trash_id,
        entityType: entity.entity_type,
        name: entity.name,
        jsonData,
        filePath: entity.file_path,
        contentHash,
      });
    }

    return cacheRows;
  }
}

async function computeContentHash(payload: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const trashGuideManager = new TrashGuideManager();
