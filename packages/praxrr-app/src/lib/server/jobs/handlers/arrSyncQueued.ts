import type { JobQueueRecord, JobRunStatus } from '../queueTypes.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import { detectAndRecordArrVersion } from '#arr/instanceCompatibility.ts';
import type { ArrType } from '#arr/types.ts';
import { calculateNextRun } from '#lib/server/sync/utils.ts';
import { getSection } from '#lib/server/sync/registry.ts';
import { getUnsupportedSyncSectionReason, resolveSyncSectionAvailability } from '#lib/server/sync/mappings.ts';
import { logger } from '#logger/logger.ts';
import { publishSyncSection } from '#lib/server/events/publish.ts';
import { snapshotService } from '#pcd/snapshots/service.ts';
import { capturePreSyncChanges, deriveSyncHistoryStatus, recordSyncHistory } from '#sync/syncHistory/record.ts';
import type {
  SyncEntityChange,
  SyncOperationStatus,
  SyncPreviewSection,
  SyncSectionResult,
} from '#sync/syncHistory/types.ts';
import { classifySyncFailure, GENERIC_SYNC_ERROR_TEXT } from '#sync/syncHistoryFailure.ts';
import type { SyncEntityOutcome } from '#sync/types.ts';
import { resolveSections, toSyncArrType } from './arrSyncSections.ts';
import { collectSnapshotDatabaseIds } from './arrSyncSnapshots.ts';
import type { SyncJobResult } from './arrSyncReviewDependencies.ts';

function isArrCredentialFailure(message: string): boolean {
  return (
    message.includes('Unable to decrypt Arr API key') ||
    message.includes('No Arr credentials found for instance') ||
    message.includes('No Arr credential key configured for version') ||
    message.includes('ARR_CREDENTIAL_MASTER_KEY')
  );
}

function getArrClientFailureMessage(message: string): string {
  if (message.includes('No Arr credentials found for instance') || message.includes('Unable to decrypt Arr API key')) {
    return 'Arr credentials are not readable. Check Arr credential key configuration and recreate the API key.';
  }

  if (
    message.includes('No Arr credential key configured for version') ||
    message.includes('ARR_CREDENTIAL_MASTER_KEY')
  ) {
    return 'Arr master key configuration is invalid or incomplete. Update ARR_CREDENTIAL_MASTER_KEY settings and retry.';
  }

  return message;
}

