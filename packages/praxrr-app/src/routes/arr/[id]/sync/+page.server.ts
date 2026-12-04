import { error, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrSyncQueries } from '$db/queries/arrSync.ts';
import { trashGuideEntityCacheQueries } from '$db/queries/trashGuideEntityCache.ts';
import { trashGuideSourcesQueries } from '$db/queries/trashGuideSources.ts';
import {
  trashGuideSyncQueries,
  TrashGuideSyncScopeError,
  TrashGuideSyncValidationError,
  type TrashGuideSyncTrigger,
} from '$db/queries/trashGuideSync.ts';
import { pcdManager } from '$pcd/index.ts';
import { logger } from '$logger/logger.ts';
import * as qualityProfileQueries from '$pcd/entities/qualityProfiles/index.ts';
import * as delayProfileQueries from '$pcd/entities/delayProfiles/index.ts';
import * as metadataProfileQueries from '$pcd/entities/metadataProfiles/index.ts';
import * as namingQueries from '$pcd/entities/mediaManagement/naming/index.ts';
import * as qualityDefinitionsQueries from '$pcd/entities/mediaManagement/quality-definitions/index.ts';
import * as mediaSettingsQueries from '$pcd/entities/mediaManagement/media-settings/index.ts';
import { calculateNextRun } from '$lib/server/sync/utils.ts';
import { isArrAppType } from '$shared/arr/capabilities.ts';
import { isTrashGuideSupportedArrType } from '$lib/server/trashguide/types.ts';
import { TrashGuideSourceNotFoundError } from '$lib/server/trashguide/manager.ts';
import { enqueueManualTrashGuideSourceSync } from '$jobs/helpers/trashGuideSyncQueue.ts';
import {
  previewStore,
  PREVIEW_STATUS_APPLYING,
  PREVIEW_STATUS_APPLIED,
  PREVIEW_STATUS_EXPIRED,
  PREVIEW_STATUS_FAILED,
  PREVIEW_STATUS_GENERATING,
  PREVIEW_STATUS_READY,
} from '$sync/preview/store.ts';
import type { SyncPreviewSummary } from '$sync/preview/types.ts';
import { LIVE_DEPENDENCY_KEYS } from '$shared/events/types.ts';
import { configActions } from './configActions.server.ts';
import { enqueueActions } from './enqueueActions.server.ts';
import { deriveSectionStatus, supportsMetadataProfiles } from './syncSectionStatus.server.ts';
import {
  buildTrashGuideAvailableSelections,
  parseSourceIdFromForm,
  parseTrashGuideSelectionsFromForm,
} from './trashGuideSyncForm.server.ts';

const TRASH_GUIDE_ACTION_FAILED_ERROR = 'TRaSH source sync request failed. Check the server logs for details.';
const VALID_TRASH_GUIDE_SYNC_TRIGGERS: ReadonlySet<string> = new Set<TrashGuideSyncTrigger>([
  'none',
  'manual',
  'on_pull',
  'on_change',
  'schedule',
]);
const EMPTY_PREVIEW_SUMMARY: SyncPreviewSummary = {
  totalCreates: 0,
  totalUpdates: 0,
  totalDeletes: 0,
  totalUnchanged: 0,
};

type SyncPreviewTriggerStatus = 'idle' | 'generating' | 'error' | 'ready';

type SyncPreviewRouteState = {
  previewId: string | null;
  status: SyncPreviewTriggerStatus;
  summary: SyncPreviewSummary | null;
  error: string | null;
  recoveryAction: string | null;
};

function getSyncPreviewRouteState(instanceId: number, previewId: string | null): SyncPreviewRouteState {
  if (!previewId) {
    return {
      previewId: null,
      status: 'idle',
      summary: null,
      error: null,
      recoveryAction: null,
    };
  }

  const snapshot = previewStore.get(previewId);
  if (!snapshot || snapshot.instanceId !== instanceId) {
    return {
      previewId,
      status: 'error',
      summary: null,
      error: 'Preview not found or not associated with this instance',
      recoveryAction: null,
    };
  }

  const mapStatus = (() => {
    switch (snapshot.status) {
      case PREVIEW_STATUS_GENERATING:
      case PREVIEW_STATUS_APPLYING:
        return 'generating';
      case PREVIEW_STATUS_READY:
      case PREVIEW_STATUS_APPLIED:
        return 'ready';
      case PREVIEW_STATUS_FAILED:
      case PREVIEW_STATUS_EXPIRED:
        return 'error';
      default:
        return 'error';
    }
  })();

  return {
    previewId: snapshot.id,
    status: mapStatus,
    summary: snapshot.summary ?? EMPTY_PREVIEW_SUMMARY,
    error: snapshot.failure?.message ?? null,
    recoveryAction: snapshot.failure?.recoveryAction ?? null,
  };
}

