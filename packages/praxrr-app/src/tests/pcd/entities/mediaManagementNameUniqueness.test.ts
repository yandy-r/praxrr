/**
 * Case-insensitive name uniqueness for media-management configs (YAN-3098): naming, media
 * settings and quality definitions compare names with Unicode case folding instead of SQLite's
 * ASCII-only lower(), and a case-only rename does not collide with the row being renamed.
 */

import { assertEquals, assertExists, assertRejects } from '@std/assert';
import type { PCDCache, WriteOptions, WriteResult } from '#pcd/index.ts';
import { withWriterScope } from '#pcd/bundles/writerRedirect.ts';
import { findNameConflict } from '#pcd/entities/nameUniqueness.ts';
import { createLidarrNaming, createRadarrNaming } from '#pcd/entities/mediaManagement/naming/create.ts';
import { getRadarrByName as readRadarrNaming } from '#pcd/entities/mediaManagement/naming/read.ts';
import { updateRadarrNaming } from '#pcd/entities/mediaManagement/naming/update.ts';
import {
  createLidarrMediaSettings,
  createRadarrMediaSettings,
} from '#pcd/entities/mediaManagement/media-settings/create.ts';
import { getRadarrByName as readRadarrMediaSettings } from '#pcd/entities/mediaManagement/media-settings/read.ts';
import { updateRadarrMediaSettings } from '#pcd/entities/mediaManagement/media-settings/update.ts';
import { createRadarrQualityDefinitions } from '#pcd/entities/mediaManagement/quality-definitions/create.ts';
import { getRadarrByName as readRadarrQualityDefinitions } from '#pcd/entities/mediaManagement/quality-definitions/read.ts';
import { updateRadarrQualityDefinitions } from '#pcd/entities/mediaManagement/quality-definitions/update.ts';
import { createCacheFixture } from '../../helpers/pcdCacheFixture.ts';
import { withNoopLogger } from '../../helpers/noopLogger.ts';

const DATABASE_ID = 3098;
const SCHEMA_SQL = Deno.readTextFileSync(new URL('../../../../../praxrr-schema/ops/0.schema.sql', import.meta.url));

const SEED_SQL = `
INSERT INTO qualities (name) VALUES ('SDTV'), ('DVD');
INSERT INTO quality_api_mappings (quality_name, arr_type, api_name) VALUES ('SDTV', 'radarr', 'SDTV'), ('DVD', 'radarr', 'DVD');
INSERT INTO radarr_naming (name, movie_format, movie_folder_format) VALUES ('hdr', '{Movie Title}', '{Movie Title}'), ('ÄRGER', '{Movie Title}', '{Movie Title}');
INSERT INTO lidarr_naming (name, standard_track_format, artist_name, multi_disc_track_format, artist_folder_format)
VALUES ('ÄRGER', '{Track Title}', '{Artist Name}', '{Track Title}', '{Artist Name}');
INSERT INTO radarr_media_settings (name) VALUES ('hdr'), ('ÄRGER');
INSERT INTO lidarr_media_settings (name) VALUES ('ÄRGER');
INSERT INTO radarr_quality_definitions (name, quality_name, max_size, preferred_size)
VALUES ('hdr', 'SDTV', 100, 50), ('hdr', 'DVD', 100, 50), ('ÄRGER', 'SDTV', 100, 50);
`;

/** Run `fn` against a seeded cache, capturing writes instead of persisting them. */
async function withSeededCache(fn: (cache: PCDCache, writes: WriteOptions[]) => Promise<void>): Promise<void> {
  const fixture = createCacheFixture(`${SCHEMA_SQL}\n${SEED_SQL}`);
  const restoreLogger = withNoopLogger();
  const writes: WriteOptions[] = [];
  const capture = (options: WriteOptions): Promise<WriteResult> => {
    writes.push(options);
    return Promise.resolve({ success: true });
  };
  try {
    await withWriterScope(capture, () => fn(fixture.cache, writes));
  } finally {
    restoreLogger();
    await fixture.destroy();
  }
}

Deno.test('findNameConflict covers media-management tables', async () => {
  await withSeededCache(async (cache) => {
    assertEquals(await findNameConflict(cache, 'radarr_naming', 'ärger'), 'ÄRGER');
    assertEquals(await findNameConflict(cache, 'lidarr_naming', 'ärger'), 'ÄRGER');
    assertEquals(await findNameConflict(cache, 'radarr_media_settings', 'HDR', 'hdr'), undefined);
    assertEquals(await findNameConflict(cache, 'radarr_quality_definitions', 'HDR'), 'hdr');
    assertEquals(await findNameConflict(cache, 'radarr_quality_definitions', 'HDR', 'hdr'), undefined);
    assertEquals(await findNameConflict(cache, 'sonarr_naming', 'ärger'), undefined);
  });
});

Deno.test('naming: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readRadarrNaming(cache, 'hdr');
    assertExists(current);
    const input = {
      rename: current.rename,
      movieFormat: current.movie_format,
      movieFolderFormat: current.movie_folder_format,
      replaceIllegalCharacters: current.replace_illegal_characters,
      colonReplacementFormat: current.colon_replacement_format,
    };

    await updateRadarrNaming({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateRadarrNaming({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A radarr naming config with name "ärger" already exists'
    );
    await assertRejects(
      () => createRadarrNaming({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...input, name: 'ärger' } }),
      Error,
      'A radarr naming config with name "ärger" already exists'
    );
    await assertRejects(
      () =>
        createLidarrNaming({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          input: {
            name: 'ärger',
            rename: true,
            standardTrackFormat: '{Track Title}',
            artistName: '{Artist Name}',
            multiDiscTrackFormat: '{Track Title}',
            artistFolderFormat: '{Artist Name}',
            replaceIllegalCharacters: true,
            colonReplacementFormat: 'smart',
            customColonReplacementFormat: null,
          },
        }),
      Error,
      'A lidarr naming config with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});

Deno.test('media settings: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readRadarrMediaSettings(cache, 'hdr');
    assertExists(current);
    const input = { propersRepacks: current.propers_repacks, enableMediaInfo: current.enable_media_info };

    await updateRadarrMediaSettings({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateRadarrMediaSettings({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A radarr media settings config with name "ärger" already exists'
    );
    await assertRejects(
      () =>
        createRadarrMediaSettings({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A radarr media settings config with name "ärger" already exists'
    );
    await assertRejects(
      () =>
        createLidarrMediaSettings({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A lidarr media settings config with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});

Deno.test('quality definitions: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readRadarrQualityDefinitions(cache, 'hdr');
    assertExists(current);

    await updateRadarrQualityDefinitions({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { name: 'HDR', entries: current.entries },
    });
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateRadarrQualityDefinitions({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { name: 'ärger', entries: current.entries },
        }),
      Error,
      'A radarr quality definitions config with name "ärger" already exists'
    );
    await assertRejects(
      () =>
        createRadarrQualityDefinitions({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          input: { name: 'ärger', entries: current.entries },
        }),
      Error,
      'A radarr quality definitions config with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});
