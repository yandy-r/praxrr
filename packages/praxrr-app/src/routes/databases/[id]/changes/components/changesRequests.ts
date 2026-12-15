import { deserialize } from '$app/forms';
import type { components } from '#api/v1.d.ts';
import { alertStore } from '#alerts/store.ts';
import type { ActionResult } from './exportTypes';

type CommitMessageRequest = components['schemas']['PcdCommitMessageRequest'];
type CommitMessageBody = Partial<
  components['schemas']['PcdCommitMessageResponse'] & components['schemas']['PcdErrorResponse']
>;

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

/**
 * Ask the server to draft a commit message for the selected changes (AI must be enabled).
 * Returns the message, or throws with the server's error text.
 */
export async function requestGeneratedCommitMessage(
  databaseId: number,
  opIds: number[],
  filePaths: string[]
): Promise<string> {
  const payload: CommitMessageRequest = { opIds, files: filePaths };
  const response = await fetch(`/api/v1/pcd/${databaseId}/commit-message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => null)) as CommitMessageBody | null;
  if (!response.ok) {
    throw new Error(body?.error || `HTTP ${response.status}`);
  }
  const message = body?.message?.trim();
  if (!message) {
    throw new Error('The AI returned an empty commit message');
  }
  return message;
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

export function requestPull(): Promise<Response> {
  return fetch('?/pull', {
    method: 'POST',
    body: new FormData(),
    headers: { Accept: 'application/json' },
  });
}

export function requestRepairExportBatches(): Promise<Response> {
  return fetch('?/repairExportBatches', {
    method: 'POST',
    body: new FormData(),
    headers: { Accept: 'application/json' },
  });
}

/** Fetches the incoming preview; the body is null when an error response is not JSON. */
export async function requestIncomingPreview(
  databaseId: number
): Promise<{ response: Response; body: { error?: string; code?: string } | null }> {
  const response = await fetch(`/api/v1/pcd/${databaseId}/incoming/preview`, {
    headers: { Accept: 'application/json' },
  });

  let body: { error?: string; code?: string } | null = null;
  if (response.ok) {
    body = await response.json();
  } else {
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  }
  return { response, body };
}
