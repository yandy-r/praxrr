/**
 * Shared constants for the PCD type generator.
 */

export const SCHEMA_REPO = 'yandy-r/praxrr-schema';
export const DEFAULT_LOCAL_SCHEMA_PATH = 'packages/praxrr-schema/ops/0.schema.sql';
export const SCHEMA_TOKEN_ENV_VARS = ['PRAXRR_SCHEMA_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN'] as const;

/**
 * Manual type overrides for columns that store integers in the DB
 * but need semantic string types for the UI/API layer.
 *
 * Columns with CHECK constraints don't need overrides - the generator
 * parses those automatically. These are for Sonarr's integer enums.
 *
 * Runtime conversion functions are in: packages/praxrr-app/src/lib/shared/pcd/conversions.ts
 */
export const COLUMN_TYPE_OVERRIDES: Record<string, string> = {
  // Sonarr stores these as integers (0-5) but we want semantic strings in TS
  'sonarr_naming.colon_replacement_format': "'delete' | 'dash' | 'spaceDash' | 'spaceDashSpace' | 'smart' | 'custom'",
  'sonarr_naming.multi_episode_style': "'extend' | 'duplicate' | 'repeat' | 'scene' | 'range' | 'prefixedRange'",
  // Lidarr stores colon_replacement_format as integer, same semantic mapping as Sonarr
  'lidarr_naming.colon_replacement_format': "'delete' | 'dash' | 'spaceDash' | 'spaceDashSpace' | 'smart' | 'custom'",
};
export const DEFAULT_VERSION = Deno.env.get('PRAXRR_SCHEMA_REF')?.trim() || 'main';
export const SCHEMA_PATH = 'ops/0.schema.sql';
export const OUTPUT_DIR = './packages/praxrr-app/src/lib/shared/pcd';
export const OUTPUT_PATH = `${OUTPUT_DIR}/types.ts`;
