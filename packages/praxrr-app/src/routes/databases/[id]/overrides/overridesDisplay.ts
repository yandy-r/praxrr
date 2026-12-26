import type { PageData } from './$types';

export type OverrideEntity = PageData['entities'][number];

export const KIND_META: Record<OverrideEntity['kind'], { label: string; variant: 'success' | 'danger' | 'warning' }> = {
  created: { label: 'Created', variant: 'success' },
  deleted: { label: 'Deleted', variant: 'danger' },
  modified: { label: 'Modified', variant: 'warning' },
};

export function arrVariant(arrType: string): 'radarr' | 'sonarr' | 'lidarr' | 'neutral' {
  return arrType === 'radarr' || arrType === 'sonarr' || arrType === 'lidarr' ? arrType : 'neutral';
}

export function lastChange(entity: OverrideEntity): string {
  return entity.ops.length > 0 ? entity.ops[entity.ops.length - 1].createdAt : '';
}
