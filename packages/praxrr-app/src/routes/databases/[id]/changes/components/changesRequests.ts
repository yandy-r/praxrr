import { deserialize } from '$app/forms';
import { alertStore } from '$alerts/store';
import type { ActionResult } from './exportTypes';

export async function parseActionResult(response: Response): Promise<ActionResult | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return deserialize(text) as ActionResult;
  } catch {
    try {
      return JSON.parse(text) as ActionResult;
    } catch {
      return null;
    }
  }
}

export function requestExportPreview(opIds: number[], filePaths: string[], commitMessage: string): Promise<Response> {
  const formData = new FormData();
  for (const opId of opIds) {
    formData.append('opIds', String(opId));
  }
  for (const fp of filePaths) {
    formData.append('filePaths', fp);
  }
  formData.append('message', commitMessage.trim());

  return fetch('?/preview', {
    method: 'POST',
    body: formData,
    headers: { Accept: 'application/json' },
  });
}

export function requestExport(
  opIds: number[],
  filePaths: string[],
  commitMessage: string,
  exportedAt?: string
): Promise<Response> {
  const formData = new FormData();
  for (const opId of opIds) {
    formData.append('opIds', String(opId));
  }
  for (const fp of filePaths) {
    formData.append('filePaths', fp);
  }
  formData.append('message', commitMessage.trim());
  if (exportedAt) {
    formData.append('exportedAt', exportedAt);
  }

  return fetch('?/commit', {
    method: 'POST',
    body: formData,
    headers: { Accept: 'application/json' },
  });
}

export function reportExportRepair(result: ActionResult | null): void {
  const isSuccess = result?.type === 'success' || result?.type === 'redirect' || result?.data?.success;
  const message = result?.data?.message || result?.message;
  const errorMsg = result?.data?.error || result?.error;

  if (isSuccess && !errorMsg) {
    alertStore.add('success', message || 'Repair complete');
  } else {
    alertStore.add('error', `Repair failed: ${errorMsg || 'Unknown error'}`);
  }
}

export function requestDropChanges(opIds: Set<number>): Promise<Response> {
  const formData = new FormData();
  for (const opId of opIds) {
    formData.append('opIds', String(opId));
  }

  return fetch('?/drop', {
    method: 'POST',
    body: formData,
    headers: { Accept: 'application/json' },
  });
}

export interface PullRunResult {
  status: string;
  error: string | null;
  recovery: string | null;
}

/** Fetches the safe outcome of a finished pull run; null when it cannot be read. */
export async function requestPullResult(jobId: number, runId: number): Promise<PullRunResult | null> {
  const formData = new FormData();
  formData.append('jobId', String(jobId));
  formData.append('runId', String(runId));
  try {
    const response = await fetch('?/pullResult', {
      method: 'POST',
      body: formData,
      headers: { Accept: 'application/json' },
    });
    const result = await parseActionResult(response);
    const run = result?.type === 'success' ? result.data?.run : undefined;
    return run ?? null;
  } catch {
    return null;
  }
}
