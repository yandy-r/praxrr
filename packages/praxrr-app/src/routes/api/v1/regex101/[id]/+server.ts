import { json, type RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { regex101CacheQueries } from '#db/queries/regex101Cache.ts';
import { matchPatterns } from '#lib/server/utils/arr/parser/client.ts';
import { logger } from '#logger/logger.ts';
import { isRecord } from '#shared/utils/isRecord.ts';

type Regex101Criteria = components['schemas']['Regex101Criteria'];
type Regex101UnitTest = components['schemas']['Regex101UnitTest'];
type Regex101Response = components['schemas']['Regex101Response'];
type ErrorResponse = components['schemas']['ErrorResponse'];

interface Regex101TestDefinition {
  description: string;
  testString: string;
  criteria: Regex101Criteria;
}

interface Regex101Snippet {
  permalinkFragment: string;
  version: number;
  regex: string;
  flags: string;
  flavor: string;
  unitTests: Regex101TestDefinition[];
}

type FetchSnippetResult = { ok: true; snippet: Regex101Snippet } | { ok: false; status: number; error: string };

const REGEX101_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}(?:\/[0-9]{1,10})?$/;
const REGEX101_FETCH_TIMEOUT_MS = 10_000;

function fail(status: number, error: string): Response {
  return json({ error } satisfies ErrorResponse, { status });
}

/**
 * Run regex tests using the parser service (.NET regex engine). Requests go through the
 * parser client, which caps concurrency, retries busy responses, and logs content-free
 * failures; a failed test is returned without `actual`/`passed`.
 */
async function runRegexTests(pattern: string, tests: Regex101TestDefinition[]): Promise<Regex101UnitTest[]> {
  return await Promise.all(
    tests.map(async (test) => {
      // matchPatterns never throws; null means the parser request failed.
      const results = await matchPatterns(test.testString, [pattern]);
      if (!results) {
        return { ...test };
      }

      const matched = results.get(pattern) ?? false;
      const shouldMatch = test.criteria === 'DOES_MATCH';

      return {
        ...test,
        actual: matched,
        passed: matched === shouldMatch,
      };
    })
  );
}

function decodeSnippet(text: string): Regex101Snippet | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    if (err instanceof SyntaxError) return undefined;
    throw err;
  }

  if (!isRecord(data)) return undefined;
  const { permalinkFragment, version, regex, flags, flavor, unitTests } = data;
  if (
    typeof permalinkFragment !== 'string' ||
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    typeof regex !== 'string' ||
    (flags != null && typeof flags !== 'string') ||
    (flavor != null && typeof flavor !== 'string') ||
    (unitTests != null && !Array.isArray(unitTests))
  ) {
    return undefined;
  }

  const tests: Regex101TestDefinition[] = [];
  for (const test of unitTests ?? []) {
    if (!isRecord(test)) return undefined;
    const { description, testString, criteria } = test;
    if (
      (description != null && typeof description !== 'string') ||
      (testString != null && typeof testString !== 'string') ||
      (criteria != null && typeof criteria !== 'string')
    ) {
      return undefined;
    }

    const expected = criteria || 'DOES_MATCH';
    // regex101 also supports assertions that the parser's boolean match result cannot evaluate.
    if (expected !== 'DOES_MATCH' && expected !== 'DOES_NOT_MATCH') continue;
    tests.push({ description: description ?? '', testString: testString ?? '', criteria: expected });
  }

  return { permalinkFragment, version, regex, flags: flags ?? '', flavor: flavor || 'pcre2', unitTests: tests };
}

function getCachedSnippet(id: string): Regex101Snippet | undefined {
  const cached = regex101CacheQueries.get(id);
  if (!cached) return undefined;

  const snippet = decodeSnippet(cached.response);
  if (!snippet) return undefined;

  // Rewrite legacy entries to drop saved parser outcomes.
  const normalized = JSON.stringify(snippet);
  if (normalized !== cached.response) {
    regex101CacheQueries.set(id, normalized);
  }
  return snippet;
}

async function fetchSnippet(id: string, fetch: typeof globalThis.fetch): Promise<FetchSnippetResult> {
  await logger.debug('regex101 cache miss', {
    source: 'Regex101API',
    meta: { id },
  });

  // Handle ID with optional version (e.g., "ABC123" or "ABC123/1")
  const [regexId, version] = id.split('/');

  const url = version
    ? `https://regex101.com/api/regex/${encodeURIComponent(regexId)}/${encodeURIComponent(version)}`
    : `https://regex101.com/api/regex/${encodeURIComponent(regexId)}`;

  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Praxrr/1.0',
    },
    signal: AbortSignal.timeout(REGEX101_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 404) {
      return { ok: false, status: 404, error: 'Regex not found on regex101' };
    }
    await logger.warn('Upstream regex101 request failed', {
      source: 'Regex101API',
      meta: { id, status: response.status, statusText: response.statusText },
    });
    return { ok: false, status: 502, error: `Failed to fetch from regex101 (HTTP ${response.status})` };
  }

  const snippet = decodeSnippet(await response.text());
  if (!snippet) {
    return { ok: false, status: 502, error: 'Invalid regex101 snippet' };
  }

  regex101CacheQueries.set(id, JSON.stringify(snippet));
  return { ok: true, snippet };
}

/**
 * GET /api/v1/regex101/{id}
 *
 * Load the regex101 snippet and evaluate its tests with the current parser.
 */
export const GET: RequestHandler<{ id: string }> = async ({ params, fetch }) => {
  const { id } = params;
  if (!id) {
    return fail(400, 'Missing regex101 ID');
  }
  if (!REGEX101_ID_PATTERN.test(id)) {
    return fail(400, 'Invalid regex101 ID');
  }

  const cached = getCachedSnippet(id);
  try {
    let snippet: Regex101Snippet;
    if (cached) {
      snippet = cached;
    } else {
      const fetched = await fetchSnippet(id, fetch);
      if (!fetched.ok) {
        return fail(fetched.status, fetched.error);
      }
      snippet = fetched.snippet;
    }

    const unitTests = await runRegexTests(snippet.regex, snippet.unitTests);
    const body: Regex101Response = { ...snippet, unitTests };
    return json(body);
  } catch (err) {
    await logger.error('Failed to fetch regex101 data', {
      source: 'Regex101API',
      meta: { id, error: err instanceof Error ? err.message : String(err) },
    });
    return fail(500, 'Failed to fetch regex101 data');
  }
};
