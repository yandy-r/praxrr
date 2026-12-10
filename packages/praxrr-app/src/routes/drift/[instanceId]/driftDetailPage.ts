import { DRIFT_REMEDIATION_MODE_DESCRIPTION, DRIFT_REMEDIATION_MODE_LABEL } from '#ui/drift/driftStatus.ts';
import type { ArrSyncSurface } from '#shared/arr/capabilities.ts';
import type { DriftEntityChangeResponse } from '#sync/drift/responses.ts';
import type { SyncPreviewResult, SyncPreviewSection, SyncPreviewSummary } from '#sync/preview/types.ts';

export type ErrorResponse = { error: string };

export type SyncPreviewRouteState = {
  previewId: string | null;
  status: 'idle' | 'generating' | 'error' | 'ready';
  summary: SyncPreviewSummary | null;
  error: string | null;
  recoveryAction: string | null;
};

export type SuppressionInput = {
  acknowledgeInstance: boolean;
  acknowledgedEntityKeys: string[];
  snoozedUntil: string | null;
};

export const IDLE_PREVIEW: SyncPreviewRouteState = {
  previewId: null,
  status: 'idle',
  summary: null,
  error: null,
  recoveryAction: null,
};

export const DAY_MS = 24 * 60 * 60 * 1000;
export const SNOOZE_PRESETS: readonly { days: number; label: string }[] = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

/** Sync sections in canonical order with the capability surface that gates each per Arr app. */
export const POLICY_SECTIONS: readonly { section: SyncPreviewSection; surface: ArrSyncSurface }[] = [
  { section: 'qualityProfiles', surface: 'quality_profiles' },
  { section: 'delayProfiles', surface: 'delay_profiles' },
  { section: 'mediaManagement', surface: 'media_management' },
  { section: 'metadataProfiles', surface: 'metadata_profiles' },
];

export const MODE_OPTIONS = (['off', 'notify', 'auto'] as const).map((mode) => ({
  value: mode,
  label: DRIFT_REMEDIATION_MODE_LABEL[mode],
  description: DRIFT_REMEDIATION_MODE_DESCRIPTION[mode],
}));

export function formatWhen(iso: string | null): string {
  if (!iso) return 'Never';
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? 'Never' : parsed.toLocaleString();
}

export function changeId(change: DriftEntityChangeResponse): string {
  return `${change.section}:${change.entityType}:${change.name}:${change.remoteId ?? ''}`;
}

/** Mirrors the server's alerting rule: only managed drift (update) and missing (create) ack. */
export function isAcknowledgeable(change: DriftEntityChangeResponse): boolean {
  return change.action === 'update' || change.action === 'create';
}

export async function readError(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as ErrorResponse | null;
  return typeof body?.error === 'string' ? body.error : `${fallback} (HTTP ${response.status})`;
}

export function isPreviewResult(payload: unknown): payload is SyncPreviewResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const candidate = payload as Partial<SyncPreviewResult>;
  return typeof candidate.id === 'string' && !!candidate.summary;
}
