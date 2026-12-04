/**
 * Case-insensitive name uniqueness for custom formats, quality profiles, delay profiles and
 * regular expressions (YAN-467): case-only renames succeed, true duplicates fail, and names are
 * compared with Unicode case folding instead of SQLite's ASCII-only lower().
 */

import { assert, assertEquals, assertExists, assertRejects } from '@std/assert';
import type { PCDCache, WriteOptions, WriteResult } from '$pcd/index.ts';
import { withWriterScope } from '$pcd/bundles/writerRedirect.ts';
import { findNameConflict, foldName } from '$pcd/entities/nameUniqueness.ts';
import { create as createCustomFormat } from '$pcd/entities/customFormats/create.ts';
import { general as readCustomFormat } from '$pcd/entities/customFormats/general/read.ts';
import { updateGeneral as updateCustomFormat } from '$pcd/entities/customFormats/general/update.ts';
import { create as createQualityProfile } from '$pcd/entities/qualityProfiles/create.ts';
import { general as readQualityProfile } from '$pcd/entities/qualityProfiles/general/read.ts';
import { updateGeneral as updateQualityProfile } from '$pcd/entities/qualityProfiles/general/update.ts';
import { create as createDelayProfile } from '$pcd/entities/delayProfiles/create.ts';
import { getByName as readDelayProfile } from '$pcd/entities/delayProfiles/read.ts';
import { update as updateDelayProfile } from '$pcd/entities/delayProfiles/update.ts';
import { create as createRegex } from '$pcd/entities/regularExpressions/create.ts';
import { list as listRegexes } from '$pcd/entities/regularExpressions/read.ts';
import { update as updateRegex } from '$pcd/entities/regularExpressions/update.ts';
import { createCacheFixture } from '../../helpers/pcdCacheFixture.ts';
import { withNoopLogger } from '../../helpers/noopLogger.ts';

const DATABASE_ID = 4670;
const SCHEMA_SQL = Deno.readTextFileSync(new URL('../../../../../praxrr-schema/ops/0.schema.sql', import.meta.url));

