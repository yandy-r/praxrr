/**
 * Sync processor
 * Event-driven sync triggers, instance preview generation and batch helpers.
 *
 * Triggers:
 * - on_pull: Triggered directly via triggerSyncs() after database git pull completes
 * - on_change: Triggered directly via triggerSyncs() after PCD files change
 */

import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrSyncQueries } from '$db/queries/arrSync.ts';
import { logger } from '$logger/logger.ts';
import { upsertScheduledJob } from '$lib/server/jobs/queueService.ts';
import type { SectionType, SyncTriggerEvent, TriggerContext } from './types.ts';
// Import handlers to trigger registration
import './qualityProfiles/handler.ts';
import './delayProfiles/handler.ts';
import './mediaManagement/handler.ts';
import './metadataProfiles/handler.ts';

import { generatePreview, type GeneratePreviewResult } from './preview/orchestrator.ts';

// Concurrency limit for parallel instance processing
const CONCURRENCY_LIMIT = 3;

// Process-level guard: instances actively being processed by startup pull.
// When set, triggerSyncs skips on_pull fanout for these instances to prevent
// redundant sync work (the selections were just reconstructed from live Arr state).
const startupPullActiveInstances = new Set<number>();

export function markInstanceStartupPullActive(instanceId: number): void {
  startupPullActiveInstances.add(instanceId);
}

export function markInstanceStartupPullComplete(instanceId: number): void {
  startupPullActiveInstances.delete(instanceId);
}

export function isStartupPullInstanceActive(instanceId: number): boolean {
  return startupPullActiveInstances.has(instanceId);
}

export type { SyncTriggerEvent, TriggerContext };

export interface PreviewInstanceRequest {
  instanceId: number;
  sections?: SectionType[];
  nowMs?: number;
}

async function generateSingleInstancePreview(request: PreviewInstanceRequest): Promise<GeneratePreviewResult> {
  const instance = arrInstancesQueries.getById(request.instanceId);
  if (!instance) {
    throw new Error(`Instance ${request.instanceId} not found`);
  }

  if (!instance.enabled) {
    throw new Error(`Instance "${instance.name}" is disabled`);
  }

  return generatePreview({
    instance,
    sections: request.sections,
    nowMs: request.nowMs,
  });
}

/**
 * Generate previews for multiple instances with bounded concurrency.
 */
export async function generateInstancePreviews(requests: PreviewInstanceRequest[]): Promise<GeneratePreviewResult[]> {
  if (requests.length === 0) return [];

  const baseNowMs = Date.now();
  const preparedRequests = requests.map((request, index) => ({
    ...request,
    nowMs: request.nowMs ?? baseNowMs + index,
  }));

  return processBatches(preparedRequests, generateSingleInstancePreview, CONCURRENCY_LIMIT);
}

/**
 * Process items in batches with concurrency limit.
 *
 * Note: each batch runs under `Promise.all`, so a rejecting `processor` aborts the whole
 * batch — callers that must not lose sibling results (e.g. the drift sweep) are required to
 * pass a processor that never throws.
 */
export async function processBatches<T, R>(
  items: T[],
  processor: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const results: R[] = [];

  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(processor));
    results.push(...batchResults);
  }

  return results;
}

/**
 * Trigger syncs for configs matching the event type
 * Called directly from pcd.ts (on_pull) and cache.ts (on_change)
 */
export async function triggerSyncs(context: TriggerContext): Promise<void> {
  await logger.debug(`Sync trigger: ${context.event}`, {
    source: 'SyncProcessor',
    meta: { databaseId: context.databaseId },
  });

  const triggers = context.event === 'on_change' ? ['on_pull', 'on_change'] : [context.event];
  const instanceIds = arrSyncQueries.getInstanceIdsForTrigger(context.event);

  for (const instanceId of instanceIds) {
    // Skip instances actively being processed by startup pull to prevent
    // redundant sync work (selections were just reconstructed from live state).
    if (startupPullActiveInstances.has(instanceId)) {
      await logger.debug(`Skipping sync trigger for instance ${instanceId} (startup pull active)`, {
        source: 'SyncProcessor',
        meta: { instanceId, event: context.event },
      });
      continue;
    }

    const status = arrSyncQueries.getSyncConfigStatus(instanceId);

    if (triggers.includes(status.qualityProfiles.trigger)) {
      arrSyncQueries.setQualityProfilesStatusPending(instanceId);
      upsertScheduledJob({
        jobType: 'arr.sync.qualityProfiles',
        runAt: new Date().toISOString(),
        payload: { instanceId },
        source: 'system',
        dedupeKey: `arr.sync.qualityProfiles:event:${instanceId}`,
      });
    }
    if (triggers.includes(status.delayProfiles.trigger)) {
      arrSyncQueries.setDelayProfilesStatusPending(instanceId);
      upsertScheduledJob({
        jobType: 'arr.sync.delayProfiles',
        runAt: new Date().toISOString(),
        payload: { instanceId },
        source: 'system',
        dedupeKey: `arr.sync.delayProfiles:event:${instanceId}`,
      });
    }
    if (triggers.includes(status.mediaManagement.trigger)) {
      arrSyncQueries.setMediaManagementStatusPending(instanceId);
      upsertScheduledJob({
        jobType: 'arr.sync.mediaManagement',
        runAt: new Date().toISOString(),
        payload: { instanceId },
        source: 'system',
        dedupeKey: `arr.sync.mediaManagement:event:${instanceId}`,
      });
    }
    if (status.metadataProfiles && triggers.includes(status.metadataProfiles.trigger)) {
      arrSyncQueries.setMetadataProfilesStatusPending(instanceId);
      upsertScheduledJob({
        jobType: 'arr.sync.metadataProfiles',
        runAt: new Date().toISOString(),
        payload: { instanceId },
        source: 'system',
        dedupeKey: `arr.sync.metadataProfiles:event:${instanceId}`,
      });
    }
  }
}
