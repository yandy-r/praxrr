import type {
  PortableCustomFormat,
  PortableQualityDefinitions,
  PortableQualityProfile,
  PortableRadarrNaming,
  PortableSonarrNaming,
} from '#shared/pcd/portable.ts';
import type { TrashIdMapping, TrashIdMappingInput, TrashIdMappingRename } from '#db/queries/trashIdMappings.ts';
import type {
  TrashGuideEntityType,
  TrashGuideParseResult,
  TrashGuideParsedEntity,
  TrashGuideSupportedArrType,
} from './types.ts';

export interface TrashGuideTransformInput {
  sourceId: number;
  arrType: TrashGuideSupportedArrType;
  parsed: TrashGuideParseResult;
  existingMappings?: readonly TrashIdMapping[];
}

export interface TrashGuideTransformIdentity {
  sourceId: number;
  arrType: TrashGuideSupportedArrType;
  entityType: TrashGuideEntityType;
  trashId: string;
  entityName: string;
}

export type TrashGuideTransformedOperation =
  | {
      identity: TrashGuideTransformIdentity;
      previousName: string | null;
      portableEntityType: 'custom_format';
      data: PortableCustomFormat;
    }
  | {
      identity: TrashGuideTransformIdentity;
      previousName: string | null;
      portableEntityType: 'quality_profile';
      data: PortableQualityProfile;
    }
  | {
      identity: TrashGuideTransformIdentity;
      previousName: string | null;
      portableEntityType: 'radarr_quality_definitions' | 'sonarr_quality_definitions';
      data: PortableQualityDefinitions;
    }
  | {
      identity: TrashGuideTransformIdentity;
      previousName: string | null;
      portableEntityType: 'radarr_naming';
      data: PortableRadarrNaming;
    }
  | {
      identity: TrashGuideTransformIdentity;
      previousName: string | null;
      portableEntityType: 'sonarr_naming';
      data: PortableSonarrNaming;
    };

export interface TrashGuideRemovedEntity {
  identity: TrashGuideTransformIdentity;
  reason: 'upstream_deleted';
}

export interface TrashGuideSkippedEntity {
  identity: TrashGuideTransformIdentity;
  reason: 'unsupported_entity_type';
}

export interface TrashGuideTransformResult {
  activeOperations: readonly TrashGuideTransformedOperation[];
  removedEntities: readonly TrashGuideRemovedEntity[];
  renamedEntities: readonly TrashIdMappingRename[];
  skippedEntities: readonly TrashGuideSkippedEntity[];
  mappingWrites: readonly TrashIdMappingInput[];
}

export interface UniqueEntityEntry {
  entity: TrashGuideParsedEntity;
  signature: string;
}