const SEED_SQL = `
INSERT INTO custom_formats (name) VALUES ('hdr'), ('ÄRGER'), ('straße');
INSERT INTO quality_profiles (name) VALUES ('hdr'), ('ÄRGER');
INSERT INTO delay_profiles (name, preferred_protocol, usenet_delay, torrent_delay)
VALUES ('hdr', 'prefer_usenet', 0, 0), ('ÄRGER', 'prefer_usenet', 0, 0);
INSERT INTO regular_expressions (name, pattern) VALUES ('hdr', 'hdr'), ('ÄRGER', 'arger');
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

async function idByName(cache: PCDCache, table: 'custom_formats' | 'quality_profiles', name: string) {
  const row = await cache.kb.selectFrom(table).select('id').where('name', '=', name).executeTakeFirst();
  assertExists(row);
  return Number(row.id);
}

Deno.test('foldName applies Unicode case folding', () => {
  assertEquals(foldName('ÄRGER'), foldName('ärger'));
  assertEquals(foldName('Straße'), foldName('STRASSE'));
  assertEquals(foldName('straße'), foldName('STRAẞE'));
  assertEquals(foldName('STRAẞE'), foldName('STRASSE'));
  assertEquals(foldName('ΟΔΟΣ'), foldName('οδος'));
  assert(foldName('hdr') !== foldName('hdr10'));
});

Deno.test('findNameConflict excludes the current row and folds non-ASCII names', async () => {
  await withSeededCache(async (cache) => {
    assertEquals(await findNameConflict(cache, 'custom_formats', 'HDR'), 'hdr');
    assertEquals(await findNameConflict(cache, 'custom_formats', 'HDR', 'hdr'), undefined);
    assertEquals(await findNameConflict(cache, 'custom_formats', 'ärger'), 'ÄRGER');
    assertEquals(await findNameConflict(cache, 'custom_formats', 'STRAẞE'), 'straße');
    assertEquals(await findNameConflict(cache, 'custom_formats', 'Strasse'), 'straße');
    assertEquals(await findNameConflict(cache, 'custom_formats', 'new name'), undefined);
  });
});

Deno.test('custom format: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readCustomFormat(cache, await idByName(cache, 'custom_formats', 'hdr'));
    assertExists(current);
    const input = { description: current.description, includeInRename: current.include_in_rename, tags: [] };

    const result = await updateCustomFormat({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(result.success, true);
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateCustomFormat({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A custom format with name "ärger" already exists'
    );
    const createInput = { description: null, includeInRename: false, tags: [] };
    await assertRejects(
      () =>
        createCustomFormat({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...createInput, name: 'HDR' } }),
      Error,
      'A custom format with name "HDR" already exists'
    );
    await assertRejects(
      () =>
        createCustomFormat({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...createInput, name: 'ärger' } }),
      Error,
      'A custom format with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});

Deno.test('quality profile: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readQualityProfile(cache, await idByName(cache, 'quality_profiles', 'hdr'));
    assertExists(current);
    const input = { description: current.description ?? '', tags: [], language: current.language };

    const result = await updateQualityProfile({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(result.success, true);
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateQualityProfile({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A quality profile with name "ärger" already exists'
    );
    const createInput = { description: null, tags: [], language: null };
    await assertRejects(
      () =>
        createQualityProfile({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...createInput, name: 'HDR' } }),
      Error,
      'A quality profile with name "HDR" already exists'
    );
    await assertRejects(
      () =>
        createQualityProfile({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          input: { ...createInput, name: 'ärger' },
        }),
      Error,
      'A quality profile with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});

Deno.test('delay profile: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = await readDelayProfile(cache, 'hdr');
    assertExists(current);
    const input = {
      preferredProtocol: current.preferred_protocol,
      usenetDelay: current.usenet_delay ?? 0,
      torrentDelay: current.torrent_delay ?? 0,
      bypassIfHighestQuality: current.bypass_if_highest_quality,
      bypassIfAboveCfScore: current.bypass_if_above_custom_format_score,
      minimumCfScore: current.minimum_custom_format_score ?? 0,
    };

    const result = await updateDelayProfile({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(result.success, true);
    assertEquals(writes.length, 1);

    await assertRejects(
      () =>
        updateDelayProfile({
          databaseId: DATABASE_ID,
          cache,
          layer: 'user',
          current,
          input: { ...input, name: 'ärger' },
        }),
      Error,
      'A delay profile with name "ärger" already exists'
    );
    await assertRejects(
      () => createDelayProfile({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...input, name: 'HDR' } }),
      Error,
      'A delay profile with name "HDR" already exists'
    );
    await assertRejects(
      () => createDelayProfile({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...input, name: 'ärger' } }),
      Error,
      'A delay profile with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});

Deno.test('regular expression: case-only rename succeeds, duplicates and Unicode collisions fail', async () => {
  await withSeededCache(async (cache, writes) => {
    const current = (await listRegexes(cache)).find((regex) => regex.name === 'hdr');
    assertExists(current);
    const input = { pattern: current.pattern, tags: [], description: current.description, regex101Id: null };

    const result = await updateRegex({
      databaseId: DATABASE_ID,
      cache,
      layer: 'user',
      current,
      input: { ...input, name: 'HDR' },
    });
    assertEquals(result.success, true);
    assertEquals(writes.length, 1);

    await assertRejects(
      () => updateRegex({ databaseId: DATABASE_ID, cache, layer: 'user', current, input: { ...input, name: 'ärger' } }),
      Error,
      'A regular expression with name "ärger" already exists'
    );
    await assertRejects(
      () => createRegex({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...input, name: 'HDR' } }),
      Error,
      'A regular expression with name "HDR" already exists'
    );
    await assertRejects(
      () => createRegex({ databaseId: DATABASE_ID, cache, layer: 'user', input: { ...input, name: 'ärger' } }),
      Error,
      'A regular expression with name "ärger" already exists'
    );
    assertEquals(writes.length, 1);
  });
});