function parseTrashGuideTriggerFromForm(
  value: FormDataEntryValue | null
): { value: TrashGuideSyncTrigger } | { error: string } {
  if (value === null || value === '') {
    return { value: 'manual' };
  }

  if (typeof value !== 'string') {
    return { error: 'trigger must be a string' };
  }

  if (!VALID_TRASH_GUIDE_SYNC_TRIGGERS.has(value)) {
    return { error: `Invalid TRaSH sync trigger: ${value}` };
  }

  return { value: value as TrashGuideSyncTrigger };
}

function mapTrashGuideActionError(error: unknown): { status: number; message: string } {
  if (error instanceof TrashGuideSyncScopeError) {
    return {
      status: error.code === 'arr_type_mismatch' ? 422 : 404,
      message: error.message,
    };
  }

  if (error instanceof TrashGuideSyncValidationError) {
    return { status: 400, message: error.message };
  }

  if (error instanceof TrashGuideSourceNotFoundError) {
    return { status: 404, message: error.message };
  }

  return { status: 500, message: TRASH_GUIDE_ACTION_FAILED_ERROR };
}

export const load: ServerLoad = async ({ params, url, depends }) => {
  depends(LIVE_DEPENDENCY_KEYS.sync);
  const id = parseInt(params.id || '', 10);

  if (isNaN(id)) {
    error(404, `Invalid instance ID: ${params.id}`);
  }

  const instance = arrInstancesQueries.getById(id);

  if (!instance) {
    error(404, `Instance not found: ${id}`);
  }

  const databases = pcdManager.getAll();
  const arrType = instance.type;
  const typedArrType = isArrAppType(arrType) ? arrType : null;
  const canLoadMetadataProfiles = supportsMetadataProfiles(arrType);
  const previewId = url.searchParams.get('previewId');
  const syncPreview = getSyncPreviewRouteState(id, previewId);

  const databasesWithProfiles = await Promise.all(
    databases.map(async (db) => {
      const cache = pcdManager.getCache(db.id);
      if (!cache) {
        return {
          id: db.id,
          name: db.name,
          qualityProfiles: [],
          delayProfiles: [],
          namingConfigs: [],
          qualityDefinitionsConfigs: [],
          mediaSettingsConfigs: [],
          metadataProfiles: [],
        };
      }

      const [qualityProfiles, delayProfiles, allNamingConfigs, allQualityDefinitionsConfigs, allMediaSettingsConfigs] =
        await Promise.all([
          qualityProfileQueries.list(cache, typedArrType ?? undefined),
          delayProfileQueries.list(cache),
          namingQueries.list(cache),
          qualityDefinitionsQueries.list(cache),
          mediaSettingsQueries.list(cache),
        ]);

      const metadataProfiles = canLoadMetadataProfiles ? await metadataProfileQueries.list(cache) : [];

      // Filter configs by arr type - only show configs for the instance's arr type
      const namingConfigs = allNamingConfigs.filter((c) => c.arr_type === arrType).map((c) => ({ name: c.name }));
      const qualityDefinitionsConfigs = allQualityDefinitionsConfigs
        .filter((c) => c.arr_type === arrType)
        .map((c) => ({ name: c.name }));
      const mediaSettingsConfigs = allMediaSettingsConfigs
        .filter((c) => c.arr_type === arrType)
        .map((c) => ({ name: c.name }));

      return {
        id: db.id,
        name: db.name,
        qualityProfiles,
        delayProfiles,
        namingConfigs,
        qualityDefinitionsConfigs,
        mediaSettingsConfigs,
        metadataProfiles: metadataProfiles.map((profile) => ({ name: profile.name })),
      };
    })
  );

  const syncData = arrSyncQueries.getFullSyncData(id);
  const trashGuideQualityProfilesBySource = trashGuideSyncQueries
    .getQualityProfileSourceHydrationByInstance(id)
    .map((source) => ({
      ...source,
      availableQualityProfiles: buildTrashGuideAvailableSelections(source.sourceId, source.selectedQualityProfiles),
    }));

  const hydratedMediaManagementSources = trashGuideSyncQueries.getSourceHydrationByInstance(id);
  const mediaManagementSourceHydrationById = new Map<number, (typeof hydratedMediaManagementSources)[number]>();
  for (const source of hydratedMediaManagementSources) {
    mediaManagementSourceHydrationById.set(source.sourceId, source);
  }

  if (isTrashGuideSupportedArrType(arrType)) {
    for (const source of trashGuideSourcesQueries.getByArrType(arrType)) {
      if (mediaManagementSourceHydrationById.has(source.id)) {
        continue;
      }

      mediaManagementSourceHydrationById.set(source.id, {
        sourceId: source.id,
        sourceName: source.name,
        sourceArrType: source.arr_type,
        config: null,
        selections: [],
      });
    }
  }

  const trashGuideMediaManagementBySource = [...mediaManagementSourceHydrationById.values()]
    .map((source) => {
      const namingSel = source.selections.find((s) => s.sectionType === 'naming');
      const qdSel = source.selections.find((s) => s.sectionType === 'qualityDefinitions');
      const selectedNaming = namingSel?.itemName?.trim() || null;
      const selectedQualityDefinitions = qdSel?.itemName?.trim() || null;

      const namingEntities = trashGuideEntityCacheQueries
        .getBySourceAndType(source.sourceId, 'naming')
        .map((entity) => entity.name.trim())
        .filter((name) => name.length > 0);
      if (selectedNaming) {
        namingEntities.push(selectedNaming);
      }

      const qualitySizeEntities = trashGuideEntityCacheQueries
        .getBySourceAndType(source.sourceId, 'quality_size')
        .map((entity) => entity.name.trim())
        .filter((name) => name.length > 0);
      if (selectedQualityDefinitions) {
        qualitySizeEntities.push(selectedQualityDefinitions);
      }

      return {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        sourceArrType: source.sourceArrType,
        namingEntities: [...new Set(namingEntities)].sort((a, b) =>
          a.localeCompare(b, undefined, { sensitivity: 'base' })
        ),
        qualitySizeEntities: [...new Set(qualitySizeEntities)].sort((a, b) =>
          a.localeCompare(b, undefined, { sensitivity: 'base' })
        ),
        selectedNaming,
        selectedQualityDefinitions,
      };
    })
    .filter(
      (source) =>
        source.namingEntities.length > 0 ||
        source.qualitySizeEntities.length > 0 ||
        source.selectedNaming !== null ||
        source.selectedQualityDefinitions !== null
    )
    .sort((a, b) => a.sourceName.localeCompare(b.sourceName, undefined, { sensitivity: 'base' }));

  const configStatus = arrSyncQueries.getSyncConfigStatus(id);

  return {
    instance,
    databases: databasesWithProfiles,
    syncData,
    trashGuideQualityProfilesBySource,
    trashGuideMediaManagementBySource,
    metadataProfilesSupported: canLoadMetadataProfiles,
    syncPreview,
    sectionStatus: deriveSectionStatus(id, {
      qualityProfiles: configStatus.qualityProfiles.syncStatus,
      delayProfiles: configStatus.delayProfiles.syncStatus,
      mediaManagement: configStatus.mediaManagement.syncStatus,
      metadataProfiles: configStatus.metadataProfiles.syncStatus,
    }),
  };
};

