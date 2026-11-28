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
