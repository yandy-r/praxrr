/**
 * Arr API mappings
 * Constants for transforming PCD data to arr API format
 * Based on Radarr/Sonarr/Lidarr API specifications
 */

export type { SyncArrType } from './mappingArrType.ts';
export {
  getUnsupportedMediaManagementSubsectionReason,
  getUnsupportedSyncSectionReason,
  isMediaManagementSubsectionSupported,
  isSyncSectionSupported,
  type MediaManagementSubsection,
  resolveSyncSectionAvailability,
  SYNC_SECTION_ORDER,
} from './syncSectionSupport.ts';
export {
  getIndexerFlag,
  getQualityModifier,
  getReleaseType,
  getResolution,
  getSource,
  INDEXER_FLAGS,
} from './conditionMappings.ts';
export { getAllQualities, getQuality, mapQualityName, QUALITIES, type QualityDefinition } from './qualityMappings.ts';
export {
  getLanguage,
  getLanguageForProfile,
  getLanguageNameById,
  getLanguagesWithSupport,
  getRadarrLanguages,
} from './languageMappings.ts';
