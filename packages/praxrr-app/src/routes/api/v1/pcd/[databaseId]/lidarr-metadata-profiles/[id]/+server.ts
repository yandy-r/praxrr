import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { canWriteToBase } from '#pcd/index.ts';
import * as metadataProfiles from '#pcd/entities/metadataProfiles/index.ts';
import { parsePositiveInteger } from '#http/params.ts';
import { getDatabase } from '../../shared.ts';
import { metadataProfileErrorResponse } from '../shared.ts';
import { parseDeletePayload, parseUpdatePayload, toDetail } from './metadataProfilePayload.ts';
import {
  getReadErrorStatus,
  getWriteErrorStatus,
  LIDARR_METADATA_PROFILE_SCHEMA_ERROR,
  validateLidarrMetadataProfileSupport,
} from './metadataProfileSchemaSupport.ts';

/**
 * GET /api/v1/pcd/{databaseId}/lidarr-metadata-profiles/{id}
 *
 * Fetch the details for a single Lidarr metadata profile.
 *
 * Path params:
 * - databaseId: PCD database ID
 * - id: numeric profile ID
 */
export const GET: RequestHandler = async ({ params }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) {
    return json({ error: databaseIdResult.error }, { status: 400 });
  }

  const profileIdResult = parsePositiveInteger(params.id, 'id');
  if ('error' in profileIdResult) {
    return json({ error: profileIdResult.error }, { status: 400 });
  }

  const database = getDatabase(databaseIdResult.value);
  if ('error' in database) {
    return await metadataProfileErrorResponse(database.error, database.error, database.status, 'cache lookup');
  }

  try {
    const isSupported = await validateLidarrMetadataProfileSupport(database.value);
    if (!isSupported) {
      return json({ error: LIDARR_METADATA_PROFILE_SCHEMA_ERROR }, { status: 400 });
    }

    const current = await metadataProfiles.get(database.value, profileIdResult.value);
    if (!current) {
      return json({ error: 'Metadata profile not found' }, { status: 404 });
    }

    const profileRow = await database.value.kb
      .selectFrom('lidarr_metadata_profiles')
      .select('updated_at')
      .where('id', '=', profileIdResult.value)
      .executeTakeFirst();

    if (!profileRow) {
      return json({ error: 'Metadata profile not found' }, { status: 404 });
    }

    return json(toDetail(current, profileRow.updated_at));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch metadata profile';
    return await metadataProfileErrorResponse(error, message, getReadErrorStatus(message), 'read');
  }
};

/**
 * PUT /api/v1/pcd/{databaseId}/lidarr-metadata-profiles/{id}
 *
 * Update an existing Lidarr metadata profile.
 *
 * Path params:
 * - databaseId: PCD database ID
 * - id: numeric profile ID
 *
 * Body:
 * - layer: 'base' or 'user' (required)
 * - name: optional updated profile name
 * - description: optional profile description
 * - primaryTypes: optional updated primary types
 * - secondaryTypes: optional updated secondary types
 * - releaseStatuses: optional updated release statuses
 */
