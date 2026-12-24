/**
 * Which renames saved through the entity writers reach the Arr sync selections through the recompile
 * alone, without the edit routes' own rename calls (YAN-3597).
 *
 * Every save here renames a config and edits another field. The recompile then finds the config by
 * the op that created it, which a config created by a `tweaks/` file does not have.
 */

import { assertEquals, assertExists } from '@std/assert';
import { db } from '#db/db.ts';
import { compile } from '#pcd/database/compiler.ts';
import { getCache } from '#pcd/database/registry.ts';
import type { SelectableProfileTable } from '#pcd/database/cacheBase.ts';
import type { PCDCache } from '#pcd/index.ts';
import * as delayProfiles from '#pcd/entities/delayProfiles/index.ts';
import * as mediaSettings from '#pcd/entities/mediaManagement/media-settings/index.ts';
import * as naming from '#pcd/entities/mediaManagement/naming/index.ts';
import * as qualityDefinitions from '#pcd/entities/mediaManagement/quality-definitions/index.ts';
import * as metadataProfiles from '#pcd/entities/metadataProfiles/index.ts';
import * as qualityProfiles from '#pcd/entities/qualityProfiles/index.ts';
import { withUserOpAction } from '#pcd/ops/actionContext.ts';
import type { QualityDefinitionEntry } from '#shared/pcd/display.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';
import { type GitFixture, qpYaml, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';

const SAMPLES = new URL('../../../../../praxrr-db/entities/', import.meta.url);
const ARR_TYPES = ['radarr', 'sonarr', 'lidarr'] as const;
const SECTIONS = {
  naming: ['naming_database_id', 'naming_config_name'],
  'media-settings': ['media_settings_database_id', 'media_settings_config_name'],
  'quality-definitions': ['quality_definitions_database_id', 'quality_definitions_config_name'],
} as const;

type ArrType = (typeof ARR_TYPES)[number];
type Section = keyof typeof SECTIONS;
type Layer = 'user' | 'base';

const SECTION_TABLES: Record<Section, Record<ArrType, SelectableProfileTable>> = {
  naming: { radarr: 'radarr_naming', sonarr: 'sonarr_naming', lidarr: 'lidarr_naming' },
  'media-settings': {
    radarr: 'radarr_media_settings',
    sonarr: 'sonarr_media_settings',
    lidarr: 'lidarr_media_settings',
  },
  'quality-definitions': {
    radarr: 'radarr_quality_definitions',
    sonarr: 'sonarr_quality_definitions',
    lidarr: 'lidarr_quality_definitions',
  },
};

const INSTANCE_IDS: Record<ArrType, number> = { radarr: 1, sonarr: 2, lidarr: 3 };
const OLD_NAME = 'Shared';
const NEW_NAME = 'Shared v2';
const ALL_INSTANCES = Object.values(INSTANCE_IDS);
const DELAY_PROFILE = [
  `name: ${OLD_NAME}`,
  'preferredProtocol: prefer_usenet',
  'usenetDelay: 20',
  'torrentDelay: 0',
  'bypassIfHighestQuality: false',
  'bypassIfAboveCfScore: false',
  'minimumCfScore: 0',
  '',
].join('\n');

interface WriteContext {
  databaseId: number;
  cache: PCDCache;
  layer: Layer;
}

function found<T>(value: T | null): T {
  assertExists(value);
  return value;
}

const shrinkFirst = (entries: QualityDefinitionEntry[]): QualityDefinitionEntry[] =>
  entries.map((entry, index) => (index === 0 ? { ...entry, min_size: entry.min_size + 1 } : entry));

/** Rename `OLD_NAME` to `NEW_NAME` and change one more field, per section and Arr app. */
const RENAMES: Record<Section, Record<ArrType, (context: WriteContext) => Promise<{ success: boolean }>>> = {
  naming: {
    radarr: async (context) => {
      const current = found(await naming.getRadarrByName(context.cache, OLD_NAME));
      return naming.updateRadarrNaming({
        ...context,
        current,
        input: {
          name: NEW_NAME,
          rename: !current.rename,
          movieFormat: current.movie_format,
          movieFolderFormat: current.movie_folder_format,
          replaceIllegalCharacters: current.replace_illegal_characters,
          colonReplacementFormat: current.colon_replacement_format,
        },
      });
    },
    sonarr: async (context) => {
      const current = found(await naming.getSonarrByName(context.cache, OLD_NAME));
      return naming.updateSonarrNaming({
        ...context,
        current,
        input: {
          name: NEW_NAME,
          rename: !current.rename,
          standardEpisodeFormat: current.standard_episode_format,
          dailyEpisodeFormat: current.daily_episode_format,
          animeEpisodeFormat: current.anime_episode_format,
          seriesFolderFormat: current.series_folder_format,
          seasonFolderFormat: current.season_folder_format,
          replaceIllegalCharacters: current.replace_illegal_characters,
          colonReplacementFormat: current.colon_replacement_format,
          customColonReplacementFormat: current.custom_colon_replacement_format,
          multiEpisodeStyle: current.multi_episode_style,
        },
      });
    },
    lidarr: async (context) => {
      const current = found(await naming.getLidarrByName(context.cache, OLD_NAME));
      return naming.updateLidarrNaming({
        ...context,
        current,
        input: {
          name: NEW_NAME,
          rename: !current.rename,
          standardTrackFormat: current.standard_track_format,
          artistName: current.artist_name,
          multiDiscTrackFormat: current.multi_disc_track_format,
          artistFolderFormat: current.artist_folder_format,
          replaceIllegalCharacters: current.replace_illegal_characters,
          colonReplacementFormat: current.colon_replacement_format,
          customColonReplacementFormat: current.custom_colon_replacement_format,
        },
      });
    },
  },
  'media-settings': {
    radarr: async (context) => {
      const current = found(await mediaSettings.getRadarrByName(context.cache, OLD_NAME));
      return mediaSettings.updateRadarrMediaSettings({ ...context, current, input: mediaSettingsInput(current) });
    },
    sonarr: async (context) => {
      const current = found(await mediaSettings.getSonarrByName(context.cache, OLD_NAME));
      return mediaSettings.updateSonarrMediaSettings({ ...context, current, input: mediaSettingsInput(current) });
    },
    lidarr: async (context) => {
      const current = found(await mediaSettings.getLidarrByName(context.cache, OLD_NAME));
      return mediaSettings.updateLidarrMediaSettings({ ...context, current, input: mediaSettingsInput(current) });
    },
  },
  'quality-definitions': {
    radarr: async (context) => {
      const current = found(await qualityDefinitions.getRadarrByName(context.cache, OLD_NAME));
      const input = { name: NEW_NAME, entries: shrinkFirst(current.entries) };
      return qualityDefinitions.updateRadarrQualityDefinitions({ ...context, current, input });
    },
    sonarr: async (context) => {
      const current = found(await qualityDefinitions.getSonarrByName(context.cache, OLD_NAME));
      const input = { name: NEW_NAME, entries: shrinkFirst(current.entries) };
      return qualityDefinitions.updateSonarrQualityDefinitions({ ...context, current, input });
    },
    lidarr: async (context) => {
      const current = found(await qualityDefinitions.getLidarrByName(context.cache, OLD_NAME));
      const input = { name: NEW_NAME, entries: shrinkFirst(current.entries) };
      return qualityDefinitions.updateLidarrQualityDefinitions({ ...context, current, input });
    },
  },
};

function mediaSettingsInput(current: Awaited<ReturnType<typeof mediaSettings.getRadarrByName>> & object) {
  return {
    name: NEW_NAME,
    propersRepacks: current.propers_repacks,
    enableMediaInfo: !current.enable_media_info,
  };
}

async function renameMetadataProfile(context: WriteContext): Promise<{ success: boolean }> {
  const row = found((await metadataProfiles.list(context.cache)).find(({ name }) => name === OLD_NAME) ?? null);
  const current = found(await metadataProfiles.get(context.cache, row.id));
  return metadataProfiles.update({ ...context, current, input: { name: NEW_NAME, description: 'reworked' } });
}

async function renameDelayProfile(context: WriteContext): Promise<{ success: boolean }> {
  const current = found(await delayProfiles.getByName(context.cache, OLD_NAME));
  return delayProfiles.update({
    ...context,
    current,
    input: {
      name: NEW_NAME,
      preferredProtocol: current.preferred_protocol,
      usenetDelay: (current.usenet_delay ?? 0) + 1,
      torrentDelay: current.torrent_delay ?? 0,
      bypassIfHighestQuality: current.bypass_if_highest_quality,
      bypassIfAboveCfScore: current.bypass_if_above_custom_format_score,
      minimumCfScore: current.minimum_custom_format_score ?? 0,
    },
  });
}

async function renameQualityProfile(context: WriteContext): Promise<{ success: boolean }> {
  const { id } = await context.cache.kb
    .selectFrom('quality_profiles')
    .select('id')
    .where('name', '=', OLD_NAME)
    .executeTakeFirstOrThrow();
  const current = found(await qualityProfiles.general(context.cache, id));
  return qualityProfiles.updateGeneral({
    ...context,
    current,
    input: { name: NEW_NAME, description: 'reworked', tags: ['added'], language: 'French' },
  });
}

/** Seed one config called `OLD_NAME` per kind, and select all of them on one instance per Arr app. */
function writerTest(name: string, fn: (fixture: GitFixture) => Promise<void>): void {
  migratedTest(name, async () => {
    const seed = async (localPath: string): Promise<void> => {
      const files = ARR_TYPES.flatMap((arrType) =>
        Object.keys(SECTIONS).map((section) => `media-management/${arrType}-${section}/${arrType}.yaml`)
      );
      await writeEntity(localPath, 'quality-profiles/shared.yaml', qpYaml(OLD_NAME, 'shared'));
      await writeEntity(localPath, 'delay-profiles/shared.yaml', DELAY_PROFILE);
      for (const file of [...files, 'metadata-profiles/lidarr/lidarr-praxrr.yaml']) {
        const content = await Deno.readTextFile(new URL(file, SAMPLES));
        await writeEntity(localPath, file, content.replace(/^name: .*$/m, `name: ${OLD_NAME}`));
      }
    };
    const fixture = await setUpGitFixture(seed);
    try {
      for (const arrType of ARR_TYPES) selectAll(INSTANCE_IDS[arrType], arrType, fixture.databaseId);
      await fn(fixture);
    } finally {
      await fixture.cleanup();
    }
  });
}

function selectAll(instanceId: number, arrType: ArrType, databaseId: number): void {
  db.execute(
    "INSERT INTO arr_instances (id, name, type, url, api_key) VALUES (?, ?, ?, 'http://x', '')",
    instanceId,
    `${arrType}-${instanceId}`,
    arrType
  );
  const columns = Object.values(SECTIONS).flat().join(', ');
  db.execute(
    `INSERT INTO arr_sync_media_management (instance_id, ${columns}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    instanceId,
    ...Object.keys(SECTIONS).flatMap(() => [databaseId, OLD_NAME])
  );
  db.execute(
    'INSERT INTO arr_sync_quality_profiles (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
    instanceId,
    databaseId,
    OLD_NAME
  );
  db.execute(
    'INSERT INTO arr_sync_delay_profiles_config (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
    instanceId,
    databaseId,
    OLD_NAME
  );
  if (arrType === 'lidarr') {
    db.execute(
      'INSERT INTO arr_sync_metadata_profiles_config (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
      instanceId,
      databaseId,
      OLD_NAME
    );
  }
}

/** Every selection that no longer points at `OLD_NAME`, as `instanceId:kind=name`. */
function movedSelections(): string[] {
  const sources = [
    ...Object.entries(SECTIONS).map(([section, [, column]]) => [section, 'arr_sync_media_management', column]),
    ['metadata', 'arr_sync_metadata_profiles_config', 'profile_name'],
    ['delay', 'arr_sync_delay_profiles_config', 'profile_name'],
    ['quality', 'arr_sync_quality_profiles', 'profile_name'],
  ];
  return sources
    .flatMap(([kind, table, column]) =>
      db
        .query<{ instance_id: number; name: string }>(
          `SELECT instance_id, ${column} AS name FROM ${table} WHERE ${column} <> ?`,
          OLD_NAME
        )
        .map((row) => `${row.instance_id}:${kind}=${row.name}`)
    )
    .sort();
}

/** Recreate every seeded config from `tweaks/` files instead of base ops, which leaves it without a creating op. */
async function moveBaseOpsToTweaks({ databaseId, localPath }: GitFixture): Promise<void> {
  const ops = db.query<{ sql: string }>(
    'SELECT sql FROM pcd_ops WHERE database_id = ? ORDER BY sequence, id',
    databaseId
  );
  await Deno.mkdir(`${localPath}/tweaks`, { recursive: true });
  for (const [index, op] of ops.entries()) {
    await Deno.writeTextFile(`${localPath}/tweaks/${index + 1}.seed.sql`, op.sql);
  }
  db.execute('DELETE FROM pcd_ops WHERE database_id = ?', databaseId);
  await compile(localPath, databaseId);
}

async function write(
  databaseId: number,
  layer: Layer,
  rename: (context: WriteContext) => Promise<{ success: boolean }>
): Promise<void> {
  if (layer === 'base') {
    // A base-layer write only checks that the database has a personal access token.
    db.execute(
      "INSERT INTO database_instance_credentials (instance_id, ciphertext, nonce, key_version) VALUES (?, 'x', 'x', 'x')",
      databaseId
    );
  }
  const result = await withUserOpAction(() =>
    rename({ databaseId, cache: found(getCache(databaseId) ?? null), layer })
  );
  assertEquals(result.success, true);
}

interface RenameCase {
  label: string;
  table: SelectableProfileTable;
  rename: (context: WriteContext) => Promise<{ success: boolean }>;
  moved: string[];
}

const QUALITY_CASE: RenameCase = {
  label: 'quality profile',
  table: 'quality_profiles',
  rename: renameQualityProfile,
  moved: ALL_INSTANCES.map((id) => `${id}:quality=${NEW_NAME}`),
};

const SINGLE_OP_CASES: RenameCase[] = [
  {
    label: 'delay profile',
    table: 'delay_profiles',
    rename: renameDelayProfile,
    moved: ALL_INSTANCES.map((id) => `${id}:delay=${NEW_NAME}`),
  },
  {
    label: 'metadata profile',
    table: 'lidarr_metadata_profiles',
    rename: renameMetadataProfile,
    moved: [`${INSTANCE_IDS.lidarr}:metadata=${NEW_NAME}`],
  },
  ...(Object.keys(SECTIONS) as Section[]).flatMap((section) =>
    ARR_TYPES.map((arrType) => ({
      label: `${arrType} ${section}`,
      table: SECTION_TABLES[section][arrType],
      rename: RENAMES[section][arrType],
      moved: [`${INSTANCE_IDS[arrType]}:${section}=${NEW_NAME}`],
    }))
  ),
];

for (const { label, rename, moved } of [QUALITY_CASE, ...SINGLE_OP_CASES]) {
  for (const layer of ['user', 'base'] as const) {
    writerTest(`writer: a ${layer} ${label} rename moves only its own selections`, async ({ databaseId }) => {
      await write(databaseId, layer, rename);
      assertEquals(movedSelections(), moved);
    });
  }
}

// The rename is always the last op of the save, so the unchanged content identifies the profile.
writerTest('writer: a tweak-created quality profile rename moves its selections', async (fixture) => {
  await moveBaseOpsToTweaks(fixture);
  await write(fixture.databaseId, 'user', QUALITY_CASE.rename);
  assertEquals(movedSelections(), QUALITY_CASE.moved);
});

// These save the rename and the edit as one op, so the recompile cannot tell the config from a
// removed one plus an unrelated new one. The edit routes' own rename calls cover this case.
for (const { label, table, rename } of SINGLE_OP_CASES) {
  writerTest(`writer: a tweak-created ${label} rename with an edit needs the route's rename call`, async (fixture) => {
    await moveBaseOpsToTweaks(fixture);
    await write(fixture.databaseId, 'user', rename);
    // The rename itself was compiled. The edit was too: with unchanged content the selection would have moved.
    const compiled = found(getCache(fixture.databaseId) ?? null).getProfileOrigins(table);
    assertEquals([...compiled], [[NEW_NAME, null]]);
    assertEquals(movedSelections(), []);
  });
}
