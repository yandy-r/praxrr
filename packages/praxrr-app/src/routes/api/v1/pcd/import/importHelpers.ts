import type { BundleImportReport } from '#pcd/bundles/index.ts';
import { ValidationError } from '#pcd/index.ts';
import { ENTITY_TYPES, getLidarrMediaManagementPortableEntry, type EntityType } from '#shared/pcd/portable.ts';

export const VALID_ENTITY_TYPES: ReadonlySet<string> = new Set(ENTITY_TYPES);

// Fixed 5xx messages: raw import errors can embed SQL, file paths or compile output, so detail
// stays in the server log and the client gets a stable `code` instead.
export const IMPORT_FAILED_MESSAGE = 'Import failed. Check the server logs for details.';
export const IMPORT_ROLLBACK_INCOMPLETE_MESSAGE =
  'Import failed and the rollback did not complete; the database may be disabled or partially imported. Check the database state and the server logs.';
export const BUNDLE_IMPORT_FAILED_MESSAGE = 'Bundle import failed. Check the server logs for details.';
export const BUNDLE_IMPORT_ROLLED_BACK_MESSAGE =
  'Bundle import failed and was rolled back; nothing was written. Check the server logs for details.';
export const BUNDLE_IMPORT_INCOMPLETE_MESSAGE =
  'Bundle import failed and the rollback did not complete. Check the server logs for details.';
export const BUNDLE_ENTITY_FAILED_REASON = 'Import failed for this entity. Check the server logs for details.';

/**
 * A mid-apply failure report carries the raw exception text as each failed entity's reason; keep
 * which entities failed but replace the reason with a fixed one (the raw cause is already logged).
 */
export function redactFailedBundleReport(report: BundleImportReport): BundleImportReport {
  return {
    ...report,
    errors: report.errors.map((entry) => ({ ...entry, error: BUNDLE_ENTITY_FAILED_REASON })),
    outcomes: report.outcomes.map((outcome) =>
      outcome.error === undefined ? outcome : { ...outcome, error: BUNDLE_ENTITY_FAILED_REASON }
    ),
  };
}

/** Concatenate streamed body chunks into one Uint8Array of exactly `length` bytes. */
export function concatChunks(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function validateLidarrPayload(entityType: EntityType, data: Record<string, unknown>): string | null {
  if (entityType === 'lidarr_metadata_profile') {
    const requiredFields = ['name', 'description', 'primaryTypes', 'secondaryTypes', 'releaseStatuses'];
    const missingRequiredFields = requiredFields.filter((field) => !Object.hasOwn(data, field));
    if (missingRequiredFields.length > 0) {
      return `Unsupported payload for lidarr_metadata_profile: missing required fields: ${missingRequiredFields.join(', ')}`;
    }

    const unsupportedFields = Object.keys(data)
      .filter((field) => !requiredFields.includes(field))
      .sort((a, b) => a.localeCompare(b));
    if (unsupportedFields.length > 0) {
      return `Unsupported payload for lidarr_metadata_profile: unsupported fields: ${unsupportedFields.join(', ')}`;
    }
  }

  const matrixEntry = getLidarrMediaManagementPortableEntry(entityType);
  if (!matrixEntry) {
    return null;
  }

  const mixedFields = (matrixEntry.forbiddenFields ?? [])
    .filter((field) => Object.hasOwn(data, field))
    .sort((a, b) => a.localeCompare(b));
  if (mixedFields.length > 0) {
    return `Mixed payload for ${entityType}: unsupported fields from another model: ${mixedFields.join(', ')}`;
  }

  const missingRequiredFields = matrixEntry.requiredFields.filter((field) => !Object.hasOwn(data, field));
  if (missingRequiredFields.length > 0) {
    return `Unsupported payload for ${entityType}: missing required fields: ${missingRequiredFields.join(', ')}`;
  }

  const allowedFields = new Set(matrixEntry.requiredFields);
  const unsupportedFields = Object.keys(data)
    .filter((field) => !allowedFields.has(field))
    .sort((a, b) => a.localeCompare(b));
  if (unsupportedFields.length > 0) {
    return `Unsupported payload for ${entityType}: unsupported fields: ${unsupportedFields.join(', ')}`;
  }

  return null;
}

export function isValidationError(error: unknown): boolean {
  if (error instanceof ValidationError) return true;
  const message = getErrorMessage(error).toLowerCase();
  return (
    message.includes('already exists') ||
    message.includes('unsupported') ||
    message.includes('required') ||
    message.includes('invalid') ||
    message.includes('missing') ||
    message.includes('must') ||
    message.includes('cannot')
  );
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return 'Import failed';
}
