/**
 * Case-insensitive name uniqueness for PCD entities.
 *
 * SQLite's built-in `lower()` folds ASCII only (`lower('ÄRGER')` is `Ärger`), so the comparison
 * runs in JS with full Unicode case folding instead of in SQL.
 */

import type { PCDCache } from '#pcd/index.ts';

/** Entity tables whose `name` column must be unique case-insensitively. */
export type UniquelyNamedTable =
  | 'custom_formats'
  | 'quality_profiles'
  | 'delay_profiles'
  | 'regular_expressions'
  | 'radarr_naming'
  | 'sonarr_naming'
  | 'lidarr_naming'
  | 'radarr_media_settings'
  | 'sonarr_media_settings'
  | 'lidarr_media_settings'
  | 'radarr_quality_definitions'
  | 'sonarr_quality_definitions'
  | 'lidarr_quality_definitions';

/**
 * Fold a name for case-insensitive comparison.
 *
 * Lower-casing first maps characters with no upper-case special casing to a form that has one
 * (capital sharp `ẞ` -> `ß`). Upper-casing then applies Unicode special casing (`ß` -> `SS`,
 * `ſ` -> `S`, final `ς` -> `Σ`), and the last lower-casing gives one comparable form. Together
 * they approximate full Unicode case folding.
 */
export function foldName(name: string): string {
  return name.toLowerCase().toUpperCase().toLowerCase();
}

/**
 * Return the existing name that collides with `name` after case folding, or undefined.
 *
 * On rename, pass the entity's current name as `excludeName` so a case-only rename does not
 * collide with the row being renamed. The exclusion matches the exact stored name.
 *
 * Quality definitions tables hold one row per quality under a shared config name, so a name
 * can appear on several rows; any of them counts as the same conflicting name.
 */
export async function findNameConflict(
  cache: PCDCache,
  table: UniquelyNamedTable,
  name: string,
  excludeName?: string
): Promise<string | undefined> {
  const target = foldName(name);
  const rows = await cache.kb.selectFrom(table).select('name').execute();
  return rows.find((row) => row.name !== excludeName && foldName(row.name) === target)?.name;
}
