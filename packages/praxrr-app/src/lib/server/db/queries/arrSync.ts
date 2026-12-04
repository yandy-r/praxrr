/**
 * Arr sync queries. The implementation is split by section into sibling arrSync*.ts modules;
 * this module keeps the public arrSyncQueries object and type exports.
 */

import { arrSyncConfigQueries } from './arrSyncConfigQueries.ts';
import { arrSyncStatusQueries } from './arrSyncStatusQueries.ts';

export {
  type SyncTrigger,
  type ProfileSelection,
  InvalidProfileSelectionError,
  normalizeProfileSelections,
  type SyncConfig,
  type QualityProfilesSyncData,
  type DelayProfilesSyncData,
  type MediaManagementSyncData,
  type MetadataProfilesSyncData,
  type SyncConfigStatus,
  type ReviewedSyncClaim,
} from './arrSyncTypes.ts';

export const arrSyncQueries = {
  ...arrSyncConfigQueries,
  ...arrSyncStatusQueries,
};
