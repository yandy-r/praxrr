import type { components } from '#api/v1.d.ts';

export type EntityRef = components['schemas']['PcdOverrideEntityRef'];
export type OverrideKind = components['schemas']['PcdOverrideEntity']['kind'];

/** What the revert confirmation is about: one entity, all or some of its ops, alone or with its group. */
export interface RevertTarget {
  entity: EntityRef & { kind: OverrideKind };
  opIds: number[] | null;
  cascadeGroup: boolean;
}

export const ENTITY_TYPE_LABELS: Record<EntityRef['entityType'], string> = {
  delayProfile: 'Delay Profile',
  regularExpression: 'Regular Expression',
  customFormat: 'Custom Format',
  qualityProfile: 'Quality Profile',
  naming: 'Naming',
  mediaSettings: 'Media Settings',
  qualityDefinitions: 'Quality Definitions',
  lidarrMetadataProfile: 'Metadata Profile',
};

export function entityKey(entity: EntityRef): string {
  return `${entity.entityType}|${entity.arrType ?? ''}|${entity.name}`;
}

/** An edit page's local override, with the URL to load once it is reverted. */
export interface EditPageRevert extends EntityRef {
  kind: OverrideKind;
  afterRevertHref: string;
}
