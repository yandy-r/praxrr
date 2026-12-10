import { parseUTC } from '#shared/utils/dates.ts';
import type { components } from '#api/v1.d.ts';
import type { PageData } from './$types';

export type OverrideEntity = PageData['entities'][number];
export type EntityRef = components['schemas']['PcdOverrideEntityRef'];

export const ENTITY_TYPE_LABELS: Record<OverrideEntity['entityType'], string> = {
  delayProfile: 'Delay Profile',
  regularExpression: 'Regular Expression',
  customFormat: 'Custom Format',
  qualityProfile: 'Quality Profile',
  naming: 'Naming',
  mediaSettings: 'Media Settings',
  qualityDefinitions: 'Quality Definitions',
  lidarrMetadataProfile: 'Metadata Profile',
};

export const KIND_META: Record<OverrideEntity['kind'], { label: string; variant: 'success' | 'danger' | 'warning' }> = {
  created: { label: 'Created', variant: 'success' },
  deleted: { label: 'Deleted', variant: 'danger' },
  modified: { label: 'Modified', variant: 'warning' },
};

export function entityKey(entity: EntityRef): string {
  return `${entity.entityType}|${entity.arrType ?? ''}|${entity.name}`;
}

export function arrVariant(arrType: string): 'radarr' | 'sonarr' | 'lidarr' | 'neutral' {
  return arrType === 'radarr' || arrType === 'sonarr' || arrType === 'lidarr' ? arrType : 'neutral';
}

export function formatWhen(iso: string): string {
  const parsed = parseUTC(iso);
  return !parsed || Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString();
}

export function lastChange(entity: OverrideEntity): string {
  return entity.ops.length > 0 ? entity.ops[entity.ops.length - 1].createdAt : '';
}

export type RevertTarget = {
  entity: OverrideEntity;
  opIds: number[] | null;
  cascadeGroup: boolean;
};
