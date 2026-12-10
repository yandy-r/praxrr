/**
 * Quality Profile Transformer
 * Transforms PCD quality profile data to arr API format
 */

import type { ArrQualityProfileItem, ArrQualityProfilePayload, QualityProfileFormatItem } from '#arr/types.ts';
import { getAllQualities, getLanguageForProfile, mapQualityName, type SyncArrType } from '../mappings.ts';
import type { PcdQualityProfile } from './transformerTypes.ts';

export type { PcdQualityProfile, QualityProfileComparableInput } from './transformerTypes.ts';
export { normalizeQualityProfileForPreview } from './transformerPreview.ts';
export {
  fetchQualityProfileFromPcd,
  getQualityApiMappings,
  getReferencedCustomFormatNames,
} from './transformerFetch.ts';

/**
 * Convert PCD group ID to arr group ID
 * PCD uses sequential IDs, arr expects 1000+offset for groups
 */
function convertGroupId(_groupId: number, index: number): number {
  return 1000 + index + 1;
}

/**
 * Transform a PCD quality profile to arr API format
 *
 * @param pcdFormatIdMap - Maps PCD CF names (unsuffixed) → arr IDs for this database's CFs.
 *                         Used to resolve explicit CF scores from the profile.
 * @param allFormatIdMap - Maps all CF names currently in the arr → arr IDs (includes all databases).
 *                         Used to include every CF with score 0 (arr validation requirement).
 */
export function transformQualityProfile(
  profile: PcdQualityProfile,
  arrType: SyncArrType,
  qualityApiMappings: Map<string, string>,
  pcdFormatIdMap: Map<string, number>,
  allFormatIdMap: Map<string, number>
): ArrQualityProfilePayload {
  const allQualities = getAllQualities(arrType);

  const items: ArrQualityProfileItem[] = [];
  const usedQualityNames = new Set<string>();
  const qualityIdsInGroups = new Set<number>();
  let cutoffId: number | undefined;
  let groupIndex = 0;

  // First pass: identify qualities in groups
  for (const item of profile.qualities) {
    if (item.type === 'group' && item.members) {
      for (const member of item.members) {
        const apiName = qualityApiMappings.get(member.name.toLowerCase()) ?? mapQualityName(member.name, arrType);
        const quality = allQualities[apiName];
        if (quality) {
          qualityIdsInGroups.add(quality.id);
        }
      }
    }
  }

  // Second pass: build items
  for (const item of profile.qualities) {
    if (item.type === 'group') {
      const groupId = convertGroupId(item.referenceId, groupIndex++);

      const groupItem: ArrQualityProfileItem = {
        id: groupId,
        name: item.name,
        items: [],
        allowed: item.enabled,
      };

      if (item.members) {
        for (const member of item.members) {
          const apiName = qualityApiMappings.get(member.name.toLowerCase()) ?? mapQualityName(member.name, arrType);
          const quality = allQualities[apiName];

          if (quality) {
            groupItem.items.push({
              quality: { ...quality },
              items: [],
              allowed: true,
            });
            usedQualityNames.add(apiName.toUpperCase());
          }
        }
      }

      if (groupItem.items.length > 0) {
        items.push(groupItem);
      }

      if (item.upgradeUntil) {
        cutoffId = groupId;
      }
    } else {
      // Single quality
      const apiName = qualityApiMappings.get(item.name.toLowerCase()) ?? mapQualityName(item.name, arrType);
      const quality = allQualities[apiName];

      if (quality) {
        items.push({
          quality: { ...quality },
          items: [],
          allowed: item.enabled,
        });
        usedQualityNames.add(apiName.toUpperCase());

        if (item.upgradeUntil) {
          cutoffId = quality.id;
        }
      }
    }
  }

  for (const [qualityName, quality] of Object.entries(allQualities)) {
    if (!usedQualityNames.has(qualityName.toUpperCase()) && !qualityIdsInGroups.has(quality.id)) {
      items.push({
        quality: { ...quality },
        items: [],
        allowed: false,
      });
    }
  }

  // Reverse items to match arr expected order
  items.reverse();

  // Build language config (Radarr only - Sonarr uses custom formats for language filtering)
  const language = arrType === 'radarr' ? getLanguageForProfile(profile.language?.name ?? 'any', arrType) : undefined;

  const formatItems: QualityProfileFormatItem[] = [];
  const processedFormatIds = new Set<number>();

  // Add explicit scores from profile (resolve via PCD names → arr IDs)
  for (const cf of profile.customFormats) {
    const formatId = pcdFormatIdMap.get(cf.formatName);
    if (formatId !== undefined) {
      formatItems.push({
        format: formatId,
        name: cf.formatName,
        score: cf.score,
      });
      processedFormatIds.add(formatId);
    }
  }

  // Add all other formats with score 0 (arr validation requirement — every CF must be listed)
  for (const [formatName, formatId] of allFormatIdMap) {
    if (!processedFormatIds.has(formatId)) {
      formatItems.push({
        format: formatId,
        name: formatName,
        score: 0,
      });
      processedFormatIds.add(formatId);
    }
  }

  return {
    name: profile.name,
    items,
    ...(language && { language }), // Only include for Radarr
    upgradeAllowed: profile.upgradesAllowed,
    cutoff: cutoffId ?? items[items.length - 1]?.quality?.id ?? 0,
    minFormatScore: profile.minimumCustomFormatScore,
    cutoffFormatScore: profile.upgradeUntilScore,
    minUpgradeFormatScore: Math.max(1, profile.upgradeScoreIncrement),
    formatItems,
  };
}

/**
 * Apply quality profile transform and append namespace suffix in one call.
 */
export function transformQualityProfileWithSuffix(
  profile: PcdQualityProfile,
  arrType: SyncArrType,
  qualityMappings: Map<string, string>,
  pcdFormatIdMap: Map<string, number>,
  allFormatIdMap: Map<string, number>,
  suffix: string
): ArrQualityProfilePayload {
  const arrProfile = transformQualityProfile(profile, arrType, qualityMappings, pcdFormatIdMap, allFormatIdMap);
  arrProfile.name = profile.name + suffix;
  return arrProfile;
}
