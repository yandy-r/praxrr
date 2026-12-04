// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assertEquals } from '@std/assert';
import { regex101CacheQueries } from '$db/queries/regex101Cache.ts';
import { getClient } from '$lib/server/utils/arr/parser/transport.ts';
import { GET, type Regex101Response } from '../../routes/api/regex101/[id]/+server.ts';

const id = 'example/2';
const snippet = {
  permalinkFragment: 'example',
  version: 2,
  regex: '^one$',
  flags: 'i',
  flavor: 'pcre2',
  unitTests: [
    { description: 'One matches', testString: 'one', criteria: 'DOES_MATCH' },
    {
      description: 'Two does not match',
      testString: 'two',
      criteria: 'DOES_NOT_MATCH',
    },
  ],
} satisfies Regex101Response;

type ParserMatch = ReturnType<typeof getClient>['match'];

async function withRegex101Route(
  test: (route: {
    fetchSnippet: () => Promise<Regex101Response>;
    fetchedUrls: string[];
    cache: Map<string, string>;
    matchWith: (match: ParserMatch) => void;
  }) => Promise<void>
): Promise<void> {
  const parser = getClient();
  const originalMatch = parser.match;
  const { get, set } = regex101CacheQueries;
  const cache = new Map<string, string>();
  const fetchedUrls: string[] = [];

  regex101CacheQueries.get = (key) => {
    const response = cache.get(key);
    return response === undefined ? undefined : { regex101_id: key, response, fetched_at: '' };
  };
  regex101CacheQueries.set = (key, response) => {
    cache.set(key, response);
  };

  const fetch: typeof globalThis.fetch = (input) => {
    fetchedUrls.push(String(input));
    return Promise.resolve(Response.json(snippet));
  };
  const fetchSnippet = async (): Promise<Regex101Response> => {
    const response = await GET({ params: { id }, fetch } as Parameters<typeof GET>[0]);
    assertEquals(response.status, 200);
    return await response.json();
  };

  try {
    await test({
      fetchSnippet,
      fetchedUrls,
      cache,
      matchWith: (match) => {
        parser.match = match;
      },
    });
  } finally {
    parser.match = originalMatch;
    regex101CacheQueries.get = get;
    regex101CacheQueries.set = set;
  }
}

const parserUnavailable = () => Promise.reject(new Error('Parser unavailable'));

Deno.test('regex101 reuses the fetched snippet and evaluates tests with the current parser', async () => {
  await withRegex101Route(async ({ fetchSnippet, fetchedUrls, cache, matchWith }) => {
    matchWith((text) => Promise.resolve({ results: { [snippet.regex]: text === 'one' } }));
    const first = await fetchSnippet();

    matchWith((text) => Promise.resolve({ results: { [snippet.regex]: text === 'two' } }));
    const second = await fetchSnippet();

    assertEquals(first.unitTests, [
      { ...snippet.unitTests[0], actual: true, passed: true },
      { ...snippet.unitTests[1], actual: false, passed: true },
    ]);
    assertEquals(second.unitTests, [
      { ...snippet.unitTests[0], actual: false, passed: false },
      { ...snippet.unitTests[1], actual: true, passed: false },
    ]);
    assertEquals(fetchedUrls, ['https://regex101.com/api/regex/example/2']);
    assertEquals(JSON.parse(cache.get(id) ?? 'null'), snippet);
  });
});

Deno.test('regex101 retries unevaluated tests after a parser outage without refetching the snippet', async () => {
  await withRegex101Route(async ({ fetchSnippet, fetchedUrls, cache, matchWith }) => {
    matchWith(parserUnavailable);
    assertEquals(await fetchSnippet(), snippet);
    assertEquals(JSON.parse(cache.get(id) ?? 'null'), snippet);

    matchWith((text) => Promise.resolve({ results: { [snippet.regex]: text === 'one' } }));
    const recovered = await fetchSnippet();
    assertEquals(recovered.unitTests, [
      { ...snippet.unitTests[0], actual: true, passed: true },
      { ...snippet.unitTests[1], actual: false, passed: true },
    ]);
    assertEquals(fetchedUrls.length, 1);
  });
});

Deno.test('regex101 drops legacy cached outcomes even while the parser is unavailable', async () => {
  await withRegex101Route(async ({ fetchSnippet, fetchedUrls, cache, matchWith }) => {
    const [first, second] = snippet.unitTests;
    cache.set(
      id,
      JSON.stringify({
        ...snippet,
        unitTests: [{ ...first, actual: true, passed: true }, second],
      })
    );
    matchWith(parserUnavailable);

    assertEquals(await fetchSnippet(), snippet);
    assertEquals(JSON.parse(cache.get(id) ?? 'null'), snippet);
    assertEquals(fetchedUrls, []);
  });
});
