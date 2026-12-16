/**
 * Lidarr metadata profile and media management (naming, media settings, quality definitions)
 * renames from an upstream pull must reach the Arr sync selections, per Arr app (YAN-3538).
 */

import { assertEquals, assertExists } from '@std/assert';
import { db } from '#db/db.ts';
import { pcdManager } from '#pcd/index.ts';
import { getCache } from '#pcd/database/registry.ts';
import * as qualityDefinitions from '#pcd/entities/mediaManagement/quality-definitions/index.ts';
import { withUserOpAction } from '#pcd/ops/actionContext.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';
import { type GitFixture, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';

const SAMPLES = new URL('../../../../../praxrr-db/entities/', import.meta.url);

const RADARR_ID = 1;
const SONARR_ID = 2;
const LIDARR_ID = 3;

const RADARR_NAMING = 'media-management/radarr-naming';
const SONARR_NAMING = 'media-management/sonarr-naming';
const SONARR_SETTINGS = 'media-management/sonarr-media-settings';
const RADARR_SIZES = 'media-management/radarr-quality-definitions';
const METADATA = 'metadata-profiles/lidarr';

/** A shipped praxrr-db entity file under another name, with optional text replacements. */
function sample(file: string, name: string, replacements: Array<[string, string]> = []): string {
  let content = Deno.readTextFileSync(new URL(file, SAMPLES)).replace(/^name: .*$/m, `name: ${name}`);
  for (const [from, to] of replacements) {
    if (!content.includes(from)) throw new Error(`${file} does not contain ${from}`);
    content = content.replace(from, to);
  }
  return content;
}

const radarrNaming = (name: string, replacements?: Array<[string, string]>): string =>
  sample(`${RADARR_NAMING}/radarr.yaml`, name, replacements);
const sonarrNaming = (name: string): string => sample(`${SONARR_NAMING}/sonarr.yaml`, name);
const sonarrSettings = (name: string): string => sample(`${SONARR_SETTINGS}/sonarr.yaml`, name);
const radarrSizes = (name: string): string => sample(`${RADARR_SIZES}/radarr.yaml`, name);
const metadataProfile = (name: string, replacements?: Array<[string, string]>): string =>
  sample(`${METADATA}/lidarr-praxrr.yaml`, name, replacements);

const SEED = {
  [`${RADARR_NAMING}/movies.yaml`]: radarrNaming('Movies'),
  [`${SONARR_NAMING}/movies.yaml`]: sonarrNaming('Movies'),
  [`${SONARR_SETTINGS}/series.yaml`]: sonarrSettings('Series Settings'),
  [`${RADARR_SIZES}/sizes.yaml`]: radarrSizes('Sizes'),
  [`${METADATA}/albums.yaml`]: metadataProfile('Albums'),
};

interface MediaManagementSelection {
  naming: string | null;
  mediaSettings: string | null;
  qualityDefinitions: string | null;
}

function select(databaseId: number): void {
  for (const [id, type] of [
    [RADARR_ID, 'radarr'],
    [SONARR_ID, 'sonarr'],
    [LIDARR_ID, 'lidarr'],
  ] as const) {
    db.execute(
      "INSERT OR IGNORE INTO arr_instances (id, name, type, url, api_key) VALUES (?, ?, ?, 'http://x', '')",
      id,
      type,
      type
    );
  }
  const mediaManagement = (instanceId: number, selection: MediaManagementSelection): void => {
    const databaseFor = (name: string | null): number | null => (name === null ? null : databaseId);
    db.execute(
      `INSERT OR REPLACE INTO arr_sync_media_management (instance_id,
				naming_database_id, naming_config_name,
				media_settings_database_id, media_settings_config_name,
				quality_definitions_database_id, quality_definitions_config_name)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
      instanceId,
      databaseFor(selection.naming),
      selection.naming,
      databaseFor(selection.mediaSettings),
      selection.mediaSettings,
      databaseFor(selection.qualityDefinitions),
      selection.qualityDefinitions
    );
  };
  mediaManagement(RADARR_ID, { naming: 'Movies', mediaSettings: null, qualityDefinitions: 'Sizes' });
  mediaManagement(SONARR_ID, { naming: 'Movies', mediaSettings: 'Series Settings', qualityDefinitions: null });
  db.execute(
    'INSERT OR REPLACE INTO arr_sync_metadata_profiles_config (instance_id, database_id, profile_name) VALUES (?, ?, ?)',
    LIDARR_ID,
    databaseId,
    'Albums'
  );
}

function selected(instanceId: number): MediaManagementSelection {
  const row = db.queryFirst<{ naming: string | null; mediaSettings: string | null; qualityDefinitions: string | null }>(
    `SELECT naming_config_name AS naming, media_settings_config_name AS mediaSettings,
			quality_definitions_config_name AS qualityDefinitions
		 FROM arr_sync_media_management WHERE instance_id = ?`,
    instanceId
  );
  return {
    naming: row?.naming ?? null,
    mediaSettings: row?.mediaSettings ?? null,
    qualityDefinitions: row?.qualityDefinitions ?? null,
  };
}

function selectedMetadataProfile(): string | null {
  return (
    db.queryFirst<{ profile_name: string | null }>(
      'SELECT profile_name FROM arr_sync_metadata_profiles_config WHERE instance_id = ?',
      LIDARR_ID
    )?.profile_name ?? null
  );
}

async function pull(fixture: GitFixture): Promise<void> {
  await fixture.pushUpstream('upstream change');
  const result = await pcdManager.sync(fixture.databaseId);
  assertEquals(result.error, undefined);
  assertEquals(result.success, true);
}

function fixtureTest(name: string, fn: (fixture: GitFixture) => Promise<void>): void {
  migratedTest(name, async () => {
    const fixture = await setUpGitFixture(async (local) => {
      for (const [path, content] of Object.entries(SEED)) await writeEntity(local, path, content);
    });
    try {
      select(fixture.databaseId);
      await fn(fixture);
    } finally {
      await fixture.cleanup();
    }
  });
}

fixtureTest('pull: renames inside the same entity file move the selections', async (fixture) => {
  const { upstreamPath } = fixture;
  // Content changes too: the file is what identifies the config.
  await writeEntity(
    upstreamPath,
    `${RADARR_NAMING}/movies.yaml`,
    radarrNaming('Movies v2', [['rename: true', 'rename: false']])
  );
  await writeEntity(upstreamPath, `${SONARR_SETTINGS}/series.yaml`, sonarrSettings('Series Settings v2'));
  await writeEntity(upstreamPath, `${RADARR_SIZES}/sizes.yaml`, radarrSizes('Sizes v2'));
  await writeEntity(
    upstreamPath,
    `${METADATA}/albums.yaml`,
    metadataProfile('Albums v2', [['description: Default Lidarr metadata profile', 'description: reworked']])
  );
  await pull(fixture);

  assertEquals(selected(RADARR_ID), { naming: 'Movies v2', mediaSettings: null, qualityDefinitions: 'Sizes v2' });
  // The Sonarr naming config called "Movies" is another config: its selection stays.
  assertEquals(selected(SONARR_ID), {
    naming: 'Movies',
    mediaSettings: 'Series Settings v2',
    qualityDefinitions: null,
  });
  assertEquals(selectedMetadataProfile(), 'Albums v2');
});

fixtureTest('pull: a rename only reaches the instances of its own Arr app', async (fixture) => {
  await writeEntity(fixture.upstreamPath, `${SONARR_NAMING}/movies.yaml`, sonarrNaming('Shows'));
  await pull(fixture);

  assertEquals(selected(RADARR_ID).naming, 'Movies');
  assertEquals(selected(SONARR_ID).naming, 'Shows');
});

fixtureTest('pull: a rename that also moves the file is followed by identical content', async (fixture) => {
  const { upstreamPath } = fixture;
  await Deno.remove(`${upstreamPath}/entities/${RADARR_SIZES}/sizes.yaml`);
  await writeEntity(upstreamPath, `${RADARR_SIZES}/sizes-v2.yaml`, radarrSizes('Sizes v2'));
  await Deno.remove(`${upstreamPath}/entities/${METADATA}/albums.yaml`);
  await writeEntity(upstreamPath, `${METADATA}/albums-v2.yaml`, metadataProfile('Albums v2'));
  await pull(fixture);

  assertEquals(selected(RADARR_ID).qualityDefinitions, 'Sizes v2');
  assertEquals(selectedMetadataProfile(), 'Albums v2');
});

fixtureTest('pull: a removal or a changed replacement leaves the selection alone', async (fixture) => {
  const { upstreamPath } = fixture;
  await Deno.remove(`${upstreamPath}/entities/${RADARR_NAMING}/movies.yaml`);
  await Deno.remove(`${upstreamPath}/entities/${METADATA}/albums.yaml`);
  await writeEntity(
    upstreamPath,
    `${METADATA}/singles.yaml`,
    metadataProfile('Singles', [['description: Default Lidarr metadata profile', 'description: something else']])
  );
  await pull(fixture);

  assertEquals(selected(RADARR_ID).naming, 'Movies');
  assertEquals(selectedMetadataProfile(), 'Albums');
});

fixtureTest('a quality definitions rename that rewrites its rows keeps the creating op', async (fixture) => {
  const { databaseId } = fixture;
  const before = getCache(databaseId);
  assertExists(before);
  const origin = before.getProfileOrigins('radarr_quality_definitions').get('Sizes');
  assertEquals(typeof origin, 'number');
  const current = await qualityDefinitions.getRadarrByName(before, 'Sizes');
  assertExists(current);

  // The update deletes the "Sizes" rows and inserts "Sizes v2" rows.
  const result = await withUserOpAction(() =>
    qualityDefinitions.updateRadarrQualityDefinitions({
      databaseId,
      cache: before,
      layer: 'user',
      current,
      input: { name: 'Sizes v2', entries: current.entries },
    })
  );
  assertEquals(result.success, true);

  const after = getCache(databaseId);
  assertExists(after);
  const origins = after.getProfileOrigins('radarr_quality_definitions');
  assertEquals(origins.has('Sizes'), false);
  assertEquals(origins.get('Sizes v2'), origin);
});
