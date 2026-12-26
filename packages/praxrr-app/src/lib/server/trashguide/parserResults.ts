import {
  TRASHGUIDE_SUPPORTED_ARR_TYPES,
  type TrashGuideParseStatus,
  type TrashGuideParsedEntity,
  type TrashGuideSupportedArrType,
  TrashGuideParserError,
  isTrashGuideSupportedArrType,
} from './types.ts';
import { isRecord } from '#shared/utils/isRecord.ts';

export function sortByIdentity(
  a: { readonly trash_id: string; readonly file_path: string },
  b: { readonly trash_id: string; readonly file_path: string }
): number {
  if (a.trash_id !== b.trash_id) {
    return a.trash_id.localeCompare(b.trash_id);
  }
  return a.file_path.localeCompare(b.file_path);
}

export function assertNoIdentityCollisions(entities: readonly TrashGuideParsedEntity[]): void {
  const seen = new Map<string, { signature: string; filePath: string }>();

  for (const entity of entities) {
    const key = `${entity.arr_type}:${entity.entity_type}:${entity.trash_id}`;
    const signature = getCollisionSignature(entity);
    const existing = seen.get(key);

    if (!existing) {
      seen.set(key, {
        signature,
        filePath: entity.file_path,
      });
      continue;
    }

    if (existing.signature !== signature) {
      throw new Error(
        `TRaSH identity collision detected for ${entity.entity_type}:${entity.trash_id} in arr_type "${entity.arr_type}" between "${existing.filePath}" and "${entity.file_path}"`
      );
    }
  }
}

export function getCollisionSignature(entity: TrashGuideParsedEntity): string {
  const payload = sortUnknownDeep({
    ...entity,
    file_path: undefined,
  });
  return JSON.stringify(payload);
}

export function sortUnknownDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sortUnknownDeep(entry));
  }

  if (isRecord(value)) {
    const entries = Object.entries(value)
      .filter(([key]) => key !== 'file_path')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, sortUnknownDeep(entry)] as const);
    return Object.fromEntries(entries);
  }

  return value;
}

export function deriveStatus(parsedCount: number, issueCount: number): TrashGuideParseStatus {
  if (issueCount === 0) {
    return 'success';
  }
  if (parsedCount === 0) {
    return 'failed';
  }
  return 'partial';
}

export function toSupportedArrType(value: string): TrashGuideSupportedArrType {
  if (isTrashGuideSupportedArrType(value)) {
    return value;
  }
  throw new TrashGuideParserError(
    'unsupported_arr_type',
    `Unsupported TRaSH arr_type "${value}". Supported values: ${TRASHGUIDE_SUPPORTED_ARR_TYPES.join(', ')}`
  );
}

export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
