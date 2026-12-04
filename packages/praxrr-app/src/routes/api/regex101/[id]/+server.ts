import { error, json, type RequestHandler } from '@sveltejs/kit';
import { regex101CacheQueries } from '$db/queries/regex101Cache.ts';
import { matchPatterns } from '$lib/server/utils/arr/parser/client.ts';
import { logger } from '$logger/logger.ts';

interface Regex101TestDefinition {
  description: string;
  testString: string;
  criteria: 'DOES_MATCH' | 'DOES_NOT_MATCH';
}

export interface Regex101UnitTest extends Regex101TestDefinition {
  actual?: boolean;
  passed?: boolean;
}

interface Regex101Snippet {
  permalinkFragment: string;
  version: number;
  regex: string;
  flags: string;
  flavor: string;
  unitTests: Regex101TestDefinition[];
}

export interface Regex101Response extends Regex101Snippet {
  unitTests: Regex101UnitTest[];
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

function getCachedSnippet(id: string): Regex101Snippet | undefined {
  const cached = regex101CacheQueries.get(id);
  if (!cached) return undefined;

  const snippet: Regex101Response = JSON.parse(cached.response);
  if (!snippet.unitTests.some((test) => 'actual' in test || 'passed' in test)) {
    return snippet;
  }

  // Older entries stored parser outcomes alongside the snippet.
  const unitTests = snippet.unitTests.map(({ description, testString, criteria }) => ({
    description,
    testString,
    criteria,
  }));
  const cleaned = { ...snippet, unitTests };
  regex101CacheQueries.set(id, JSON.stringify(cleaned));
  return cleaned;
}

async function fetchSnippet(id: string, fetch: typeof globalThis.fetch): Promise<Regex101Snippet> {
  await logger.debug('regex101 cache miss', {
    source: 'Regex101API',
    meta: { id },
  });

  // Handle ID with optional version (e.g., "ABC123" or "ABC123/1")
  const [regexId, version] = id.split('/');

  const url = version
    ? `https://regex101.com/api/regex/${regexId}/${version}`
    : `https://regex101.com/api/regex/${regexId}`;

  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Praxrr/1.0',
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw error(404, 'Regex not found on regex101');
    }
    throw error(response.status, `Failed to fetch from regex101: ${response.statusText}`);
  }

  const data = await response.json();
  await logger.debug('regex101 API response', {
    source: 'Regex101API',
    meta: data,
  });

  const unitTests: Regex101TestDefinition[] = (data.unitTests || []).map((test: Record<string, unknown>) => ({
    description: test.description || '',
    testString: test.testString || '',
    criteria: (test.criteria as string) || 'DOES_MATCH',
  }));

  const snippet: Regex101Snippet = {
    permalinkFragment: data.permalinkFragment,
    version: data.version,
    regex: data.regex,
    flags: data.flags || '',
    flavor: data.flavor || 'pcre2',
    unitTests,
  };

  regex101CacheQueries.set(id, JSON.stringify(snippet));
  return snippet;
}

/**
 * GET /api/regex101/{id}
 *
 * Load the regex101 snippet and evaluate its tests with the current parser.
 */
export const GET: RequestHandler<{ id: string }> = async ({ params, fetch }) => {
  const { id } = params;
  if (!id) {
    throw error(400, 'Missing regex101 ID');
  }

  const cached = getCachedSnippet(id);
  try {
    const snippet = cached ?? (await fetchSnippet(id, fetch));
    const unitTests = await runRegexTests(snippet.regex, snippet.unitTests);
    return json({ ...snippet, unitTests });
  } catch (err) {
    if (err && typeof err === 'object' && 'status' in err) {
      throw err;
    }
    throw error(500, `Failed to fetch regex101 data: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }
};
