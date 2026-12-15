import { fail } from '@sveltejs/kit';
import { internalActionFailure } from '#http/actionFailure.ts';
import {
  QUALITY_DEFINITION_UNMAPPED_ERROR_PREFIX,
  type QualityDefinitionsBadRequestCode,
  type QualityDefinitionsBadRequestError,
} from '#pcd/entities/mediaManagement/quality-definitions/create.ts';

function isQualityDefinitionsBadRequestError(value: unknown): value is QualityDefinitionsBadRequestError {
  return (
    value instanceof Error &&
    'status' in value &&
    (value as { status?: unknown }).status === 400 &&
    'code' in value &&
    typeof (value as { code?: unknown }).code === 'string'
  );
}

function isUnmappedQualityError(message: string): boolean {
  return (
    message.startsWith(QUALITY_DEFINITION_UNMAPPED_ERROR_PREFIX) ||
    message.toLowerCase().includes('unsupported quality')
  );
}

function getQualityDefinitionsBadRequestCode(message: string): QualityDefinitionsBadRequestCode | null {
  if (isUnmappedQualityError(message)) {
    return 'quality_definitions_unmapped';
  }

  if (message.toLowerCase().includes('duplicate quality')) {
    return 'quality_definitions_duplicate_qualities';
  }

  if (message.includes('already exists') || message.toLowerCase().includes('duplicate')) {
    return 'quality_definitions_duplicate_name';
  }

  return null;
}

/**
 * Map a quality-definitions domain error to a 400 with its message and code. Anything else is
 * logged and returned as a 500 with the fixed `fallbackMessage`, so raw exception text never
 * reaches the client.
 */
export async function failWithDomainError(errorValue: unknown, fallbackMessage: string, source: string) {
  const message = errorValue instanceof Error ? errorValue.message : fallbackMessage;
  const code = isQualityDefinitionsBadRequestError(errorValue)
    ? errorValue.code
    : getQualityDefinitionsBadRequestCode(message);

  if (code) {
    return fail(400, {
      status: 400,
      message,
      error: message,
      code,
    });
  }

  return internalActionFailure(errorValue, { message: fallbackMessage, source });
}
