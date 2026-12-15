// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for server tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals, assertFalse } from '@std/assert';
import * as limits from '#lib/server/utils/arr/parser/limits.ts';
import { planParseBatches } from '#lib/server/utils/arr/parser/parseBatch.ts';

const PARSER_PORT = 57267;
const PARSER_VERSION = '2.0.0-go.parse-batch';
const DEFAULT_LIMITS = {
  maxItems: limits.PARSER_MAX_PARSE_BATCH_ITEMS,
  maxCharacters: limits.PARSER_MAX_PARSE_BATCH_CHARACTERS,
};
const REJECTED_TITLE = 'Rejected.Item.Title';
const FAILING_TITLE = 'Failing.Batch.Title';
const MISCOUNTED_TITLE = 'Miscounted.Batch.Title';

Deno.env.set('PARSER_HOST', '127.0.0.1');
Deno.env.set('PARSER_PORT', String(PARSER_PORT));

// Dynamic imports: config resolves PARSER_HOST/PARSER_PORT at module load.
const { logger } = await import('#logger/logger.ts');
const { parsedReleaseCacheQueries } = await import('#db/queries/parsedReleaseCache.ts');
const parserClient = await import('#lib/server/utils/arr/parser/client.ts');

type Item = { title: string; type: 'movie' | 'series' };

function movies(count: number, prefix = 'Title'): Item[] {
  return Array.from({ length: count }, (_, index) => ({ title: `${prefix}.${index}.1080p`, type: 'movie' }));
}

function parseResponse({ title, type }: Item) {
  return {
    title,
    type,
    source: 'WebDL',
    resolution: 1080,
    modifier: 'None',
    revision: { version: 1, real: 0, isRepack: false },
    languages: ['English'],
    releaseGroup: null,
    movieTitles: [],
    year: 0,
    edition: null,
    imdbId: null,
    tmdbId: 0,
    hardcodedSubs: null,
    releaseHash: null,
    episode: null,
  };
}

Deno.test('planParseBatches keeps order and stays inside every batch limit', () => {
  const items: Item[] = [
    ...movies(120),
    { title: 'x'.repeat(1001), type: 'movie' },
    // 1000 characters but 6 KB each once escaped, so body bytes bind before total characters.
    ...Array.from({ length: 40 }, (): Item => ({ title: '\u0001'.repeat(1000), type: 'series' })),
    ...Array.from({ length: 60 }, (): Item => ({ title: 'é'.repeat(1000), type: 'series' })),
  ];
  const { requests, skipped } = planParseBatches(items, DEFAULT_LIMITS);

  assertEquals(skipped, 1);
  assertEquals(
    requests.flat().map(({ index }) => index),
    items.map((_, index) => index).filter((index) => index !== 120)
  );
  for (const request of requests) {
    const body = JSON.stringify({ items: request.map(({ item }) => item) });
    assert(request.length <= DEFAULT_LIMITS.maxItems);
    assert(new TextEncoder().encode(body).length <= limits.PARSER_MAX_REQUEST_BODY_BYTES);
    assert(request.reduce((sum, { item }) => sum + [...item.title].length, 0) <= DEFAULT_LIMITS.maxCharacters);
  }
  assertEquals(planParseBatches(movies(50), DEFAULT_LIMITS).requests.length, 1);
  assertEquals(planParseBatches(movies(50), { ...DEFAULT_LIMITS, maxItems: 20 }).requests.length, 3);
  assertEquals(planParseBatches([], DEFAULT_LIMITS).requests.length, 0);
});

