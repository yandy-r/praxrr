/**
 * Custom format condition read queries for test evaluation and sync
 */

import type { PCDCache } from '#pcd/index.ts';
import type { ConditionData, ConditionListItem, CustomFormatWithConditions } from '#shared/pcd/display.ts';

type Kb = PCDCache['kb'];

/** Restricts detail queries to one format's conditions; omitted means every format. */
interface ConditionScope {
  formatName: string;
  conditionNames: string[];
}

interface ConditionRow {
  custom_format_name: string;
  name: string;
  type: string;
  arr_type: string;
  negate: number;
  required: number;
}

interface DetailRow {
  custom_format_name: string;
  condition_name: string;
}

type ConditionDetails = Pick<
  ConditionData,
  | 'patterns'
  | 'languages'
  | 'sources'
  | 'resolutions'
  | 'qualityModifiers'
  | 'releaseTypes'
  | 'indexerFlags'
  | 'size'
  | 'years'
>;

/** Composite lookup key for a condition; the separator cannot appear in entity names. */
function conditionKey(formatName: string, conditionName: string): string {
  return `${formatName}\u0000${conditionName}`;
}

function groupRows<R extends DetailRow, V>(rows: R[], value: (row: R) => V): Map<string, V[]> {
  const map = new Map<string, V[]>();
  for (const row of rows) {
    const key = conditionKey(row.custom_format_name, row.condition_name);
    const list = map.get(key);
    if (list) list.push(value(row));
    else map.set(key, [value(row)]);
  }
  return map;
}

function indexRows<R extends DetailRow, V>(rows: R[], value: (row: R) => V): Map<string, V> {
  const map = new Map<string, V>();
  for (const row of rows) {
    map.set(conditionKey(row.custom_format_name, row.condition_name), value(row));
  }
  return map;
}

/**
 * Fetch every condition detail table, scoped to one format when `scope` is given.
 * A new condition type is added here and in `buildConditionDetailLookup` only.
 */
