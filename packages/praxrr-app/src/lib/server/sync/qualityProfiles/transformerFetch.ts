/**
 * Quality Profile PCD fetch
 * Reads quality profiles, quality API mappings, and referenced custom formats from the PCD cache
 */

import type { PCDCache } from '#pcd/index.ts';
import type { SyncArrType } from '../mappings.ts';
import type { PcdCustomFormatScore, PcdLanguageConfig, PcdQualityItem, PcdQualityProfile } from './transformerTypes.ts';

/**
 * Fetch a quality profile from PCD cache with all related data
 */
export async function fetchQualityProfileFromPcd(
  cache: PCDCache,
  profileName: string,
  arrType: SyncArrType
): Promise<PcdQualityProfile | null> {
  const db = cache.kb;

  const profile = await db
    .selectFrom('quality_profiles')
    .select([
      'id',
      'name',
      'upgrades_allowed',
      'minimum_custom_format_score',
      'upgrade_until_score',
      'upgrade_score_increment',
    ])
    .where('name', '=', profileName)
    .executeTakeFirst();

  if (!profile) return null;

  const allQualities = await db.selectFrom('qualities').select(['id', 'name']).execute();

  const groups = await db
    .selectFrom('quality_groups')
    .select(['name'])
    .where('quality_profile_name', '=', profile.name)
    .execute();

  const groupMembers =
    groups.length > 0
      ? await db
          .selectFrom('quality_group_members')
          .innerJoin('qualities', 'qualities.name', 'quality_group_members.quality_name')
          .select([
            'quality_group_members.quality_group_name',
            'qualities.id as quality_id',
            'qualities.name as quality_name',
          ])
          .where('quality_group_members.quality_profile_name', '=', profile.name)
          .execute()
      : [];

  const groupsMap = new Map<string, { name: string; members: { id: number; name: string }[] }>();
  for (const group of groups) {
    groupsMap.set(group.name, { name: group.name, members: [] });
  }
  for (const member of groupMembers) {
    const group = groupsMap.get(member.quality_group_name);
    if (group) {
      group.members.push({ id: member.quality_id, name: member.quality_name });
    }
  }

  const orderedItems = await db
    .selectFrom('quality_profile_qualities')
    .select(['quality_name', 'quality_group_name', 'position', 'enabled', 'upgrade_until'])
    .where('quality_profile_name', '=', profile.name)
    .orderBy('position')
    .execute();

  const qualities: PcdQualityItem[] = orderedItems.map((item) => {
    const isGroup = item.quality_group_name !== null;
    const name = isGroup ? item.quality_group_name! : item.quality_name!;
    // Get ID from name for referenceId (used for cutoff)
    const referenceId = isGroup
      ? groups.findIndex((g) => g.name === name) + 1
      : (allQualities.find((q) => q.name === name)?.id ?? 0);

    const result: PcdQualityItem = {
      type: isGroup ? 'group' : 'quality',
      referenceId,
      name,
      position: item.position,
      enabled: item.enabled === 1,
      upgradeUntil: item.upgrade_until === 1,
    };

    if (isGroup) {
      result.members = groupsMap.get(name)?.members || [];
    }

    return result;
  });

  // Get language config (first one if exists)
  const languageRow = await db
    .selectFrom('quality_profile_languages as qpl')
    .innerJoin('languages as l', 'l.name', 'qpl.language_name')
    .select(['l.id as language_id', 'l.name as language_name', 'qpl.type'])
    .where('qpl.quality_profile_name', '=', profile.name)
    .executeTakeFirst();

  const language: PcdLanguageConfig | null = languageRow
    ? {
        id: languageRow.language_id,
        name: languageRow.language_name,
        type: languageRow.type as 'must' | 'only' | 'not' | 'simple',
      }
    : null;

  const cfScores = await db
    .selectFrom('quality_profile_custom_formats as qpcf')
    .innerJoin('custom_formats as cf', 'cf.name', 'qpcf.custom_format_name')
    .select(['cf.id as format_id', 'cf.name as format_name', 'qpcf.score'])
    .where('qpcf.quality_profile_name', '=', profile.name)
    .where((eb) => eb.or([eb('qpcf.arr_type', '=', arrType), eb('qpcf.arr_type', '=', 'all')]))
    .execute();

  // For "all" type entries, if there's also a specific arr_type entry, prefer the specific one
  const cfScoresMap = new Map<string, PcdCustomFormatScore>();
  for (const row of cfScores) {
    // Later entries (specific arr_type) will override earlier ones (all)
    cfScoresMap.set(row.format_name, {
      formatId: row.format_id,
      formatName: row.format_name,
      score: row.score,
    });
  }

  return {
    id: profile.id,
    name: profile.name,
    upgradesAllowed: profile.upgrades_allowed === 1,
    minimumCustomFormatScore: profile.minimum_custom_format_score,
    upgradeUntilScore: profile.upgrade_until_score,
    upgradeScoreIncrement: profile.upgrade_score_increment,
    qualities,
    language,
    customFormats: Array.from(cfScoresMap.values()),
  };
}

/**
 * Get quality API mappings from PCD cache
 * Returns a map of PCD quality name (lowercase) -> arr API name
 */
export async function getQualityApiMappings(cache: PCDCache, arrType: SyncArrType): Promise<Map<string, string>> {
  const rows = await cache.kb
    .selectFrom('quality_api_mappings as qam')
    .where('qam.arr_type', '=', arrType)
    .select(['qam.quality_name', 'qam.api_name'])
    .execute();

  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.quality_name.toLowerCase(), row.api_name);
  }
  return map;
}

/**
 * Get all custom format names referenced by a quality profile
 */
export async function getReferencedCustomFormatNames(
  cache: PCDCache,
  profileName: string,
  arrType: SyncArrType
): Promise<string[]> {
  const rows = await cache.kb
    .selectFrom('quality_profile_custom_formats')
    .select(['custom_format_name'])
    .where('quality_profile_name', '=', profileName)
    .where((eb) => eb.or([eb('arr_type', '=', arrType), eb('arr_type', '=', 'all')]))
    .execute();

  return [...new Set(rows.map((r) => r.custom_format_name))];
}
