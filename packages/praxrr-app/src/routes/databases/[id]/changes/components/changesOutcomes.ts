/**
 * Selection guards, form action result interpretation and alert reporting for the database changes page.
 */

import { alertStore } from '#alerts/store.ts';
import { formatEntity } from './changesHelpers.ts';
import type { PullRunResult } from './changesRequests.ts';
import type { ActionResult } from './exportTypes.ts';
import type { DraftEntityChange } from './types.ts';

/** Warns and returns false when a commit message cannot be generated for the current selection. */
export function checkGenerateReady(hasIncomingChanges: boolean, selectedChangeCount: number): boolean {
  if (hasIncomingChanges) {
    alertStore.add('warning', 'Pull incoming changes before generating a commit message.');
    return false;
  }
  if (selectedChangeCount === 0) {
    alertStore.add('warning', 'Select at least one change to generate a commit message.');
    return false;
  }
  return true;
}

/** Warns and returns false when the current selection cannot be previewed for export. */
export function checkExportReady(
  hasIncomingChanges: boolean,
  selectedChangeCount: number,
  commitMessage: string
): boolean {
  if (hasIncomingChanges) {
    alertStore.add('warning', 'Pull incoming changes before exporting.');
    return false;
  }
  if (selectedChangeCount === 0) {
    alertStore.add('warning', 'Select at least one change to export.');
    return false;
  }
  if (!commitMessage.trim()) {
    alertStore.add('warning', 'Commit message required before exporting.');
    return false;
  }
  return true;
}

/** Toggles a change group in the primary selection; `isSelected` is whether the group was selected before. */
export function toggleGroupKeys(
  primarySelected: Set<string>,
  groupKeys: string[]
): { newSelected: Set<string>; isSelected: boolean } {
  const newSelected = new Set(primarySelected);
  const isSelected = groupKeys.some((groupKey) => newSelected.has(groupKey));
  for (const groupKey of groupKeys) {
    if (isSelected) {
      newSelected.delete(groupKey);
    } else {
      newSelected.add(groupKey);
    }
  }
  return { newSelected, isSelected };
}

/** Announces dependencies pulled into the selection by expanding a newly selected group. */
export function reportAutoSelected(
  expanded: Set<string>,
  selected: Set<string>,
  groupKeys: string[],
  changeByKey: Map<string, DraftEntityChange>
): void {
  const primaryAdded = new Set(groupKeys);
  const autoAdded = Array.from(expanded).filter(
    (expandedKey) => !selected.has(expandedKey) && !primaryAdded.has(expandedKey)
  );
  const autoAddedDetails = autoAdded
    .map((depKey) => changeByKey.get(depKey))
    .filter((dep): dep is DraftEntityChange => Boolean(dep) && !dep!.generated);

  if (autoAddedDetails.length > 0) {
    const label = autoAddedDetails.map((dep) => `${formatEntity(dep.entity)} "${dep.name}"`).join(', ');
    const noun = autoAddedDetails.length === 1 ? 'dependency' : 'dependencies';
    alertStore.add('info', `Auto-selected ${autoAddedDetails.length} ${noun}: ${label}`);
  }
}

export function interpretPreviewResult(response: Response, result: ActionResult | null) {
  const isSuccess =
    response.ok &&
    (result?.type === 'success' || result?.type === 'redirect' || result?.data?.success || result?.success);
  const errorMessage = result?.data?.error || result?.error;
  const preview = result?.data?.preview ?? result?.preview;
  return { isSuccess, errorMessage, preview };
}

/** Success check shared by the export and drop form actions. */
export function isActionSuccess(response: Response, result: ActionResult | null) {
  return response.ok && (result?.type === 'success' || result?.type === 'redirect' || result?.data?.success);
}

export function formatExportSuccess(result: ActionResult | null, opIds: number[], filePaths: string[]): string {
  const droppedCount = result?.data?.dropped ?? opIds.length;
  const fileCount = result?.data?.fileCount ?? filePaths.length;
  const filename = result?.data?.filename;
  const parts: string[] = [];
  if (droppedCount > 0) {
    const noun = droppedCount === 1 ? 'op' : 'ops';
    parts.push(`${droppedCount} ${noun}`);
  }
  if (fileCount > 0) {
    const noun = fileCount === 1 ? 'file' : 'files';
    parts.push(`${fileCount} ${noun}`);
  }
  const summary = parts.length > 0 ? parts.join(' + ') : 'changes';
  const label = filename ? ` (${filename})` : '';
  return `Exported and pushed ${summary}${label}`;
}