export const actions: Actions = {
  ...configActions,

  saveTrashGuideSource: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }

    const formData = await request.formData();
    const sourceIdResult = parseSourceIdFromForm(formData.get('sourceId'));
    if ('error' in sourceIdResult) {
      return fail(400, { error: sourceIdResult.error });
    }

    const mergeMediaManagementSelections = formData.get('mergeMediaManagementSelections') === 'true';

    if (mergeMediaManagementSelections) {
      // Media Management only: merge naming/qualityDefinitions into existing selections; do not change trigger/cron or other section types
      const selectionsResult = parseTrashGuideSelectionsFromForm(formData.get('selections'));
      if ('error' in selectionsResult) {
        return fail(400, { error: selectionsResult.error });
      }
      const sourceId = sourceIdResult.value;
      try {
        trashGuideSyncQueries.assertScope(id, sourceId);
        const existing = trashGuideSyncQueries.getSelections(id, sourceId);
        const otherSections = existing.filter(
          (s) => s.sectionType !== 'naming' && s.sectionType !== 'qualityDefinitions'
        );
        const merged = [
          ...otherSections.map((s) => ({ sectionType: s.sectionType, itemName: s.itemName })),
          ...selectionsResult.value,
        ];
        trashGuideSyncQueries.setSelections(id, sourceId, merged);
        await logger.info(`TRaSH media management selections merged for "${instance.name}"`, {
          source: 'sync',
          meta: { instanceId: id, sourceId, selectionCount: merged.length },
        });
        return { success: true };
      } catch (error) {
        const mapped = mapTrashGuideActionError(error);
        if (mapped.status >= 500) {
          await logger.error('Failed to merge TRaSH media management selections', {
            source: 'sync',
            meta: { instanceId: id, sourceId: sourceIdResult.value, error },
          });
        }
        return fail(mapped.status, { error: mapped.message });
      }
    }

    const triggerResult = parseTrashGuideTriggerFromForm(formData.get('trigger'));
    if ('error' in triggerResult) {
      return fail(400, { error: triggerResult.error });
    }

    const selectionsResult = parseTrashGuideSelectionsFromForm(formData.get('selections'));
    if ('error' in selectionsResult) {
      return fail(400, { error: selectionsResult.error });
    }

    const cronValue = formData.get('cron');
    const cron = typeof cronValue === 'string' && cronValue.length > 0 ? cronValue : null;

    try {
      const trigger = triggerResult.value;
      trashGuideSyncQueries.saveState({
        instanceId: id,
        sourceId: sourceIdResult.value,
        trigger,
        cron,
        nextRunAt: trigger === 'schedule' ? calculateNextRun(cron) : null,
        shouldSync: false,
        selections: selectionsResult.value,
      });

      await logger.info(`TRaSH source sync config saved for "${instance.name}"`, {
        source: 'sync',
        meta: {
          instanceId: id,
          sourceId: sourceIdResult.value,
          trigger,
          selectionCount: selectionsResult.value.length,
        },
      });

      return { success: true };
    } catch (error) {
      const mapped = mapTrashGuideActionError(error);
      if (mapped.status >= 500) {
        await logger.error('Failed to save TRaSH source sync config', {
          source: 'sync',
          meta: { instanceId: id, sourceId: sourceIdResult.value, error },
        });
      }
      return fail(mapped.status, { error: mapped.message });
    }
  },

  syncTrashGuideSource: async ({ params, request }) => {
    const id = parseInt(params.id || '', 10);
    if (isNaN(id)) {
      return fail(400, { error: 'Invalid instance ID' });
    }

    const instance = arrInstancesQueries.getById(id);
    if (!instance) {
      return fail(404, { error: 'Instance not found' });
    }

    const formData = await request.formData();
    const sourceIdResult = parseSourceIdFromForm(formData.get('sourceId'));
    if ('error' in sourceIdResult) {
      return fail(400, { error: sourceIdResult.error });
    }

    const sourceId = sourceIdResult.value;

    try {
      trashGuideSyncQueries.assertScope(id, sourceId);
      const queued = enqueueManualTrashGuideSourceSync(sourceId);
      const statusUrl = `/api/v1/trash-guide/sources/${sourceId}/sync`;
      if (queued.status === 'already_running') {
        return fail(409, {
          error: 'TRaSH sync is already running for this source',
          deduped: true,
          runToken: queued.runToken,
          statusUrl,
          view: queued.view,
        });
      }

      await logger.info(`Queued TRaSH source sync for "${instance.name}"`, {
        source: 'sync',
        meta: {
          instanceId: id,
          sourceId,
          queueId: queued.view.queueId,
          runCorrelationId: queued.runToken,
          jobStatus: queued.view.current?.status ?? null,
          runAt: queued.view.current?.runAt ?? null,
        },
      });

      return {
        success: true,
        message: 'TRaSH source sync queued',
        runToken: queued.runToken,
        statusUrl,
        view: queued.view,
      };
    } catch (error) {
      const mapped = mapTrashGuideActionError(error);
      if (mapped.status >= 500) {
        await logger.error(`TRaSH source sync enqueue failed for "${instance.name}"`, {
          source: 'sync',
          meta: { instanceId: id, sourceId, error },
        });
      }
      return fail(mapped.status, { error: mapped.message });
    }
  },

  ...enqueueActions,
};
