import { json } from '@sveltejs/kit';
import { internalErrorResponse } from '$http/internalError.ts';

const METADATA_PROFILE_FAILED_MESSAGE = 'Metadata profile request failed. Check the server logs for details.';

/**
 * Build an error response: 4xx keeps its specific (validation/not-found/permission) message;
 * 5xx returns a fixed message plus a stable code and logs the raw detail server-side.
 */
export async function metadataProfileErrorResponse(
  rawError: unknown,
  message: string,
  status: number,
  operation: string
): Promise<Response> {
  if (status < 500) {
    return json({ error: message }, { status });
  }
  return await internalErrorResponse(rawError, {
    message: METADATA_PROFILE_FAILED_MESSAGE,
    code: 'metadata_profile_request_failed',
    source: 'LidarrMetadataProfilesApi',
    logMessage: `Lidarr metadata profile ${operation} failed`,
  });
}

export interface ProfileTypeInput {
  id: number;
  name: string;
  allowed: boolean;
}

export function parseMetadataTypeArray(
  raw: unknown,
  fieldName: string
): { value: ProfileTypeInput[] } | { error: string } {
  if (!Array.isArray(raw)) {
    return { error: `${fieldName} must be an array` };
  }

  const rows: ProfileTypeInput[] = [];
  const seenIds = new Set<number>();

  for (const rawRow of raw) {
    if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
      return { error: `${fieldName} must contain objects` };
    }

    const row = rawRow as Record<string, unknown>;
    const id = typeof row.id === 'number' && Number.isInteger(row.id) ? row.id : null;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const allowed = typeof row.allowed === 'boolean' ? row.allowed : null;

    if (id === null) {
      return { error: `${fieldName} entries require an integer id` };
    }

    if (!name) {
      return { error: `${fieldName} entries require a name` };
    }

    if (allowed === null) {
      return { error: `${fieldName} entries require a boolean allowed field` };
    }

    if (seenIds.has(id)) {
      return { error: `${fieldName} contains duplicate id ${id}` };
    }

    seenIds.add(id);
    rows.push({ id, name, allowed });
  }

  return { value: rows };
}
