/**
 * Quality Profile preview normalization
 * Normalizes desired payloads and Arr GET quality profiles for deterministic preview diffing
 */

import type { ArrQualityProfileItem, QualityProfileFormatItem } from '#arr/types.ts';
import type { SyncArrType } from '../mappings.ts';
import type { QualityProfileComparableInput, QualityProfileComparablePayload } from './transformerTypes.ts';

/**
 * Project a quality object onto the fields the target Arr's GET actually returns, so
 * transformer-only quality metadata never diffs:
 * - Radarr GET adds `quality.modifier`, which the transformer never emits (Arr-owned metadata);
 *   it is stripped.
 * - Lidarr's `Quality` model is `{ id, name }` only (Lidarr `NzbDrone.Core.Qualities.Quality`),
 *   while the desired items copy `QUALITIES.lidarr` entries carrying `source`/`resolution`; it is
 *   projected to `{ id, name }`.
 * - Sonarr is left as-is, so any unexpected field still diffs.
 */
function normalizeQualityForPreview(
  quality: NonNullable<ArrQualityProfileItem['quality']>,
  arrType: SyncArrType
): NonNullable<ArrQualityProfileItem['quality']> {
  if (arrType === 'lidarr') {
    return { id: quality.id, name: quality.name };
  }
  if (arrType === 'radarr' && 'modifier' in quality) {
    const { modifier: _modifier, ...rest } = quality as typeof quality & { modifier?: unknown };
    return rest;
  }
  return quality;
}

/**
 * Sonarr v5 (`develop`) `QualityProfileQualityItemResource` carries per-item `minSize` /
 * `maxSize` / `preferredSize` (`double?`, Sonarr "Quality limits are part of Quality Profile");
 * Sonarr also copies quality-definition sizes into every profile item on definition update. The
 * transformer never emits them — Praxrr manages sizes via quality definitions only — so they would
 * otherwise diff forever. Radarr and Lidarr item resources have no such fields, so they are left
 * untouched there and any unexpected field still diffs.
 */
const SONARR_ITEM_SIZE_FIELDS = ['minSize', 'maxSize', 'preferredSize'] as const;

function normalizeQualityItemForPreview(item: ArrQualityProfileItem, arrType: SyncArrType): ArrQualityProfileItem {
  const children = Array.isArray(item.items) ? item.items : [];
  const quality = item.quality ? normalizeQualityForPreview(item.quality, arrType) : item.quality;
  const normalized: ArrQualityProfileItem = {
    ...item,
    ...(quality && { quality }),
    items: children.map((child) => normalizeQualityItemForPreview(child, arrType)),
  };
  if (arrType === 'sonarr') {
    const record = normalized as unknown as Record<string, unknown>;
    for (const field of SONARR_ITEM_SIZE_FIELDS) delete record[field];
  }
  return normalized;
}

/**
 * Normalize a desired payload or an Arr GET quality profile for deterministic preview diffing.
 *
 * `formatItems` compare by `format` id and `score` only: desired explicit scores carry the bare PCD
 * CF name while Arr reports the namespaced Arr name, and Arr resolves format items by id (the name
 * is ignored on write). Score changes and added/removed formats stay detectable through the
 * `formatItems` key strategy.
 *
 * Lidarr's quality profile resource has no `minUpgradeFormatScore` (Lidarr
 * `QualityProfileResource`), so it is never compared for Lidarr: the desired value is never
 * persisted and would otherwise diff forever whenever the PCD increment is above 1.
 */
export function normalizeQualityProfileForPreview(
  profile: QualityProfileComparableInput,
  arrType: SyncArrType
): QualityProfileComparablePayload {
  const items = Array.isArray(profile.items) ? (profile.items as ArrQualityProfileItem[]) : [];
  const formatItems = Array.isArray(profile.formatItems) ? (profile.formatItems as QualityProfileFormatItem[]) : [];
  return {
    name: profile.name ?? '',
    items: items.map((item) => normalizeQualityItemForPreview(item, arrType)),
    language: profile.language,
    upgradeAllowed: profile.upgradeAllowed ?? false,
    cutoff: profile.cutoff ?? 0,
    minFormatScore: profile.minFormatScore ?? 0,
    cutoffFormatScore: profile.cutoffFormatScore ?? 0,
    ...(arrType !== 'lidarr' && {
      minUpgradeFormatScore:
        profile.minUpgradeFormatScore && profile.minUpgradeFormatScore > 0 ? profile.minUpgradeFormatScore : 1,
    }),
    formatItems: formatItems.map((item) => ({ format: item.format, score: item.score })),
  };
}
