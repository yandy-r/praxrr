/**
 * Full types.ts file rendering for the PCD type generator.
 */

import { SCHEMA_PATH, SCHEMA_REPO } from './config.ts';
import { generateDatabaseInterface, generateRowType, generateTableInterface } from './column-types.ts';
import type { TableInfo } from './introspect.ts';

/**
 * Generate the complete types file
 */
export function generateTypesFile(tables: TableInfo[], version: string): string {
  const lines: string[] = [];

  // Header
  lines.push(`/**
 * PCD Database Schema Types
 *
 * AUTO-GENERATED - DO NOT EDIT MANUALLY
 *
 * Generated from: https://github.com/${SCHEMA_REPO}/blob/${version}/${SCHEMA_PATH}
 *
 * To regenerate: deno task generate:pcd-types
 */

import type { Generated } from 'kysely';
`);

  // Group tables by entity - ordered by importance/usage
  const qualityProfileTables = [
    'quality_profiles',
    'quality_profile_tags',
    'quality_groups',
    'quality_group_members',
    'quality_profile_qualities',
    'quality_profile_languages',
    'quality_profile_custom_formats',
    'test_entities',
    'test_releases',
  ];

  const customFormatTables = [
    'custom_formats',
    'custom_format_tags',
    'custom_format_conditions',
    'custom_format_tests',
    // condition_* tables added dynamically below
  ];

  const regexTables = ['regular_expressions', 'regular_expression_tags'];

  const delayProfileTables = ['delay_profiles', 'delay_profile_tags'];

  const lidarrMetadataProfileTables = [
    'lidarr_metadata_profiles',
    'lidarr_metadata_profile_primary_types',
    'lidarr_metadata_profile_secondary_types',
    'lidarr_metadata_profile_release_statuses',
  ];

  const mediaManagementTables = [
    'radarr_naming',
    'sonarr_naming',
    'lidarr_naming',
    'radarr_media_settings',
    'sonarr_media_settings',
    'lidarr_media_settings',
    'radarr_quality_definitions',
    'sonarr_quality_definitions',
  ];

  const coreTables = ['tags', 'languages', 'qualities', 'quality_api_mappings', 'lidarr_quality_definitions'];

  // Categories in display order
  const categories = [
    'QUALITY PROFILES',
    'CUSTOM FORMATS',
    'REGULAR EXPRESSIONS',
    'DELAY PROFILES',
    'LIDARR METADATA PROFILES',
    'MEDIA MANAGEMENT',
    'CORE',
  ] as const;

  const categorized = new Map<string, TableInfo[]>();
  for (const cat of categories) {
    categorized.set(cat, []);
  }

  for (const table of tables) {
    if (qualityProfileTables.includes(table.name)) {
      categorized.get('QUALITY PROFILES')!.push(table);
    } else if (customFormatTables.includes(table.name) || table.name.startsWith('condition_')) {
      categorized.get('CUSTOM FORMATS')!.push(table);
    } else if (regexTables.includes(table.name)) {
      categorized.get('REGULAR EXPRESSIONS')!.push(table);
    } else if (delayProfileTables.includes(table.name)) {
      categorized.get('DELAY PROFILES')!.push(table);
    } else if (lidarrMetadataProfileTables.includes(table.name)) {
      categorized.get('LIDARR METADATA PROFILES')!.push(table);
    } else if (mediaManagementTables.includes(table.name)) {
      categorized.get('MEDIA MANAGEMENT')!.push(table);
    } else if (coreTables.includes(table.name)) {
      categorized.get('CORE')!.push(table);
    } else {
      // Unknown tables go to CORE as fallback
      console.warn(`Unknown table: ${table.name} - adding to CORE`);
      categorized.get('CORE')!.push(table);
    }
  }

  // Sort tables within each category by the predefined order
  const sortByOrder = (tables: TableInfo[], order: string[]): TableInfo[] => {
    return tables.sort((a, b) => {
      const aIndex = order.indexOf(a.name);
      const bIndex = order.indexOf(b.name);
      // Tables in the order list come first, sorted by their position
      // Tables not in the list (like condition_*) come after, sorted alphabetically
      if (aIndex === -1 && bIndex === -1) return a.name.localeCompare(b.name);
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  };

  categorized.set('QUALITY PROFILES', sortByOrder(categorized.get('QUALITY PROFILES')!, qualityProfileTables));
  categorized.set('CUSTOM FORMATS', sortByOrder(categorized.get('CUSTOM FORMATS')!, customFormatTables));
  categorized.set('REGULAR EXPRESSIONS', sortByOrder(categorized.get('REGULAR EXPRESSIONS')!, regexTables));
  categorized.set('DELAY PROFILES', sortByOrder(categorized.get('DELAY PROFILES')!, delayProfileTables));
  categorized.set(
    'LIDARR METADATA PROFILES',
    sortByOrder(categorized.get('LIDARR METADATA PROFILES')!, lidarrMetadataProfileTables)
  );
  categorized.set('MEDIA MANAGEMENT', sortByOrder(categorized.get('MEDIA MANAGEMENT')!, mediaManagementTables));
  categorized.set('CORE', sortByOrder(categorized.get('CORE')!, coreTables));

  // Generate Kysely table interfaces
  lines.push('// ============================================================================');
  lines.push('// KYSELY TABLE INTERFACES');
  lines.push('// ============================================================================');
  lines.push('// Use these with Kysely for type-safe queries with Generated<T> support');
  lines.push('');

  for (const [category, categoryTables] of categorized) {
    if (categoryTables.length === 0) continue;

    lines.push(`// ${category}`);
    lines.push('');

    for (const table of categoryTables) {
      lines.push(generateTableInterface(table));
      lines.push('');
    }
  }

  // Generate database interface
  lines.push('// ============================================================================');
  lines.push('// DATABASE INTERFACE');
  lines.push('// ============================================================================');
  lines.push('');
  lines.push(generateDatabaseInterface(tables));
  lines.push('');

  // Generate row types
  lines.push('// ============================================================================');
  lines.push('// ROW TYPES (Query Results)');
  lines.push('// ============================================================================');
  lines.push('// Use these for query result types (no Generated<T> wrapper)');
  lines.push('');

  for (const [category, categoryTables] of categorized) {
    if (categoryTables.length === 0) continue;

    lines.push(`// ${category}`);
    lines.push('');

    for (const table of categoryTables) {
      lines.push(generateRowType(table));
      lines.push('');
    }
  }

  // Generate common types
  lines.push('// ============================================================================');
  lines.push('// COMMON TYPES');
  lines.push('// ============================================================================');
  lines.push('');
  lines.push('/** Concrete Arr application types (no meta type) */');
  lines.push("export const ARR_APP_TYPES = ['radarr', 'sonarr', 'lidarr'] as const;");
  lines.push('export type ArrAppType = (typeof ARR_APP_TYPES)[number];');
  lines.push('');
  lines.push('/** Runtime enum source for ArrType validation (includes condition-target wildcard) */');
  lines.push("export const ARR_TYPES = [...ARR_APP_TYPES, 'all'] as const;");
  lines.push('');
  lines.push('/** Which arr application the data applies to */');
  lines.push('export type ArrType = (typeof ARR_TYPES)[number];');
  lines.push('');
  lines.push('// Non-regression acceptance checks:');
  lines.push('// - Radarr/Sonarr legacy targets remain valid.');
  lines.push('// - Lidarr is an explicit, intentional Arr app type addition (no string fallback).');
  lines.push(
    "const ARR_APP_TYPE_NON_REGRESSION_CHECK = ['radarr', 'sonarr'] as const satisfies readonly ArrAppType[];"
  );
  lines.push(
    "const ARR_APP_TYPE_WITH_LIDARR_CHECK = ['radarr', 'sonarr', 'lidarr'] as const satisfies readonly ArrAppType[];"
  );
  lines.push(
    "const ARR_TYPE_NON_REGRESSION_CHECK = ['radarr', 'sonarr', 'all'] as const satisfies readonly ArrType[];"
  );
  lines.push('void ARR_APP_TYPE_NON_REGRESSION_CHECK;');
  lines.push('void ARR_APP_TYPE_WITH_LIDARR_CHECK;');
  lines.push('void ARR_TYPE_NON_REGRESSION_CHECK;');
  lines.push('');
  lines.push('/** Runtime guard for untrusted arr type values */');
  lines.push('export function isArrType(value: string): value is ArrType {');
  lines.push('  return (ARR_TYPES as readonly string[]).includes(value);');
  lines.push('}');
  lines.push('');

  // Generate helper types
  lines.push('// ============================================================================');
  lines.push('// HELPER TYPES');
  lines.push('// ============================================================================');
  lines.push('');
  lines.push('/** Extract insertable type from a table (Generated fields become optional) */');
  lines.push('export type Insertable<T> = {');
  lines.push('  [K in keyof T]: T[K] extends Generated<infer U>');
  lines.push('    ? U | undefined');
  lines.push('    : T[K] extends Generated<infer U> | null');
  lines.push('      ? U | null | undefined');
  lines.push('      : T[K];');
  lines.push('};');
  lines.push('');
  lines.push('/** Extract selectable type from a table (Generated<T> becomes T) */');
  lines.push('export type Selectable<T> = {');
  lines.push(
    '  [K in keyof T]: T[K] extends Generated<infer U> ? U : T[K] extends Generated<infer U> | null ? U | null : T[K];'
  );
  lines.push('};');
  lines.push('');

  return lines.join('\n');
}
