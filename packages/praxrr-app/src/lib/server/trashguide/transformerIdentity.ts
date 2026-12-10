import type { TrashIdMappingEntityType, TrashIdMappingInput } from '#db/queries/trashIdMappings.ts';
import type {
  TrashGuideCustomFormatEntity,
  TrashGuideEntityType,
  TrashGuideParsedEntity,
  TrashGuideSupportedArrType,
} from './types.ts';
import { TrashGuideTransformError } from './transformerErrors.ts';
import type { TrashGuideTransformIdentity, UniqueEntityEntry } from './transformerTypes.ts';

const ENTITY_TYPE_ORDER: Record<TrashGuideEntityType, number> = {
  custom_format: 0,
  custom_format_group: 1,
  quality_profile: 2,
  quality_size: 3,
  naming: 4,
};

export function dedupeAndValidateEntities(
  entities: readonly TrashGuideParsedEntity[],
  arrType: TrashGuideSupportedArrType
): UniqueEntityEntry[] {
  const entriesByKey = new Map<string, UniqueEntityEntry>();

  for (const entity of entities) {
    if (entity.arr_type !== arrType) {
      throw new TrashGuideTransformError(
        'arr_type_mismatch',
        `Entity arr_type "${entity.arr_type}" does not match transform arr_type "${arrType}" for ${entity.entity_type}:${entity.trash_id}`
      );
    }

    const key = buildIdentityKey(entity.entity_type, entity.trash_id);
    const signature = getEntitySignature(entity);
    const existing = entriesByKey.get(key);
    if (!existing) {
      entriesByKey.set(key, { entity, signature });
      continue;
    }

    if (existing.signature !== signature) {
      throw new TrashGuideTransformError(
        'identity_collision',
        `TRaSH identity collision for ${entity.entity_type}:${entity.trash_id} in arr_type "${arrType}" between "${existing.entity.file_path}" and "${entity.file_path}"`
      );
    }
  }

  return [...entriesByKey.values()].sort((a, b) => compareByIdentity(a.entity, b.entity));
}

export function buildCustomFormatLookup(
  entries: readonly UniqueEntityEntry[]
): ReadonlyMap<string, TrashGuideCustomFormatEntity> {
  const customFormatsByTrashId = new Map<string, TrashGuideCustomFormatEntity>();
  for (const { entity } of entries) {
    if (entity.entity_type !== 'custom_format') {
      continue;
    }
    customFormatsByTrashId.set(entity.trash_id.toLowerCase(), entity);
  }
  return customFormatsByTrashId;
}

export function buildCustomFormatLookupByName(
  entries: readonly UniqueEntityEntry[]
): ReadonlyMap<string, readonly TrashGuideCustomFormatEntity[]> {
  const customFormatsByName = new Map<string, TrashGuideCustomFormatEntity[]>();
  for (const { entity } of entries) {
    if (entity.entity_type !== 'custom_format') {
      continue;
    }

    const key = entity.name.trim().toLowerCase();
    const existing = customFormatsByName.get(key);
    if (existing) {
      existing.push(entity);
      continue;
    }
    customFormatsByName.set(key, [entity]);
  }
  return customFormatsByName;
}

export function toMappingInput(
  sourceId: number,
  arrType: TrashGuideSupportedArrType,
  entity: TrashGuideParsedEntity
): TrashIdMappingInput {
  return {
    sourceId,
    arrType,
    entityType: toMappingEntityType(entity.entity_type),
    trashId: entity.trash_id,
    entityName: entity.name,
  };
}

function toMappingEntityType(entityType: TrashGuideEntityType): TrashIdMappingEntityType {
  if (
    entityType === 'custom_format' ||
    entityType === 'custom_format_group' ||
    entityType === 'quality_profile' ||
    entityType === 'quality_size' ||
    entityType === 'naming'
  ) {
    return entityType;
  }

  const exhaustiveCheck: never = entityType;
  throw new Error(`Unsupported TRaSH entity type: ${exhaustiveCheck}`);
}

export function buildIdentityKey(entityType: TrashIdMappingEntityType, trashId: string): string {
  return `${entityType}:${trashId}`;
}

export function compareMappings(a: TrashIdMappingInput, b: TrashIdMappingInput): number {
  if (a.entityType !== b.entityType) {
    return compareEntityTypes(a.entityType, b.entityType);
  }
  if (a.entityName !== b.entityName) {
    return a.entityName.localeCompare(b.entityName);
  }
  return a.trashId.localeCompare(b.trashId);
}

export function compareByIdentity(
  a: { identity: TrashGuideTransformIdentity } | TrashGuideParsedEntity,
  b: { identity: TrashGuideTransformIdentity } | TrashGuideParsedEntity
): number {
  const left = 'identity' in a ? a.identity : toIdentityComparable(a);
  const right = 'identity' in b ? b.identity : toIdentityComparable(b);

  if (left.entityType !== right.entityType) {
    return compareEntityTypes(left.entityType, right.entityType);
  }
  if (left.entityName !== right.entityName) {
    return left.entityName.localeCompare(right.entityName);
  }
  return left.trashId.localeCompare(right.trashId);
}

export function compareEntityTypes(
  a: TrashGuideEntityType | TrashIdMappingEntityType,
  b: TrashGuideEntityType | TrashIdMappingEntityType
): number {
  if (!isSortableEntityType(a) || !isSortableEntityType(b)) {
    const invalidTypes: string[] = [];
    if (!isSortableEntityType(a)) {
      invalidTypes.push(a);
    }
    if (!isSortableEntityType(b)) {
      invalidTypes.push(b);
    }
    throw new Error(`Unsupported TRaSH entity type for sorting: ${invalidTypes.join(', ')}`);
  }

  return ENTITY_TYPE_ORDER[a] - ENTITY_TYPE_ORDER[b];
}

function isSortableEntityType(value: string): value is TrashGuideEntityType {
  return Object.hasOwn(ENTITY_TYPE_ORDER, value);
}

function toIdentityComparable(entity: TrashGuideParsedEntity): TrashGuideTransformIdentity {
  return {
    sourceId: 0,
    arrType: entity.arr_type,
    entityType: entity.entity_type,
    trashId: entity.trash_id,
    entityName: entity.name,
  };
}

function getEntitySignature(entity: TrashGuideParsedEntity): string {
  const signaturePayload = deepSortValue({
    ...entity,
    file_path: undefined,
  });
  return JSON.stringify(signaturePayload);
}

function deepSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => deepSortValue(item));
  }

  if (value && typeof value === 'object') {
    const sortedEntries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== 'file_path')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, nested]) => [key, deepSortValue(nested)] as const);
    return Object.fromEntries(sortedEntries);
  }

  return value;
}