async function fetchConditionDetails(db: Kb, scope?: ConditionScope) {
  const [patterns, languages, sources, resolutions, qualityModifiers, releaseTypes, indexerFlags, sizes, years] =
    await Promise.all([
      db
        .selectFrom('condition_patterns as cp')
        .innerJoin('regular_expressions as re', 're.name', 'cp.regular_expression_name')
        .select(['cp.custom_format_name', 'cp.condition_name', 're.name', 're.pattern'])
        .$if(scope !== undefined, (qb) =>
          qb
            .where('cp.custom_format_name', '=', scope!.formatName)
            .where('cp.condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_languages as cl')
        .innerJoin('languages as l', 'l.name', 'cl.language_name')
        .select(['cl.custom_format_name', 'cl.condition_name', 'l.name', 'cl.except_language'])
        .$if(scope !== undefined, (qb) =>
          qb
            .where('cl.custom_format_name', '=', scope!.formatName)
            .where('cl.condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_sources')
        .select(['custom_format_name', 'condition_name', 'source'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_resolutions')
        .select(['custom_format_name', 'condition_name', 'resolution'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_quality_modifiers')
        .select(['custom_format_name', 'condition_name', 'quality_modifier'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_release_types')
        .select(['custom_format_name', 'condition_name', 'release_type'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_indexer_flags')
        .select(['custom_format_name', 'condition_name', 'flag'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_sizes')
        .select(['custom_format_name', 'condition_name', 'min_bytes', 'max_bytes'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
      db
        .selectFrom('condition_years')
        .select(['custom_format_name', 'condition_name', 'min_year', 'max_year'])
        .$if(scope !== undefined, (qb) =>
          qb.where('custom_format_name', '=', scope!.formatName).where('condition_name', 'in', scope!.conditionNames)
        )
        .execute(),
    ]);

  return { patterns, languages, sources, resolutions, qualityModifiers, releaseTypes, indexerFlags, sizes, years };
}

/** Group fetched detail rows by condition and return a lookup for one condition's details. */
function buildConditionDetailLookup(
  rows: Awaited<ReturnType<typeof fetchConditionDetails>>
): (formatName: string, conditionName: string) => ConditionDetails {
  const patterns = groupRows(rows.patterns, (p) => ({ name: p.name, pattern: p.pattern }));
  const languages = groupRows(rows.languages, (l) => ({ name: l.name, except: l.except_language === 1 }));
  const sources = groupRows(rows.sources, (s) => s.source);
  const resolutions = groupRows(rows.resolutions, (r) => r.resolution);
  const qualityModifiers = groupRows(rows.qualityModifiers, (q) => q.quality_modifier);
  const releaseTypes = groupRows(rows.releaseTypes, (r) => r.release_type);
  const indexerFlags = groupRows(rows.indexerFlags, (f) => f.flag);
  const sizes = indexRows(rows.sizes, (s) => ({ minBytes: s.min_bytes, maxBytes: s.max_bytes }));
  const years = indexRows(rows.years, (y) => ({ minYear: y.min_year, maxYear: y.max_year }));

  return (formatName, conditionName) => {
    const key = conditionKey(formatName, conditionName);
    return {
      patterns: patterns.get(key),
      languages: languages.get(key),
      sources: sources.get(key),
      resolutions: resolutions.get(key),
      qualityModifiers: qualityModifiers.get(key),
      releaseTypes: releaseTypes.get(key),
      indexerFlags: indexerFlags.get(key),
      size: sizes.get(key),
      years: years.get(key),
    };
  };
}

function toConditionData(
  c: ConditionRow,
  details: (formatName: string, conditionName: string) => ConditionDetails
): ConditionData {
  return {
    name: c.name,
    type: c.type,
    arrType: c.arr_type as ConditionData['arrType'],
    negate: c.negate === 1,
    required: c.required === 1,
    ...details(c.custom_format_name, c.name),
  };
}

/**
 * Get all conditions for a custom format with full data for evaluation
 */
export async function getConditionsForEvaluation(cache: PCDCache, formatName: string): Promise<ConditionData[]> {
  const db = cache.kb;

  const conditions = await db
    .selectFrom('custom_format_conditions')
    .select(['custom_format_name', 'name', 'type', 'arr_type', 'negate', 'required'])
    .where('custom_format_name', '=', formatName)
    .execute();

  if (conditions.length === 0) return [];

  const rows = await fetchConditionDetails(db, { formatName, conditionNames: conditions.map((c) => c.name) });
  const details = buildConditionDetailLookup(rows);
  return conditions.map((c) => toConditionData(c, details));
}

/**
 * Get all custom formats with their conditions for batch evaluation
 * Optimized to fetch all data in minimal queries
 */
export async function getAllConditionsForEvaluation(cache: PCDCache): Promise<CustomFormatWithConditions[]> {
  const db = cache.kb;

  const formats = await db.selectFrom('custom_formats').select(['id', 'name']).orderBy('name').execute();

  if (formats.length === 0) return [];

  const conditions = await db
    .selectFrom('custom_format_conditions')
    .select(['custom_format_name', 'name', 'type', 'arr_type', 'negate', 'required'])
    .execute();

  if (conditions.length === 0) {
    return formats.map((f) => ({ name: f.name, conditions: [] }));
  }

  const details = buildConditionDetailLookup(await fetchConditionDetails(db));

  const conditionsByFormat = new Map<string, ConditionData[]>();
  for (const c of conditions) {
    const list = conditionsByFormat.get(c.custom_format_name);
    const data = toConditionData(c, details);
    if (list) list.push(data);
    else conditionsByFormat.set(c.custom_format_name, [data]);
  }

  return formats.map((f) => ({
    name: f.name,
    conditions: conditionsByFormat.get(f.name) || [],
  }));
}

/**
 * Get all conditions for a custom format (basic info for list display)
 */
export async function listConditions(cache: PCDCache, formatName: string): Promise<ConditionListItem[]> {
  const db = cache.kb;

  const conditions = await db
    .selectFrom('custom_format_conditions')
    .select(['name', 'type', 'negate', 'required'])
    .where('custom_format_name', '=', formatName)
    .orderBy('name')
    .execute();

  return conditions.map((c) => ({
    name: c.name,
    type: c.type,
    negate: c.negate === 1,
    required: c.required === 1,
  }));
}
