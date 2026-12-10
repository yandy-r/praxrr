import type { TrashIdMapping, TrashIdMappingRename } from '#db/queries/trashIdMappings.ts';
import type { TrashGuideEntityType } from './types.ts';
import {
  type TrashGuideQualityProfileTransformContext,
  toPortableQualityDefinitions,
  toPortableQualityProfile,
} from './transformers/qualityProfiles.ts';
import { toPortableNaming } from './transformers/mediaManagement.ts';
import { toPortableCustomFormat } from './transformers/customFormats.ts';
import { TrashGuideTransformError } from './transformerErrors.ts';
import type {
  TrashGuideRemovedEntity,
  TrashGuideSkippedEntity,
  TrashGuideTransformIdentity,
  TrashGuideTransformInput,
  TrashGuideTransformResult,
  TrashGuideTransformedOperation,
} from './transformerTypes.ts';
import {
  buildCustomFormatLookup,
  buildCustomFormatLookupByName,
  buildIdentityKey,
  compareByIdentity,
  compareEntityTypes,
  compareMappings,
  dedupeAndValidateEntities,
  toMappingInput,
} from './transformerIdentity.ts';

export { TrashGuideTransformError } from './transformerErrors.ts';
export type { TrashGuideTransformResult } from './transformerTypes.ts';

const TRANSFORMABLE_ENTITY_TYPES: ReadonlySet<TrashGuideEntityType> = new Set<TrashGuideEntityType>([
  'custom_format',
  'custom_format_group',
  'quality_profile',
  'quality_size',
  'naming',
]);

export function transformTrashGuideEntities(input: TrashGuideTransformInput): TrashGuideTransformResult {
  if (input.parsed.arr_type !== input.arrType) {
    throw new TrashGuideTransformError(
      'arr_type_mismatch',
      `Transformer arr_type "${input.arrType}" does not match parsed arr_type "${input.parsed.arr_type}"`
    );
  }

  const existing = (input.existingMappings ?? []).filter(
    (row) => row.sourceId === input.sourceId && row.arrType === input.arrType
  );
  const existingByKey = new Map<string, TrashIdMapping>();
  for (const row of existing) {
    existingByKey.set(buildIdentityKey(row.entityType, row.trashId), row);
  }

  const uniqueEntries = dedupeAndValidateEntities(input.parsed.ordered_entities, input.arrType);
  const customFormatsByTrashId = buildCustomFormatLookup(uniqueEntries);
  const customFormatsByName = buildCustomFormatLookupByName(uniqueEntries);
  const qualityProfileContext: TrashGuideQualityProfileTransformContext = {
    arrType: input.arrType,
    customFormatsByTrashId,
    customFormatsByName,
  };

  const mappingWrites = uniqueEntries
    .map((entry) => toMappingInput(input.sourceId, input.arrType, entry.entity))
    .sort(compareMappings);
  const mappingKeys = new Set(mappingWrites.map((row) => buildIdentityKey(row.entityType, row.trashId)));

  const renamedEntities = mappingWrites
    .flatMap((row) => {
      const key = buildIdentityKey(row.entityType, row.trashId);
      const prev = existingByKey.get(key);
      if (!prev || prev.entityName === row.entityName) {
        return [];
      }

      return [
        {
          sourceId: row.sourceId,
          arrType: row.arrType,
          entityType: row.entityType,
          trashId: row.trashId,
          previousName: prev.entityName,
          nextName: row.entityName,
        } satisfies TrashIdMappingRename,
      ];
    })
    .sort((a, b) => {
      if (a.entityType !== b.entityType) {
        return compareEntityTypes(a.entityType, b.entityType);
      }
      return a.trashId.localeCompare(b.trashId);
    });

  const removedEntities = existing
    .filter((row) => !mappingKeys.has(buildIdentityKey(row.entityType, row.trashId)))
    .map(
      (row) =>
        ({
          identity: {
            sourceId: row.sourceId,
            arrType: row.arrType,
            entityType: row.entityType,
            trashId: row.trashId,
            entityName: row.entityName,
          },
          reason: 'upstream_deleted',
        }) satisfies TrashGuideRemovedEntity
    )
    .sort(compareByIdentity);

  const activeOperations: TrashGuideTransformedOperation[] = [];
  const skippedEntities: TrashGuideSkippedEntity[] = [];

  for (const { entity } of uniqueEntries) {
    const identity: TrashGuideTransformIdentity = {
      sourceId: input.sourceId,
      arrType: input.arrType,
      entityType: entity.entity_type,
      trashId: entity.trash_id,
      entityName: entity.name,
    };

    if (!TRANSFORMABLE_ENTITY_TYPES.has(entity.entity_type)) {
      skippedEntities.push({
        identity,
        reason: 'unsupported_entity_type',
      });
      continue;
    }

    const previous = existingByKey.get(buildIdentityKey(entity.entity_type, entity.trash_id));

    try {
      switch (entity.entity_type) {
        case 'custom_format':
          activeOperations.push({
            identity,
            previousName: previous?.entityName ?? null,
            portableEntityType: 'custom_format',
            data: toPortableCustomFormat(entity),
          });
          break;
        case 'custom_format_group':
          // CF groups are metadata-only entities used by the score simulator.
          // They don't produce portable operations but are cached for runtime use.
          break;
        case 'quality_profile':
          activeOperations.push({
            identity,
            previousName: previous?.entityName ?? null,
            portableEntityType: 'quality_profile',
            data: toPortableQualityProfile(entity, qualityProfileContext),
          });
          break;
        case 'quality_size': {
          const transformed = toPortableQualityDefinitions(entity, input.arrType);
          activeOperations.push({
            identity,
            previousName: previous?.entityName ?? null,
            portableEntityType: transformed.portableEntityType,
            data: transformed.data,
          });
          break;
        }
        case 'naming': {
          const transformed = toPortableNaming(entity, input.arrType);
          if (transformed.portableEntityType === 'radarr_naming') {
            activeOperations.push({
              identity,
              previousName: previous?.entityName ?? null,
              portableEntityType: 'radarr_naming',
              data: transformed.data,
            });
          } else {
            activeOperations.push({
              identity,
              previousName: previous?.entityName ?? null,
              portableEntityType: 'sonarr_naming',
              data: transformed.data,
            });
          }
          break;
        }
        default: {
          const exhaustiveCheck: never = entity;
          throw new Error(`Unsupported transform mapping for entity "${JSON.stringify(exhaustiveCheck)}"`);
        }
      }
    } catch (error) {
      if (error instanceof TrashGuideTransformError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : `Unknown transformer failure: ${String(error)}`;
      throw new TrashGuideTransformError('ambiguous_mapping', message, { cause: error });
    }
  }

  activeOperations.sort((a, b) => compareByIdentity(a, b));
  skippedEntities.sort(compareByIdentity);

  return {
    activeOperations,
    removedEntities,
    renamedEntities,
    skippedEntities,
    mappingWrites,
  };
}
