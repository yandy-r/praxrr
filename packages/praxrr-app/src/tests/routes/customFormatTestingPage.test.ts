// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assertEquals } from '@std/assert';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { patternMatchCacheQueries } from '#db/queries/patternMatchCache.ts';
import { clearParserVersionCache } from '#lib/server/utils/arr/parser/client.ts';
import { getClient } from '#lib/server/utils/arr/parser/transport.ts';
import { withScopedCache } from '#pcd/database/registry.ts';
import { load, type TestWithResult } from '../../routes/custom-formats/[databaseId]/[id]/testing/+page.server.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';
import { createCacheFixture } from '../helpers/pcdCacheFixture.ts';

const databaseId = 7004;
const matchingTitle = 'Movie.2024.1080p.BONUS-GROUP';
const nonmatchingTitle = 'Movie.2024.1080p.STANDARD-GROUP';
const pattern = '(?>BONUS)';
const schema = Deno.readTextFileSync(new URL('../../../../praxrr-schema/ops/0.schema.sql', import.meta.url));

Deno.test('custom format testing page batches parser matches for saved tests', async (t) => {
  const fixture = createCacheFixture(`${schema}
    INSERT INTO custom_formats (id, name) VALUES (1, 'Bonus');
    INSERT INTO regular_expressions (name, pattern) VALUES ('Bonus regex', '${pattern}');
    INSERT INTO custom_format_conditions (custom_format_name, name, type, arr_type, negate, required)
    VALUES ('Bonus', 'Bonus title', 'release_title', 'all', 0, 1);
    INSERT INTO condition_patterns (custom_format_name, condition_name, regular_expression_name)
    VALUES ('Bonus', 'Bonus title', 'Bonus regex');
    INSERT INTO custom_format_tests (custom_format_name, title, type, should_match)
    VALUES ('Bonus', '${matchingTitle}', 'movie', 1), ('Bonus', '${nonmatchingTitle}', 'movie', 0);
  `);

  const restoreLogger = withNoopLogger();
  const parser = getClient();
  const original = {
    getById: databaseInstancesQueries.getById,
    getBatch: patternMatchCacheQueries.getBatch,
    setBatch: patternMatchCacheQueries.setBatch,
    health: parser.health,
    parse: parser.parse,
    matchBatch: parser.matchBatch,
  };
  const matchRequests: Array<{ texts: string[]; patterns: string[] }> = [];
  let parserAvailable = true;

  databaseInstancesQueries.getById = (id) =>
    id === databaseId
      ? {
          id,
          uuid: 'custom-format-testing-fixture',
          name: 'Custom Format Testing',
          repository_url: 'https://example.invalid/pcd',
          local_path: '/unused',
          sync_strategy: 0,
          auto_pull: 0,
          enabled: 1,
          personal_access_token: null,
          is_private: 0,
          local_ops_enabled: 0,
          git_user_name: null,
          git_user_email: null,
          conflict_strategy: 'override',
          last_synced_at: null,
          created_at: '',
          updated_at: '',
        }
      : undefined;
  patternMatchCacheQueries.getBatch = () => new Map();
  patternMatchCacheQueries.setBatch = () => {};
  parser.health = () =>
    parserAvailable
      ? Promise.resolve({ status: 'ok', version: 'custom-format-testing-fixture' })
      : Promise.reject(new Error('Parser unavailable'));
  parser.parse = (title, type) =>
    Promise.resolve({
      title,
      type,
      source: 'WEBDL',
      resolution: 1080,
      modifier: 'None',
      revision: { version: 1, real: 0, isRepack: false },
      languages: [],
      releaseGroup: 'GROUP',
      movieTitles: ['Movie'],
      year: 2024,
      edition: null,
      imdbId: null,
      tmdbId: 0,
      hardcodedSubs: null,
      releaseHash: null,
      episode: null,
    });
  parser.matchBatch = (texts, patterns) => {
    matchRequests.push({ texts, patterns });
    return Promise.resolve({
      results: { [matchingTitle]: { [pattern]: true }, [nonmatchingTitle]: { [pattern]: false } },
    });
  };

  const loadPage = () =>
    withScopedCache(databaseId, fixture.cache, async () => {
      const event: Partial<Parameters<typeof load>[0]> = { params: { databaseId: String(databaseId), id: '1' } };
      const page = (await load(event as Parameters<typeof load>[0])) as {
        parserAvailable: boolean;
        tests: TestWithResult[];
      };
      return {
        parserAvailable: page.parserAvailable,
        tests: page.tests.map(({ title, actual_match, result }) => ({ title, actual_match, result })),
      };
    });

  try {
    await t.step('uses a single batch and keeps each title’s .NET regex result', async () => {
      assertEquals(await loadPage(), {
        parserAvailable: true,
        tests: [
          { title: matchingTitle, actual_match: true, result: 'pass' },
          { title: nonmatchingTitle, actual_match: false, result: 'pass' },
        ],
      });
      assertEquals(matchRequests, [{ texts: [matchingTitle, nonmatchingTitle], patterns: [pattern] }]);
    });

    await t.step('reports unknown results when the parser is unavailable', async () => {
      parserAvailable = false;
      matchRequests.length = 0;
      assertEquals(await loadPage(), {
        parserAvailable: false,
        tests: [
          { title: matchingTitle, actual_match: null, result: 'unknown' },
          { title: nonmatchingTitle, actual_match: null, result: 'unknown' },
        ],
      });
      assertEquals(matchRequests, []);
    });
  } finally {
    Object.assign(parser, { health: original.health, parse: original.parse, matchBatch: original.matchBatch });
    Object.assign(patternMatchCacheQueries, { getBatch: original.getBatch, setBatch: original.setBatch });
    databaseInstancesQueries.getById = original.getById;
    clearParserVersionCache();
    restoreLogger();
    await fixture.destroy();
  }
});
