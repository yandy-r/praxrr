/**
 * Sync Arr type aliases shared by the Arr API mapping modules.
 */

import type { ArrType } from '#shared/pcd/types.ts';

// Sync runtime supports all concrete Arr instance types.
export type SyncArrType = Exclude<ArrType, 'all'>;

export type MappedSyncArrType = SyncArrType;

export function requireMappedSyncArrType(arrType: SyncArrType): MappedSyncArrType {
  return arrType;
}