export const PUT: RequestHandler = async ({ params, request }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) {
    return json({ error: databaseIdResult.error }, { status: 400 });
  }

  const profileIdResult = parsePositiveInteger(params.id, 'id');
  if ('error' in profileIdResult) {
    return json({ error: profileIdResult.error }, { status: 400 });
  }

  const database = getDatabase(databaseIdResult.value);
  if ('error' in database) {
    return await metadataProfileErrorResponse(database.error, database.error, database.status, 'cache lookup');
  }

  try {
    const isSupported = await validateLidarrMetadataProfileSupport(database.value);
    if (!isSupported) {
      return json({ error: LIDARR_METADATA_PROFILE_SCHEMA_ERROR }, { status: 400 });
    }

    const current = await metadataProfiles.get(database.value, profileIdResult.value);
    if (!current) {
      return json({ error: 'Metadata profile not found' }, { status: 404 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const payloadResult = parseUpdatePayload(body, current);
    if ('error' in payloadResult) {
      return json({ error: payloadResult.error }, { status: 400 });
    }

    if (payloadResult.value.layer === 'base' && !canWriteToBase(databaseIdResult.value)) {
      return json({ error: 'Cannot write to base layer without personal access token' }, { status: 403 });
    }

    const primaryInput = payloadResult.value.primaryTypes
      ? payloadResult.value.primaryTypes.map((entry) => ({
          typeId: entry.id,
          name: entry.name,
          allowed: entry.allowed,
        }))
      : undefined;

    const secondaryInput = payloadResult.value.secondaryTypes
      ? payloadResult.value.secondaryTypes.map((entry) => ({
          typeId: entry.id,
          name: entry.name,
          allowed: entry.allowed,
        }))
      : undefined;

    const releaseInput = payloadResult.value.releaseStatuses
      ? payloadResult.value.releaseStatuses.map((entry) => ({
          statusId: entry.id,
          name: entry.name,
          allowed: entry.allowed,
        }))
      : undefined;

    const result = await metadataProfiles.update({
      databaseId: databaseIdResult.value,
      cache: database.value,
      layer: payloadResult.value.layer ?? 'user',
      current,
      input: {
        ...(payloadResult.value.name !== undefined ? { name: payloadResult.value.name } : {}),
        ...(payloadResult.value.description !== undefined ? { description: payloadResult.value.description } : {}),
        ...(primaryInput !== undefined ? { primaryAlbumTypes: primaryInput } : {}),
        ...(secondaryInput !== undefined ? { secondaryAlbumTypes: secondaryInput } : {}),
        ...(releaseInput !== undefined ? { releaseStatuses: releaseInput } : {}),
      },
    });

    if (!result.success) {
      const message = result.error ?? 'Failed to update metadata profile';
      return await metadataProfileErrorResponse(message, message, getWriteErrorStatus(message), 'update');
    }

    return json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update metadata profile';
    return await metadataProfileErrorResponse(error, message, getWriteErrorStatus(message), 'update');
  }
};

/**
 * DELETE /api/v1/pcd/{databaseId}/lidarr-metadata-profiles/{id}
 *
 * Delete a Lidarr metadata profile after validating name match.
 *
 * Path params:
 * - databaseId: PCD database ID
 * - id: numeric profile ID
 *
 * Body:
 * - layer: 'base' or 'user'
 * - name: profile name to confirm deletion
 */
export const DELETE: RequestHandler = async ({ params, request }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) {
    return json({ error: databaseIdResult.error }, { status: 400 });
  }

  const profileIdResult = parsePositiveInteger(params.id, 'id');
  if ('error' in profileIdResult) {
    return json({ error: profileIdResult.error }, { status: 400 });
  }

  const database = getDatabase(databaseIdResult.value);
  if ('error' in database) {
    return await metadataProfileErrorResponse(database.error, database.error, database.status, 'cache lookup');
  }

  try {
    const isSupported = await validateLidarrMetadataProfileSupport(database.value);
    if (!isSupported) {
      return json({ error: LIDARR_METADATA_PROFILE_SCHEMA_ERROR }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const payloadResult = parseDeletePayload(body);
    if ('error' in payloadResult) {
      return json({ error: payloadResult.error }, { status: 400 });
    }

    if (payloadResult.value.layer === 'base' && !canWriteToBase(databaseIdResult.value)) {
      return json({ error: 'Cannot write to base layer without personal access token' }, { status: 403 });
    }

    const current = await metadataProfiles.get(database.value, profileIdResult.value);
    if (!current) {
      return json({ error: 'Metadata profile not found' }, { status: 404 });
    }

    if (current.name !== payloadResult.value.name) {
      return json({ error: 'Profile name does not match the selected profile' }, { status: 400 });
    }

    const result = await metadataProfiles.remove({
      databaseId: databaseIdResult.value,
      cache: database.value,
      layer: payloadResult.value.layer,
      current,
    });

    if (!result.success) {
      const message = result.error ?? 'Failed to delete metadata profile';
      return await metadataProfileErrorResponse(message, message, getWriteErrorStatus(message), 'delete');
    }

    return json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete metadata profile';
    return await metadataProfileErrorResponse(error, message, getWriteErrorStatus(message), 'delete');
  }
};