export const arrSyncHandler = async (job: JobQueueRecord): Promise<SyncJobResult> => {
  const startedAt = new Date().toISOString();
  const previewId = typeof job.payload.previewId === 'string' ? job.payload.previewId : null;
  const instanceId = Number(job.payload.instanceId);
  if (!Number.isFinite(instanceId)) {
    // No instance context — nothing attempted, no audit row.
    return {
      status: 'failure',
      failureCode: 'invalidPayload',
      outcomes: [],
      syncHistoryId: null,
    };
  }

  const instance = arrInstancesQueries.getById(instanceId);
  if (!instance || !instance.enabled) {
    // Disabled/missing instance — nothing attempted (semantically cancelled), no audit row.
    return {
      status: 'cancelled',
      decision: 'Arr instance disabled',
      outcomes: [],
      syncHistoryId: null,
    };
  }

  const syncArrType = toSyncArrType(instance.type);
  if (!syncArrType) {
    // arr_type cannot satisfy the sync_history CHECK (radarr/sonarr/lidarr only), so this
    // misconfiguration is not audited beyond the failure return.
    await logger.error('Arr sync unsupported instance type', {
      source: 'ArrSyncJob',
      meta: {
        jobId: job.id,
        instanceId,
        instanceName: instance.name,
        instanceType: instance.type,
      },
    });
    return {
      status: 'failure',
      failureCode: 'unsupported',
      outcomes: [],
      syncHistoryId: null,
    };
  }

  // Audit-trail recorder (never throws; self-gates on sync_history_settings.enabled). Returns the
  // durable row id so callers can surface it, or null when disabled/failed.
  const recordHistory = (
    status: SyncOperationStatus,
    opts: {
      error?: string | null;
      sectionsAttempted?: readonly SyncPreviewSection[];
      sectionsRun?: number;
      itemsSynced?: number;
      failureCount?: number;
      sectionResults?: SyncSectionResult[];
      changes?: SyncEntityChange[];
      entityOutcomes?: SyncEntityOutcome[];
    } = {}
  ): number | null => {
    const finishedAt = new Date().toISOString();
    return recordSyncHistory({
      arrInstanceId: instanceId,
      instanceName: instance.name,
      arrType: syncArrType,
      jobId: job.id === 0 ? null : job.id,
      trigger: job.source,
      triggerEvent: null,
      sectionsAttempted: [...(opts.sectionsAttempted ?? [])],
      status,
      sectionsRun: opts.sectionsRun ?? 0,
      itemsSynced: opts.itemsSynced ?? 0,
      failureCount: opts.failureCount ?? 0,
      sectionResults: opts.sectionResults ?? [],
      changes: opts.changes ?? [],
      entityOutcomes: opts.entityOutcomes ?? [],
      previewId,
      error: opts.error ?? null,
      startedAt,
      finishedAt,
      durationMs: Date.parse(finishedAt) - Date.parse(startedAt),
      driftLink: null,
    });
  };

  const configStatus = arrSyncQueries.getSyncConfigStatus(instanceId);
  const sectionsToRun = resolveSections(job.jobType, job.payload);

  if (sectionsToRun.length === 0) {
    const syncHistoryId = recordHistory('skipped', {
      error: 'No sync sections specified',
    });
    return {
      status: 'skipped',
      decision: 'No sync sections specified',
      outcomes: [],
      syncHistoryId,
    };
  }

  let client: Awaited<ReturnType<typeof getArrInstanceClient>>;
  try {
    client = await getArrInstanceClient(instance.type as ArrType, instanceId, instance.url);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create Arr client';

    if (isArrCredentialFailure(message)) {
      try {
        arrInstancesQueries.update(instanceId, { enabled: false });
        await logger.warn('Arr sync disabled instance due to credential failure', {
          source: 'ArrSyncJob',
          meta: {
            jobId: job.id,
            instanceId,
            instanceName: instance.name,
            reason: message,
          },
        });
      } catch (disableError) {
        await logger.error('Failed to disable Arr instance after credential failure', {
          source: 'ArrSyncJob',
          meta: {
            jobId: job.id,
            instanceId,
            instanceName: instance.name,
            disableError: disableError instanceof Error ? disableError.message : String(disableError),
          },
        });
      }

      const credentialError = `Arr credentials are not readable. ${getArrClientFailureMessage(
        message
      )} The instance has been disabled.`;
      const syncHistoryId = recordHistory('failed', {
        error: credentialError,
        sectionsAttempted: sectionsToRun,
        failureCount: sectionsToRun.length,
      });
      return {
        status: 'failure',
        failureCode: 'credential',
        recovery: 'Update the Arr credential key configuration and recreate the API key, then re-enable the instance.',
        outcomes: [],
        syncHistoryId,
      };
    }

    // Non-credential client-creation failure: log the raw message (sanitized), persist only a
    // typed transport code. For a scheduled job, still advance every schedule-triggered section
    // (exactly like the normal loop's scheduleNextSectionRun) and hand the dispatcher a
    // rescheduleAt, so one bad client creation reschedules to the next slot instead of ending
    // the recurring arr.sync.* slot (H3). Credential path above is unchanged (it disables the
    // instance on purpose).
    await logger.error('Arr sync could not create client', {
      source: 'ArrSyncJob',
      meta: {
        jobId: job.id,
        instanceId,
        instanceName: instance.name,
        error: message,
      },
    });
    let rescheduleAt: string | null = null;
    if (job.source === 'schedule') {
      for (const section of sectionsToRun) {
        const config = configStatus[section];
        if (config.trigger !== 'schedule') continue;
        const nextRun = calculateNextRun(config.cron);
        getSection(section).setNextRunAt(instanceId, nextRun);
        rescheduleAt = nextRun ?? null;
      }
      if (job.jobType === 'arr.sync') {
        rescheduleAt = arrSyncQueries.getNextScheduledRunAt(instanceId) ?? rescheduleAt;
      }
    }
    const syncHistoryId = recordHistory('failed', {
      error: classifySyncFailure(error).message,
      sectionsAttempted: sectionsToRun,
      failureCount: sectionsToRun.length,
    });
    return {
      status: 'failure',
      failureCode: 'upstream',
      rescheduleAt,
      outcomes: [],
      syncHistoryId,
    };
  }

  // Refresh the detected application version on every run, reusing this run's
  // client (best-effort, non-fatal). This keeps compatibility badges/warnings
  // current after an Arr upgrade and feeds the per-section version gate below.
  const detected = await detectAndRecordArrVersion(instanceId, instance.type, client);
  const detectedVersion = detected?.detectedVersion ?? instance.detected_version;

  // Pre-sync snapshots: capture PCD state before Arr sync writes
  const snapshotDatabaseIds = collectSnapshotDatabaseIds(instanceId, sectionsToRun);
  for (const databaseId of snapshotDatabaseIds) {
    await snapshotService.createAutoSnapshot({
      databaseId,
      trigger: 'sync',
      targetInstanceIds: [instanceId],
    });
  }

  // Capture the intended before/after diff BEFORE any writes (post-write it would be empty).
  // Best-effort + gated on sync_history_settings.enabled; never affects the sync.
  const changes = await capturePreSyncChanges(instance, sectionsToRun);
  const sectionResults: SyncSectionResult[] = [];
  const allOutcomes: SyncEntityOutcome[] = [];
  let itemsSynced = 0;

  const results: string[] = [];
  let failures = 0;
  let ranSections = 0;
  let rescheduleAt: string | null = null;

  for (const section of sectionsToRun) {
    const handler = getSection(section);
    const config = configStatus[section];
    // Every exit path must advance a scheduled section's next run; a stale next_run_at
    // makes the aggregate scheduled job refire immediately.
    const scheduleNextSectionRun = () => {
      if (config.trigger !== 'schedule') return;
      const nextRun = calculateNextRun(config.cron);
      handler.setNextRunAt(instanceId, nextRun);
      if (job.source === 'schedule') {
        rescheduleAt = nextRun ?? null;
      }
    };

    const unsupportedReason = getUnsupportedSyncSectionReason(syncArrType, section);

    if (unsupportedReason) {
      results.push(`${section}: skipped (${unsupportedReason})`);
      sectionResults.push({
        section,
        status: 'skipped',
        itemsSynced: 0,
        error: unsupportedReason,
      });
      await logger.debug('Skipping unsupported sync section', {
        source: 'ArrSyncJob',
        meta: {
          jobId: job.id,
          instanceId,
          instanceName: instance.name,
          instanceType: syncArrType,
          section,
          reason: unsupportedReason,
        },
      });
      scheduleNextSectionRun();
      continue;
    }

    // Version-compatibility gate: withhold a section that the detected application
    // version cannot support (never a failure — skip and keep going). Layered on
    // the static section-support check above; dormant unless a version resolves to
    // the unsupported tier (e.g. a below-minimum or future breaking major).
    const versionAvailability = resolveSyncSectionAvailability(syncArrType, section, detectedVersion);
    if (versionAvailability.status === 'unavailable') {
      results.push(`${section}: skipped (version ${versionAvailability.reason})`);
      sectionResults.push({
        section,
        status: 'skipped',
        itemsSynced: 0,
        error: `version ${versionAvailability.reason}`,
      });
      await logger.warn('Skipping sync section incompatible with detected Arr version', {
        source: 'ArrSyncJob',
        meta: {
          jobId: job.id,
          instanceId,
          instanceName: instance.name,
          instanceType: syncArrType,
          section,
          detectedVersion,
          reason: versionAvailability.reason,
        },
      });
      scheduleNextSectionRun();
      continue;
    }

    if (job.source === 'schedule' && config.trigger !== 'schedule') {
      results.push(`${section}: skipped`);
      sectionResults.push({
        section,
        status: 'skipped',
        itemsSynced: 0,
        error: null,
      });
      continue;
    }

    if (!handler.hasConfig(instanceId)) {
      results.push(`${section}: skipped`);
      sectionResults.push({
        section,
        status: 'skipped',
        itemsSynced: 0,
        error: null,
      });
      scheduleNextSectionRun();
      continue;
    }

    handler.setStatusPending(instanceId);
    if (!handler.claimSync(instanceId)) {
      results.push(`${section}: skipped (sync already in progress)`);
      sectionResults.push({
        section,
        status: 'skipped',
        itemsSynced: 0,
        error: 'Sync already in progress',
      });
      scheduleNextSectionRun();
      continue;
    }

    ranSections++;
    publishSyncSection(instanceId, section, 'in_progress');
    let sectionSucceeded = false;
    try {
      const syncer = handler.createSyncer(client, instance);
      const result = await syncer.sync();

      allOutcomes.push(...result.outcomes);
      itemsSynced += result.itemsSynced;
      if (result.success) {
        handler.completeSync(instanceId);
        sectionSucceeded = true;
        // Surface entity-level failures inside an otherwise-successful section (e.g. a
        // swallowed-then-surfaced custom format) so the aggregate never hides them. The section
        // rollup stays `success` (its own writes succeeded); the run status is pulled to `partial`
        // by the outcome-aware deriveSyncHistoryStatus below, and each failed entity is preserved
        // in `allOutcomes` (never collapse to success).
        const failedEntities = result.outcomes.filter((outcome) => outcome.status === 'failed').length;
        results.push(
          failedEntities > 0
            ? `${section}: ${result.itemsSynced} item(s), ${failedEntities} entity failure(s)`
            : `${section}: ${result.itemsSynced} item(s)`
        );
        sectionResults.push({
          section,
          status: 'success',
          itemsSynced: result.itemsSynced,
          error: null,
          failedProfiles: result.failedProfiles,
        });
      } else {
        handler.failSync(instanceId, result.error ?? GENERIC_SYNC_ERROR_TEXT);
        results.push(`${section}: failed`);
        failures++;
        sectionResults.push({
          section,
          status: 'failed',
          itemsSynced: result.itemsSynced,
          error: result.error ?? GENERIC_SYNC_ERROR_TEXT,
          failedProfiles: result.failedProfiles,
        });
      }
    } catch (error) {
      const failure = classifySyncFailure(error);
      handler.failSync(instanceId, failure.message);
      results.push(`${section}: failed`);
      failures++;
      sectionResults.push({
        section,
        status: 'failed',
        itemsSynced: 0,
        error: failure.message,
        errorCode: failure.code,
      });
      await logger.error('Arr sync failed', {
        source: 'ArrSyncJob',
        meta: {
          jobId: job.id,
          instanceId,
          instanceName: instance.name,
          section,
          ...failure.protectedDetails,
        },
      });
    } finally {
      scheduleNextSectionRun();
      publishSyncSection(instanceId, section, sectionSucceeded ? 'success' : 'failed');
    }
  }

  const historyStatus = deriveSyncHistoryStatus(ranSections, failures, sectionResults, allOutcomes);
  const hasFailedOutcome = allOutcomes.some((outcome) => outcome.status === 'failed');
  const syncHistoryId = recordHistory(historyStatus, {
    error: failures > 0 ? results.join(', ') : null,
    sectionsAttempted: sectionsToRun,
    sectionsRun: ranSections,
    itemsSynced,
    failureCount: failures,
    sectionResults,
    changes,
    entityOutcomes: allOutcomes,
  });

  // The per-section labels/counts in `output` are safe (static section names + counts); any
  // raw section error already went to the sanitized logger and the sync_history sink above.
  const finalize = (status: JobRunStatus, terminalRescheduleAt: string | null): SyncJobResult => {
    const output = results.join(', ');
    if (status === 'failure') {
      return {
        status,
        failureCode: 'upstream',
        output,
        rescheduleAt: terminalRescheduleAt,
        outcomes: allOutcomes,
        syncHistoryId,
      };
    }
    return {
      status,
      output,
      rescheduleAt: terminalRescheduleAt,
      outcomes: allOutcomes,
      syncHistoryId,
    };
  };

  if (job.source === 'schedule' && job.jobType === 'arr.sync') {
    const nextRunAt = arrSyncQueries.getNextScheduledRunAt(instanceId);
    if (nextRunAt) {
      return finalize(failures > 0 || hasFailedOutcome ? 'failure' : 'success', nextRunAt);
    }
  }

  return finalize(
    ranSections === 0 ? 'skipped' : failures > 0 || hasFailedOutcome ? 'failure' : 'success',
    job.source === 'schedule' ? rescheduleAt : null
  );
};