export function resolveDroppedCount(result: ActionResult | null, fallback: number): number {
  return typeof result?.data?.dropped === 'number'
    ? result.data.dropped
    : typeof result?.dropped === 'number'
      ? result.dropped
      : fallback;
}

export function interpretPullResult(result: ActionResult | null) {
  const isSuccess = result?.type === 'success' || result?.type === 'redirect' || result?.data?.success;
  const errorMsg = result?.data?.error || result?.error;
  const alreadyRunning = result?.data?.alreadyRunning || result?.alreadyRunning;
  const queued = result?.data?.queued || result?.queued;
  const queuedJobId = result?.data?.job?.id ?? result?.job?.id;
  const requestedAt = result?.data?.requestedAt ?? null;
  return { isSuccess, errorMsg, alreadyRunning, queued, queuedJobId, requestedAt };
}

export function reportPullRequested(
  alreadyRunning: boolean | undefined,
  queued: boolean | undefined,
  queuedJobId: string | number | undefined
): void {
  if (alreadyRunning) {
    alertStore.add('info', 'Sync already running in background');
  } else if (queued) {
    alertStore.add('info', `Sync queued${queuedJobId ? ` (job #${queuedJobId})` : ''}`);
  } else {
    alertStore.add('success', 'Sync requested');
  }
}

/** Surfaces a failed pull run's safe error copy. */
export function reportPullRunFailure(run: PullRunResult | null): void {
  const detail = run?.error ?? 'Sync job failed';
  const recovery = run?.recovery ? ` ${run.recovery}` : '';
  alertStore.add('error', `Pull failed: ${detail}${recovery}`, 0);
}

/** Reports a failed incoming preview request; `markStale` runs for a stale-preview conflict. */
export function reportIncomingPreviewFailure(
  status: number,
  body: { error?: string; code?: string } | null,
  markStale: () => void
): void {
  const code = body?.code;
  const detail = body?.error || `HTTP ${status}`;

  if (status === 409 && code === 'preview_stale') {
    markStale();
    alertStore.add('warning', 'Incoming preview was stale. Retry to get a current preview.');
  } else if (status === 409 && code === 'sync_in_progress') {
    alertStore.add('warning', 'A sync is already running. Try the preview again once it finishes.');
  } else if (status === 502 && code === 'incoming_unavailable') {
    alertStore.add('error', "Upstream content can't be previewed (it may fail to apply on pull).");
  } else if (status === 502 && code === 'fetch_failed') {
    alertStore.add('error', "Couldn't fetch from the remote.");
  } else {
    alertStore.add('error', `Preview failed: ${detail}`);
  }
}

/**
 * Whether a generated commit message may replace the current one. A result for a selection, database, or
 * message that changed while the request was in flight is dropped with an info alert.
 */
export function acceptGeneratedMessage(selectionChanged: boolean, messageEdited: boolean): boolean {
  if (selectionChanged) {
    alertStore.add('info', 'Selection changed while generating; commit message was not replaced.');
    return false;
  }
  if (messageEdited) {
    alertStore.add('info', 'Commit message was edited while generating; your edit was kept.');
    return false;
  }
  return true;
}

/** Records and reports an export preview that failed or came back without preview data. */
export function reportPreviewFailure(
  missingData: boolean,
  errorMessage: string | undefined,
  status: number,
  setError: (detail: string) => void
): void {
  if (missingData) {
    const detail = 'Preview response missing data.';
    setError(detail);
    alertStore.add('error', detail);
  } else {
    const detail = errorMessage || `HTTP ${status}`;
    setError(detail);
    alertStore.add('error', `Preview failed: ${detail}`);
  }
}

/** Reports a failed export or drop form action. */
export function reportActionFailure(action: 'Export' | 'Drop', errorMessage: string | undefined, status: number): void {
  const detail = errorMessage || `HTTP ${status}`;
  alertStore.add('error', `${action} failed: ${detail}`);
}