Deno.test('parser client batches uncached titles when the parser advertises /parse/batch', async (test) => {
  let envelope: Record<string, unknown> | undefined;
  let batches: Item[][] = [];
  let singleRequests = 0;
  const cache = new Map<string, string>();
  const logs: unknown[] = [];

  const originals = {
    warn: logger.warn,
    debug: logger.debug,
    get: parsedReleaseCacheQueries.get,
    set: parsedReleaseCacheQueries.set,
  };
  logger.warn = ((message, options) => {
    logs.push({ message, options });
    return Promise.resolve();
  }) as typeof logger.warn;
  logger.debug = (() => Promise.resolve()) as typeof logger.debug;
  parsedReleaseCacheQueries.get = (cacheKey, version) => {
    const parsed = cache.get(`${version}\0${cacheKey}`);
    return parsed === undefined
      ? undefined
      : { cache_key: cacheKey, parser_version: version, parsed_result: parsed, created_at: '' };
  };
  parsedReleaseCacheQueries.set = (cacheKey, version, parsed) => {
    cache.set(`${version}\0${cacheKey}`, parsed);
  };

  const server = Deno.serve({
    hostname: '127.0.0.1',
    port: PARSER_PORT,
    onListen() {},
    handler: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/health') {
        return Response.json({ status: 'healthy', version: PARSER_VERSION, limits: { envelope } });
      }
      const payload = await request.json();
      if (pathname === '/parse') {
        singleRequests += 1;
        return Response.json(parseResponse(payload));
      }
      const items: Item[] = payload.items;
      batches.push(items);
      const titles = items.map(({ title }) => title);
      if (titles.includes(FAILING_TITLE)) return new Response(null, { status: 413 });
      const results = items.map((item) =>
        item.title === REJECTED_TITLE
          ? { result: null, errorClass: 'request_timeout' }
          : { result: parseResponse(item), errorClass: null }
      );
      return Response.json({ results: titles.includes(MISCOUNTED_TITLE) ? results.slice(1) : results });
    },
  });

  const reset = (advertised?: Record<string, unknown>) => {
    envelope = advertised;
    batches = [];
    singleRequests = 0;
    cache.clear();
    logs.length = 0;
    parserClient.clearParserVersionCache();
  };
  const advertised = { maxParseBatchItems: 100, maxParseBatchCharacters: 50000 };

  try {
    await test.step('50 uncached titles take one request and are cached under the parser version', async () => {
      reset(advertised);
      const items = movies(50);
      const results = await parserClient.parseWithCacheBatch(items);
      assertEquals(batches, [items]);
      assertEquals(singleRequests, 0);
      for (const { title } of items) assertEquals(results.get(`${title}:movie`)?.title, title);
      assertEquals(new Set(cache.keys()), new Set(items.map(({ title }) => `${PARSER_VERSION}\0${title}:movie`)));

      await parserClient.parseWithCacheBatch(items);
      assertEquals(batches.length, 1, 'cached titles must not be requested again');
    });

    await test.step('chunks follow a smaller advertised limit and the app ceiling', async () => {
      reset({ ...advertised, maxParseBatchItems: 20 });
      await parserClient.parseWithCacheBatch(movies(50));
      assertEquals(batches.map((batch) => batch.length).sort(), [10, 20, 20]);

      reset({ ...advertised, maxParseBatchItems: 10_000 });
      await parserClient.parseWithCacheBatch(movies(150));
      assertEquals(batches.map((batch) => batch.length).sort(), [100, 50]);
    });

    await test.step('parsers without a usable batch route get single requests', async () => {
      for (const legacy of [
        undefined,
        {},
        { maxParseBatchItems: 100 },
        { ...advertised, maxParseBatchItems: 0 },
        { ...advertised, maxParseBatchCharacters: 999 },
      ]) {
        // Advertise first so a rollback has to clear the remembered limits.
        reset(advertised);
        await parserClient.isParserHealthy();
        reset(legacy);
        const results = await parserClient.parseWithCacheBatch(movies(3));
        assert([...results.values()].every((result) => result !== null));
        assertEquals([batches.length, singleRequests], [0, 3]);
      }
    });

    await test.step('a failed item or request affects only its own titles and is never cached', async () => {
      reset({ ...advertised, maxParseBatchItems: 2 });
      const titles = [
        'Ok.A',
        REJECTED_TITLE,
        'Lost.With.Batch',
        FAILING_TITLE,
        'Lost.By.Count',
        MISCOUNTED_TITLE,
        'Ok.B',
      ];
      const results = await parserClient.parseWithCacheBatch(titles.map((title) => ({ title, type: 'movie' })));
      const parsed = titles.filter((title) => results.get(`${title}:movie`));
      assertEquals(results.size, titles.length);
      assertEquals(parsed, ['Ok.A', 'Ok.B']);
      assertEquals(cache.size, 2);

      const serializedLogs = JSON.stringify(logs);
      for (const errorClass of ['request_timeout', 'ParserLimitExceeded', 'ParserRequestFailed']) {
        assert(serializedLogs.includes(errorClass), `missing ${errorClass}`);
      }
      for (const title of titles) assertFalse(serializedLogs.includes(title), 'logs leaked a title');
    });
  } finally {
    parserClient.clearParserVersionCache();
    logger.warn = originals.warn;
    logger.debug = originals.debug;
    parsedReleaseCacheQueries.get = originals.get;
    parsedReleaseCacheQueries.set = originals.set;
    await server.shutdown();
  }
});
