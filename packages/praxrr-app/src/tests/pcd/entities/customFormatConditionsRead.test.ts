/**
 * Custom format condition loading: the single-format, all-format, and sync
 * paths share one query and grouping step, so they must return the same data.
 */

import { assertEquals } from '@std/assert';
import { createCacheFixture } from '../../helpers/pcdCacheFixture.ts';
import {
  getAllConditionsForEvaluation,
  getConditionsForEvaluation,
} from '#pcd/entities/customFormats/conditions/read.ts';
import { fetchCustomFormatFromPcd } from '#sync/customFormats/transformerFetch.ts';

const PCD_SCHEMA_SQL = Deno.readTextFileSync(new URL('../../../../../praxrr-schema/ops/0.schema.sql', import.meta.url));

// Two formats share condition names so cross-format leakage would show up.
const SEED_SQL = `
  INSERT INTO custom_formats (name, include_in_rename) VALUES ('CF-A', 1);
  INSERT INTO custom_formats (name) VALUES ('CF-B');
  INSERT INTO custom_formats (name) VALUES ('CF-Empty');

  INSERT INTO regular_expressions (name, pattern) VALUES ('re-a', 'AAA');
  INSERT INTO regular_expressions (name, pattern) VALUES ('re-b', 'BBB');
  INSERT INTO languages (name) VALUES ('French');

  INSERT INTO custom_format_conditions (custom_format_name, name, type, arr_type, negate, required)
  VALUES
    ('CF-A', 'title', 'release_title', 'all', 1, 0),
    ('CF-A', 'lang', 'language', 'radarr', 0, 1),
    ('CF-A', 'source', 'source', 'all', 0, 0),
    ('CF-A', 'res', 'resolution', 'all', 0, 0),
    ('CF-A', 'qmod', 'quality_modifier', 'radarr', 0, 0),
    ('CF-A', 'rtype', 'release_type', 'sonarr', 0, 0),
    ('CF-A', 'flag', 'indexer_flag', 'all', 0, 0),
    ('CF-A', 'size', 'size', 'all', 0, 0),
    ('CF-A', 'year', 'year', 'all', 0, 0),
    ('CF-B', 'title', 'release_title', 'all', 0, 1),
    ('CF-B', 'size', 'size', 'all', 0, 0);

  INSERT INTO condition_patterns VALUES ('CF-A', 'title', 're-a'), ('CF-B', 'title', 're-b');
  INSERT INTO condition_languages VALUES ('CF-A', 'lang', 'French', 1);
  INSERT INTO condition_sources VALUES ('CF-A', 'source', 'bluray');
  INSERT INTO condition_resolutions VALUES ('CF-A', 'res', '2160p');
  INSERT INTO condition_quality_modifiers VALUES ('CF-A', 'qmod', 'remux');
  INSERT INTO condition_release_types VALUES ('CF-A', 'rtype', 'season_pack');
  INSERT INTO condition_indexer_flags VALUES ('CF-A', 'flag', 'freeleech');
  INSERT INTO condition_sizes VALUES ('CF-A', 'size', 100, NULL), ('CF-B', 'size', NULL, 900);
  INSERT INTO condition_years VALUES ('CF-A', 'year', 2000, 2010);
`;

const byName = <T extends { name: string }>(items: T[]): T[] => [...items].sort((a, b) => a.name.localeCompare(b.name));

Deno.test('getConditionsForEvaluation: maps every condition detail table for one format', async () => {
  const { cache, destroy } = createCacheFixture(PCD_SCHEMA_SQL + SEED_SQL);
  try {
    const conditions = byName(await getConditionsForEvaluation(cache, 'CF-A'));
    const get = (name: string) => conditions.find((c) => c.name === name)!;

    assertEquals(conditions.length, 9);
    assertEquals(get('title').patterns, [{ name: 're-a', pattern: 'AAA' }]);
    assertEquals(get('title').negate, true);
    assertEquals(get('lang').languages, [{ name: 'French', except: true }]);
    assertEquals(get('lang').required, true);
    assertEquals(get('lang').arrType, 'radarr');
    assertEquals(get('source').sources, ['bluray']);
    assertEquals(get('res').resolutions, ['2160p']);
    assertEquals(get('qmod').qualityModifiers, ['remux']);
    assertEquals(get('rtype').releaseTypes, ['season_pack']);
    assertEquals(get('flag').indexerFlags, ['freeleech']);
    assertEquals(get('size').size, { minBytes: 100, maxBytes: null });
    assertEquals(get('year').years, { minYear: 2000, maxYear: 2010 });
    assertEquals(get('title').size, undefined);

    const b = byName(await getConditionsForEvaluation(cache, 'CF-B'));
    assertEquals(b.find((c) => c.name === 'title')!.patterns, [{ name: 're-b', pattern: 'BBB' }]);
    assertEquals(b.find((c) => c.name === 'size')!.size, { minBytes: null, maxBytes: 900 });

    assertEquals(await getConditionsForEvaluation(cache, 'CF-Empty'), []);
  } finally {
    await destroy();
  }
});

Deno.test('getAllConditionsForEvaluation: matches the single-format loader per format', async () => {
  const { cache, destroy } = createCacheFixture(PCD_SCHEMA_SQL + SEED_SQL);
  try {
    const all = await getAllConditionsForEvaluation(cache);
    assertEquals(
      all.map((f) => f.name),
      ['CF-A', 'CF-B', 'CF-Empty']
    );
    for (const format of all) {
      assertEquals(byName(format.conditions), byName(await getConditionsForEvaluation(cache, format.name)));
    }
  } finally {
    await destroy();
  }
});

Deno.test('fetchCustomFormatFromPcd: reads the format row and the shared condition loader', async () => {
  const { cache, destroy } = createCacheFixture(PCD_SCHEMA_SQL + SEED_SQL);
  try {
    const format = await fetchCustomFormatFromPcd(cache, 'CF-A');
    assertEquals(format?.name, 'CF-A');
    assertEquals(format?.includeInRename, true);
    assertEquals(byName(format!.conditions), byName(await getConditionsForEvaluation(cache, 'CF-A')));

    const empty = await fetchCustomFormatFromPcd(cache, 'CF-Empty');
    assertEquals(empty?.includeInRename, false);
    assertEquals(empty?.conditions, []);

    assertEquals(await fetchCustomFormatFromPcd(cache, 'missing'), null);
  } finally {
    await destroy();
  }
});
