import { trashGuideEntityCacheQueries } from '#db/queries/trashGuideEntityCache.ts';
import { trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import { trashIdMappingsQueries } from '#db/queries/trashIdMappings.ts';
import { parseCachedEntity } from '#lib/server/trashguide/displayTransform.ts';
import { discoverTrashGuideFiles } from '#lib/server/trashguide/fetcher.ts';
import { parseTrashGuideEntities } from '#lib/server/trashguide/parser.ts';
import { toConditionData } from '#lib/server/trashguide/transformers/customFormats.ts';
import type { TrashGuideSourceResponse } from '#lib/server/trashguide/managerTypes.ts';
import { cache } from '#cache/cache.ts';
import { logger } from '#logger/logger.ts';
import type {
  TrashGuideCfGroupEntity,
  TrashGuideCustomFormatEntity,
  TrashGuideCustomFormatSpecification,
} from '#lib/server/trashguide/types.ts';
import type { CustomFormatWithConditions } from '#shared/pcd/display.ts';
import type { ResolvedProfile, ResolvedTrashProfile, SimulateScoreRequest } from './types.ts';

const FALLBACK_CF_GROUPS_TTL = 600; // 10 minutes
export function groupIncludesProfile(group: TrashGuideCfGroupEntity, profile: ResolvedTrashProfile): boolean {
  const includeEntries = Object.entries(group.quality_profiles.include);
  return includeEntries.some(
    ([profileName, profileTrashId]) =>
      profileName === profile.trashName || profileTrashId.toLowerCase() === profile.entity.trash_id.toLowerCase()
  );
}
export function normalizeTrashScoreSet(value: string | null): string {
  const normalized = value?.trim() ?? '';
  return normalized.length > 0 ? normalized : 'default';
}
export function resolveTrashScoreFromCustomFormat(
  customFormat: TrashGuideCustomFormatEntity | null,
  scoreSet: string
): number | null {
  if (!customFormat) {
    return null;
  }

  const bySet = customFormat.scores[scoreSet];
  if (typeof bySet === 'number' && Number.isFinite(bySet)) {
    return bySet;
  }

  const fallback = customFormat.scores.default;
  if (typeof fallback === 'number' && Number.isFinite(fallback)) {
    return fallback;
  }

  return null;
}
export function normalizeCfKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9]/g, '');
}
async function loadFallbackCfGroups(
  sourceId: number,
  arrType: SimulateScoreRequest['arrType']
): Promise<TrashGuideCfGroupEntity[]> {
  const cacheKey = `simulate:cfgroups:${sourceId}`;
  const cached = cache.get<TrashGuideCfGroupEntity[]>(cacheKey);
  if (cached) {
    return cached;
  }

  let source;
  try {
    source = trashGuideSourcesQueries.getById(sourceId);
  } catch (err) {
    await logger.warn('TRaSH source lookup failed during score simulation', {
      source: 'SimulateScoreRoute',
      meta: {
        sourceId,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    return [];
  }

  if (!source || source.arr_type !== arrType) {
    cache.set(cacheKey, [], FALLBACK_CF_GROUPS_TTL);
    return [];
  }

  try {
    const discovery = await discoverTrashGuideFiles({
      local_path: source.local_path,
      arr_type: source.arr_type,
    });
    const parsed = await parseTrashGuideEntities({
      arr_type: source.arr_type,
      discovery,
    });
    const fallbackGroups = [...parsed.entities.custom_format_groups];
    cache.set(cacheKey, fallbackGroups, FALLBACK_CF_GROUPS_TTL);

    if (fallbackGroups.length > 0) {
      await logger.info('Loaded fallback TRaSH CF groups for score simulation', {
        source: 'SimulateScoreRoute',
        meta: {
          sourceId,
          arrType,
          groupCount: fallbackGroups.length,
        },
      });
    }

    return fallbackGroups;
  } catch (err) {
    await logger.warn('Failed to load fallback TRaSH CF groups for score simulation', {
      source: 'SimulateScoreRoute',
      meta: {
        sourceId,
        arrType,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    return [];
  }
}

export interface TrashSourceIndexes {
  trashCustomFormatsBySource: Map<number, Map<string, TrashGuideCustomFormatEntity>>;
  trashCustomFormatsByNameBySource: Map<number, Map<string, TrashGuideCustomFormatEntity[]>>;
  trashSourceIds: Set<number>;
  trashCfGroupsBySource: Map<number, TrashGuideCfGroupEntity[]>;
}

export async function buildTrashSourceIndexes(
  resolvedProfiles: ResolvedProfile[],
  arrType: SimulateScoreRequest['arrType']
): Promise<TrashSourceIndexes> {
  const trashCustomFormatsBySource = new Map<number, Map<string, TrashGuideCustomFormatEntity>>();
  const trashCustomFormatsByNameBySource = new Map<number, Map<string, TrashGuideCustomFormatEntity[]>>();
  const trashProfilesBySource = new Map<number, ResolvedTrashProfile[]>();
  const trashSourceIds = new Set<number>();
  for (const profile of resolvedProfiles) {
    if (profile.kind === 'trash') {
      trashSourceIds.add(profile.sourceId);
      const existing = trashProfilesBySource.get(profile.sourceId);
      if (existing) {
        existing.push(profile);
      } else {
        trashProfilesBySource.set(profile.sourceId, [profile]);
      }
    }
  }

  const trashCfGroupsBySource = new Map<number, TrashGuideCfGroupEntity[]>();

  for (const sourceId of trashSourceIds) {
    const byTrashId = new Map<string, TrashGuideCustomFormatEntity>();
    const byName = new Map<string, TrashGuideCustomFormatEntity[]>();
    const cachedCustomFormats = trashGuideEntityCacheQueries.getBySourceAndType(sourceId, 'custom_format');
    for (const cachedCustomFormat of cachedCustomFormats) {
      const parsedCustomFormat = parseCachedEntity(cachedCustomFormat, 'custom_format');
      if (!parsedCustomFormat) {
        continue;
      }

      byTrashId.set(parsedCustomFormat.trash_id.toLowerCase(), parsedCustomFormat);
      const nameKey = parsedCustomFormat.name.trim().toLowerCase();
      if (nameKey.length > 0) {
        const existing = byName.get(nameKey);
        if (existing) {
          existing.push(parsedCustomFormat);
        } else {
          byName.set(nameKey, [parsedCustomFormat]);
        }
      }
    }
    trashCustomFormatsBySource.set(sourceId, byTrashId);
    trashCustomFormatsByNameBySource.set(sourceId, byName);

    const cfGroups: TrashGuideCfGroupEntity[] = [];
    const cachedGroups = trashGuideEntityCacheQueries.getBySourceAndType(sourceId, 'custom_format_group');
    for (const cachedGroup of cachedGroups) {
      const parsedGroup = parseCachedEntity(cachedGroup, 'custom_format_group');
      if (parsedGroup) {
        cfGroups.push(parsedGroup);
      }
    }

    const sourceProfiles = trashProfilesBySource.get(sourceId) ?? [];
    const missingGroupCoverage = sourceProfiles.some(
      (profile) => !cfGroups.some((group) => groupIncludesProfile(group, profile))
    );

    if (cfGroups.length === 0 || missingGroupCoverage) {
      const fallbackGroups = await loadFallbackCfGroups(sourceId, arrType);
      if (fallbackGroups.length > 0) {
        const merged = new Map<string, TrashGuideCfGroupEntity>();
        for (const group of cfGroups) {
          merged.set(group.trash_id.toLowerCase(), group);
        }
        for (const group of fallbackGroups) {
          merged.set(group.trash_id.toLowerCase(), group);
        }
        cfGroups.length = 0;
        cfGroups.push(...merged.values());
      }
    }

    trashCfGroupsBySource.set(sourceId, cfGroups);
  }
  return { trashCustomFormatsBySource, trashCustomFormatsByNameBySource, trashSourceIds, trashCfGroupsBySource };
}

export function buildTrashMappingNamesBySource(
  trashSourceIds: Set<number>,
  sourceById: Map<number, TrashGuideSourceResponse>
): Map<number, Map<string, string>> {
  const trashMappingNamesBySource = new Map<number, Map<string, string>>();
  for (const sourceId of trashSourceIds) {
    const source = sourceById.get(sourceId);
    if (!source) {
      continue;
    }

    const rows = trashIdMappingsQueries.getBySource(sourceId, source.arrType);
    const byTrashId = new Map<string, string>();
    for (const row of rows) {
      if (row.entityType !== 'custom_format') {
        continue;
      }
      byTrashId.set(row.trashId.toLowerCase(), row.entityName);
    }
    trashMappingNamesBySource.set(sourceId, byTrashId);
  }
  return trashMappingNamesBySource;
}

export function populateTrashProfileScoring(
  resolvedProfiles: ResolvedProfile[],
  indexes: TrashSourceIndexes,
  trashMappingNamesBySource: Map<number, Map<string, string>>,
  trashScoreMapsByRequestKey: Map<string, Map<string, number>>,
  trashCustomFormatsByKeyBySource: Map<number, Map<string, CustomFormatWithConditions>>
): void {
  const { trashCustomFormatsBySource, trashCustomFormatsByNameBySource, trashCfGroupsBySource } = indexes;

  for (const profile of resolvedProfiles) {
    if (profile.kind !== 'trash') {
      continue;
    }

    const scoreByCfName = new Map<string, number>();
    const scoreByCfKey = new Map<string, number>();
    const scoreSet = normalizeTrashScoreSet(profile.entity.score_set);
    const customFormatsByTrashId = trashCustomFormatsBySource.get(profile.sourceId) ?? new Map();
    const customFormatsByName = trashCustomFormatsByNameBySource.get(profile.sourceId) ?? new Map();
    const mappedNamesByTrashId = trashMappingNamesBySource.get(profile.sourceId) ?? new Map();

    if (!trashCustomFormatsByKeyBySource.has(profile.sourceId)) {
      trashCustomFormatsByKeyBySource.set(profile.sourceId, new Map());
    }
    const trashCfsByKey = trashCustomFormatsByKeyBySource.get(profile.sourceId)!;

    for (const formatItem of profile.entity.format_items) {
      const statedName = formatItem.name.trim();
      if (statedName.length === 0) {
        continue;
      }

      let referencedCustomFormat: TrashGuideCustomFormatEntity | null = null;
      if (formatItem.custom_format_trash_id !== null) {
        referencedCustomFormat = customFormatsByTrashId.get(formatItem.custom_format_trash_id.toLowerCase()) ?? null;
      }
      if (!referencedCustomFormat) {
        const byName = customFormatsByName.get(statedName.toLowerCase()) ?? [];
        if (byName.length === 1) {
          referencedCustomFormat = byName[0];
        }
      }

      let score: number | null = formatItem.score;
      if (score === null) {
        score = resolveTrashScoreFromCustomFormat(referencedCustomFormat, scoreSet);
      }

      if (score === null || !Number.isFinite(score)) {
        score = 0;
      }

      scoreByCfName.set(statedName.toLowerCase(), score);
      scoreByCfKey.set(normalizeCfKey(statedName), score);
      if (referencedCustomFormat && referencedCustomFormat.name.trim().length > 0) {
        scoreByCfName.set(referencedCustomFormat.name.toLowerCase(), score);
        scoreByCfKey.set(normalizeCfKey(referencedCustomFormat.name), score);
      }

      if (formatItem.custom_format_trash_id !== null) {
        const mappedName = mappedNamesByTrashId.get(formatItem.custom_format_trash_id.toLowerCase());
        if (mappedName && mappedName.trim().length > 0) {
          scoreByCfName.set(mappedName.toLowerCase(), score);
          scoreByCfKey.set(normalizeCfKey(mappedName), score);
        }
      }

      if (referencedCustomFormat !== null) {
        const mappedName =
          formatItem.custom_format_trash_id !== null
            ? (mappedNamesByTrashId.get(formatItem.custom_format_trash_id.toLowerCase())?.trim() ?? '')
            : '';
        const displayName =
          mappedName.length > 0
            ? mappedName
            : referencedCustomFormat.name.trim().length > 0
              ? referencedCustomFormat.name
              : statedName;

        // Write into the source-scoped map, not the shared PCD map.
        trashCfsByKey.set(normalizeCfKey(displayName), {
          name: displayName,
          conditions: referencedCustomFormat.specifications.map((spec) =>
            toConditionData(referencedCustomFormat, spec)
          ),
        });
      }
    }

    const cfGroups = trashCfGroupsBySource.get(profile.sourceId) ?? [];
    for (const group of cfGroups) {
      const profileIncluded = groupIncludesProfile(group, profile);
      if (!profileIncluded) {
        continue;
      }

      for (const groupCf of group.custom_formats) {
        const cfKey = normalizeCfKey(groupCf.name);
        // format_items take precedence — skip if already resolved.
        if (trashCfsByKey.has(cfKey)) {
          continue;
        }

        const referencedCf = customFormatsByTrashId.get(groupCf.trash_id.toLowerCase()) ?? null;
        const score = resolveTrashScoreFromCustomFormat(referencedCf, scoreSet) ?? 0;

        const displayName = referencedCf?.name?.trim() || groupCf.name;
        scoreByCfName.set(displayName.toLowerCase(), score);
        scoreByCfKey.set(normalizeCfKey(displayName), score);

        if (referencedCf) {
          const cfEntity: TrashGuideCustomFormatEntity = referencedCf;
          trashCfsByKey.set(normalizeCfKey(displayName), {
            name: displayName,
            conditions: cfEntity.specifications.map((spec: TrashGuideCustomFormatSpecification) =>
              toConditionData(cfEntity, spec)
            ),
          });
        }
      }
    }

    for (const [key, value] of scoreByCfKey) {
      if (!scoreByCfName.has(key)) {
        scoreByCfName.set(key, value);
      }
    }

    trashScoreMapsByRequestKey.set(profile.requestKey, scoreByCfName);
  }
}
