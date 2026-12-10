import { parseOperationLayer, type OperationLayer } from '#pcd/index.ts';
import type { LidarrMetadataProfileDetail } from '#shared/pcd/display.ts';
import { parseMetadataTypeArray, type ProfileTypeInput } from '../shared.ts';

export interface CurrentMetadataProfile {
  id: number;
  name: string;
  description: string | null;
  primaryAlbumTypes: Array<{ typeId: number; name: string; allowed: boolean }>;
  secondaryAlbumTypes: Array<{ typeId: number; name: string; allowed: boolean }>;
  releaseStatuses: Array<{ statusId: number; name: string; allowed: boolean }>;
}

export interface UpdateMetadataProfileRequest {
  layer: OperationLayer;
  name?: string;
  description?: string | null;
  primaryTypes?: ProfileTypeInput[];
  secondaryTypes?: ProfileTypeInput[];
  releaseStatuses?: ProfileTypeInput[];
}

export interface DeleteMetadataProfileRequest {
  layer: OperationLayer;
  name: string;
}

export const RESERVED_METADATA_PROFILE_NAME = 'none';

export function parseUpdatePayload(
  body: unknown,
  current: CurrentMetadataProfile
): { value: UpdateMetadataProfileRequest } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request body' };
  }

  const root = body as Record<string, unknown>;
  const parsed: UpdateMetadataProfileRequest = { layer: 'user' };

  if (root.name !== undefined) {
    const name = typeof root.name === 'string' ? root.name.trim() : '';
    if (!name) {
      return { error: 'Profile name cannot be empty' };
    }
    if (name.toLowerCase() === RESERVED_METADATA_PROFILE_NAME) {
      return { error: `'None' is a reserved profile name` };
    }
    parsed.name = name;
  }

  if (root.description !== undefined) {
    if (root.description !== null && typeof root.description !== 'string') {
      return { error: 'Description must be a string or null' };
    }
    parsed.description = root.description === null ? null : root.description.trim();
  }

  if (root.primaryTypes !== undefined) {
    const primaryTypesResult = parseMetadataTypeArray(root.primaryTypes, 'primaryTypes');
    if ('error' in primaryTypesResult) {
      return { error: primaryTypesResult.error };
    }
    parsed.primaryTypes = primaryTypesResult.value;
  }

  if (root.secondaryTypes !== undefined) {
    const secondaryTypesResult = parseMetadataTypeArray(root.secondaryTypes, 'secondaryTypes');
    if ('error' in secondaryTypesResult) {
      return { error: secondaryTypesResult.error };
    }
    parsed.secondaryTypes = secondaryTypesResult.value;
  }

  if (root.releaseStatuses !== undefined) {
    const releaseStatusesResult = parseMetadataTypeArray(root.releaseStatuses, 'releaseStatuses');
    if ('error' in releaseStatusesResult) {
      return { error: releaseStatusesResult.error };
    }
    parsed.releaseStatuses = releaseStatusesResult.value;
  }

  const hasMutableField =
    parsed.name !== undefined ||
    parsed.description !== undefined ||
    parsed.primaryTypes !== undefined ||
    parsed.secondaryTypes !== undefined ||
    parsed.releaseStatuses !== undefined;

  if (!hasMutableField) {
    return { error: 'At least one field is required for update' };
  }

  const layerResult = parseOperationLayer(root.layer);
  if ('error' in layerResult) {
    return { error: layerResult.error };
  }
  parsed.layer = layerResult.value;

  const nextPrimaryTypes = parsed.primaryTypes
    ? parsed.primaryTypes.map((type) => ({
        typeId: type.id,
        name: type.name,
        allowed: type.allowed,
      }))
    : current.primaryAlbumTypes;
  const nextSecondaryTypes = parsed.secondaryTypes
    ? parsed.secondaryTypes.map((type) => ({
        typeId: type.id,
        name: type.name,
        allowed: type.allowed,
      }))
    : current.secondaryAlbumTypes;
  const nextReleaseStatuses = parsed.releaseStatuses
    ? parsed.releaseStatuses.map((type) => ({
        statusId: type.id,
        name: type.name,
        allowed: type.allowed,
      }))
    : current.releaseStatuses;

  const hasPrimaryAllowed = nextPrimaryTypes.some((entry) => entry.allowed);
  const hasSecondaryAllowed = nextSecondaryTypes.some((entry) => entry.allowed);
  const hasReleaseStatusAllowed = nextReleaseStatuses.some((entry) => entry.allowed);

  if (!hasPrimaryAllowed || !hasSecondaryAllowed || !hasReleaseStatusAllowed) {
    return { error: 'Each metadata profile section must include at least one allowed entry' };
  }

  return { value: parsed };
}

export function parseDeletePayload(body: unknown): { value: DeleteMetadataProfileRequest } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request body' };
  }

  const root = body as Record<string, unknown>;
  const layerResult = parseOperationLayer(root.layer);
  if ('error' in layerResult) {
    return { error: layerResult.error };
  }

  const name = typeof root.name === 'string' ? root.name.trim() : '';
  if (!name) {
    return { error: 'Profile name is required' };
  }

  return { value: { layer: layerResult.value, name } };
}

export function toDetail(current: CurrentMetadataProfile, updatedAt: string): LidarrMetadataProfileDetail {
  return {
    id: current.id,
    name: current.name,
    description: current.description,
    updated_at: updatedAt,
    primaryTypes: current.primaryAlbumTypes.map((entry) => ({
      type_id: entry.typeId,
      name: entry.name,
      allowed: entry.allowed,
    })),
    secondaryTypes: current.secondaryAlbumTypes.map((entry) => ({
      type_id: entry.typeId,
      name: entry.name,
      allowed: entry.allowed,
    })),
    releaseStatuses: current.releaseStatuses.map((entry) => ({
      status_id: entry.statusId,
      name: entry.name,
      allowed: entry.allowed,
    })),
  };
}
