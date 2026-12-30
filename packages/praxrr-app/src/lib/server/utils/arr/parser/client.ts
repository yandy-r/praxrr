/**
 * Parser Service Client
 * Calls the parser microservice with optional caching.
 *
 * Requests go through `transport.ts`, which caps concurrency below the parser's
 * admission limits and honors `Retry-After`. Batch parsing and matching are split
 * into requests that stay inside the parser's measured envelope (see `limits.ts`).
 */

import { logger } from '#logger/logger.ts';
import { fetchPatternMatchesChunked } from './patternMatchBatch.ts';
import { fetchParseResultsChunked } from './parseBatch.ts';
import { toParseResult } from './parseResult.ts';
import { getClient, getParseBatchLimits, type ParseItem } from './transport.ts';
import { parsedReleaseCacheQueries } from '#db/queries/parsedReleaseCache.ts';
import { patternMatchCacheQueries, getPatternMatchCacheNamespace } from '#db/queries/patternMatchCache.ts';
import type { QualityInfo, ParseResult, MediaType } from './types.ts';

// Last successfully observed parser behavior version. Cache callers refresh it
// per request so parser restarts and runtime rollbacks cannot reuse another
// implementation's entries; health probes also record it.
let cachedParserVersion: string | null = null;

/** Remember a behavior version reported by `/health`; returns it when valid. */
function recordParserVersion(version: unknown): string | null {
  if (typeof version !== 'string' || version.length === 0) {
    return null;
  }
  cachedParserVersion = version;
  return version;
}

/**
 * Parse a release title - returns quality, resolution, modifier, revision, and languages
 * @param title - The release title to parse
 * @param type - The media type: 'movie' or 'series'
 */
export async function parse(title: string, type: MediaType): Promise<ParseResult> {
  return toParseResult(await getClient().parse(title, type));
}

/**
 * Parse quality info from a release title (legacy - use parse() for full results)
 */
export async function parseQuality(title: string, type: MediaType): Promise<QualityInfo> {
  const result = await parse(title, type);
  return {
    source: result.source,
    resolution: result.resolution,
    modifier: result.modifier,
    revision: result.revision,
  };
}

/**
 * Check parser service health. `timeoutMs` bounds network I/O, including reading the response.
 */
export async function isParserHealthy(timeoutMs?: number): Promise<boolean> {
  try {
    const data = await getClient().health(timeoutMs);
    recordParserVersion(data.version);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get the last observed parser version, calling `/health` only when none is known.
 * The result may be stale; cache readers and writers use `refreshParserVersion()`.
 */
export async function getParserVersion(): Promise<string | null> {
  if (cachedParserVersion) {
    return cachedParserVersion;
  }

  return await refreshParserVersion();
}

/**
 * Refresh the parser behavior version from health.
 *
 * On a transient outage, the last successfully observed version remains in
 * memory so match-cache callers may return entries already proven for that
 * behavior, but the refresh itself returns null. That prevents misses from
 * being written under a potentially stale namespace.
 */
export async function refreshParserVersion(timeoutMs?: number): Promise<string | null> {
  try {
    const data = await getClient().health(timeoutMs);
    const version = recordParserVersion(data.version);
    if (!version) {
      throw new Error('Parser health response omitted behavior version');
    }
    await logger.debug(`Parser version: ${version}`, {
      source: 'ParserClient',
    });
    return version;
  } catch {
    await logger.warn('Failed to connect to parser service', {
      source: 'ParserClient',
      meta: { errorClass: 'ParserUnavailable' },
    });
    return null;
  }
}

/**
 * Clear the cached parser version
 * Call this if you need to re-fetch the version (e.g., after parser restart)
 */
export function clearParserVersionCache(): void {
  cachedParserVersion = null;
}

/**
 * Generate cache key for a release title
 */
function getCacheKey(title: string, type: MediaType): string {
  return `${title}:${type}`;
}

function parserRequestFailureMeta(titleLength: number, type: MediaType) {
  return { titleLength, type, errorClass: 'ParserRequestFailed' };
}

/**
 * Parse a release title with caching
 * First checks the cache, falls back to parser service on miss
 * Automatically handles version invalidation
 *
 * @param title - The release title to parse
 * @param type - The media type: 'movie' or 'series'
 * @returns ParseResult or null if parser unavailable
 */
export async function parseWithCache(title: string, type: MediaType): Promise<ParseResult | null> {
  const results = await parseWithCacheBatch([{ title, type }]);
  return results.get(getCacheKey(title, type)) ?? null;
}

interface UncachedParseItem extends ParseItem {
  cacheKey: string;
}

async function parseUncachedItem(item: UncachedParseItem): Promise<{ cacheKey: string; result: ParseResult | null }> {
  try {
    return { cacheKey: item.cacheKey, result: await parse(item.title, item.type) };
  } catch {
    await logger.warn('Failed to parse release title in batch parser cache', {
      source: 'ParserCache',
      meta: parserRequestFailureMeta(item.title.length, item.type),
    });
    return { cacheKey: item.cacheKey, result: null };
  }
}

/**
 * Parse cache misses. Parsers that advertise `/parse/batch` get envelope-sized
 * batches; older or rolled-back ones get one `/parse` request per title.
 */
async function parseUncachedItems(
  items: UncachedParseItem[]
): Promise<Array<{ cacheKey: string; result: ParseResult | null }>> {
  const batchLimits = getParseBatchLimits();
  if (!batchLimits) {
    return await Promise.all(items.map(parseUncachedItem));
  }
  const client = getClient();
  const results = await fetchParseResultsChunked(items, batchLimits, (chunk) => client.parseBatch(chunk));
  return items.map(({ cacheKey }, index) => ({ cacheKey, result: results[index] }));
}

/**
 * Parse multiple release titles with caching (batch operation)
 * More efficient than calling parseWithCache in a loop. Uncached titles are
 * requested together but gated by the shared parser request limiter.
 *
 * The parser behavior version is refreshed from `/health` at the start of every
 * batch and confirmed again after parsing. Results are cached only when both
 * reads report the same version, so an upgrade or rollback can never store one
 * implementation's output under another implementation's namespace. When the
 * refresh fails, entries already proven for the last known version may still be
 * served, but misses are neither parsed nor written.
 *
 * @param items - Array of { title, type } to parse
 * @returns Map of cache key to ParseResult (null for failures)
 */
export async function parseWithCacheBatch(
  items: Array<{ title: string; type: MediaType }>
): Promise<Map<string, ParseResult | null>> {
  const results = new Map<string, ParseResult | null>();

  const refreshedParserVersion = await refreshParserVersion();
  const parserVersion = refreshedParserVersion ?? cachedParserVersion;
  if (!parserVersion) {
    // Parser not available - return all nulls
    await logger.debug(`Parser unavailable, skipping ${items.length} items`, {
      source: 'ParserCache',
    });
    for (const item of items) {
      results.set(getCacheKey(item.title, item.type), null);
    }
    return results;
  }

  // Separate cached vs uncached
  const uncached: UncachedParseItem[] = [];

  for (const item of items) {
    const cacheKey = getCacheKey(item.title, item.type);
    const cached = parsedReleaseCacheQueries.get(cacheKey, parserVersion);

    if (cached) {
      results.set(cacheKey, JSON.parse(cached.parsed_result) as ParseResult);
    } else {
      uncached.push({ ...item, cacheKey });
    }
  }

  const cacheHits = items.length - uncached.length;

  // A failed health refresh may serve entries from the last proven namespace,
  // but it must never parse or write misses there: the service could have
  // restarted with a different behavior version while health was unavailable.
  if (!refreshedParserVersion) {
    for (const item of uncached) {
      results.set(item.cacheKey, null);
    }
    return results;
  }

  // Parse uncached items; the shared limiter bounds how many are in flight
  let stored = 0;
  if (uncached.length > 0) {
    const parsed = await parseUncachedItems(uncached);
    for (const { cacheKey, result } of parsed) {
      results.set(cacheKey, result);
    }

    // Only persist under a version confirmed on both sides of the parse calls.
    const confirmedParserVersion = await refreshParserVersion();
    if (confirmedParserVersion === refreshedParserVersion) {
      for (const { cacheKey, result } of parsed) {
        if (result) {
          parsedReleaseCacheQueries.set(cacheKey, refreshedParserVersion, JSON.stringify(result));
          stored += 1;
        }
      }
    } else {
      await logger.warn('Parser version changed during parse batch; skipping cache writes', {
        source: 'ParserCache',
        meta: { before: refreshedParserVersion, after: confirmedParserVersion, parsed: uncached.length },
      });
    }
  }

  await logger.debug(`Parsed ${items.length} releases: ${cacheHits} cache hits, ${uncached.length} parsed`, {
    source: 'ParserCache',
    meta: { total: items.length, cacheHits, parsed: uncached.length, stored, version: parserVersion },
  });

  return results;
}

/** Default age cap (days) for `pattern_match_cache` entries whose pattern-set hash may be stale. */
export const DEFAULT_PATTERN_MATCH_CACHE_MAX_AGE_DAYS = 30;

export interface ParserCacheCleanupOptions {
  /** Age cap (in days) for `pattern_match_cache` entries. Defaults to {@link DEFAULT_PATTERN_MATCH_CACHE_MAX_AGE_DAYS}. */
  patternMaxAgeDays?: number;
  /** Optional timeout (ms) for the `/health` behavior-version probe. */
  healthTimeoutMs?: number;
}

/**
 * Clean up stale parser cache entries across `parsed_release_cache` and `pattern_match_cache`.
 *
 * Evicts parse rows from other parser versions, pattern rows outside the current
 * `v1:<version>:` namespace, and pattern rows older than `patternMaxAgeDays`. Skips both
 * tables when the parser is unavailable so proven entries are never evicted blindly.
 */
export async function cleanupOldCacheEntries(options?: ParserCacheCleanupOptions): Promise<number> {
  // Never delete other namespaces based on a stale in-memory version.
  const parserVersion = await refreshParserVersion(options?.healthTimeoutMs);
  if (!parserVersion) {
    return 0;
  }

  const patternMaxAgeDays = options?.patternMaxAgeDays ?? DEFAULT_PATTERN_MATCH_CACHE_MAX_AGE_DAYS;
  const parsedDeleted = parsedReleaseCacheQueries.deleteOldVersions(parserVersion);
  const patternOldVersionDeleted = patternMatchCacheQueries.deleteOldVersions(parserVersion);
  const patternAgedDeleted = patternMatchCacheQueries.deleteOlderThan(patternMaxAgeDays);
  const deleted = parsedDeleted + patternOldVersionDeleted + patternAgedDeleted;

  if (deleted > 0) {
    await logger.info(`Cleaned up ${deleted} stale parser cache entries`, {
      source: 'ParserCache',
      meta: {
        deleted,
        parsedDeleted,
        patternOldVersionDeleted,
        patternAgedDeleted,
        patternMaxAgeDays,
        currentVersion: parserVersion,
      },
    });
  }
  return deleted;
}

/**
 * Match multiple regex patterns against a text string using .NET regex
 * This ensures patterns work exactly as they do in Sonarr/Radarr
 *
 * @param text - The text to match against (e.g., release title)
 * @param patterns - Array of regex patterns to test
 * @returns Map of pattern -> matched (true/false), or null if parser unavailable
 */
export async function matchPatterns(text: string, patterns: string[]): Promise<Map<string, boolean> | null> {
  if (patterns.length === 0) {
    return new Map();
  }

  try {
    const data = await getClient().match(text, patterns);
    return new Map(Object.entries(data.results));
  } catch {
    await logger.warn('Failed to connect to parser for pattern matching', {
      source: 'ParserClient',
      meta: { errorClass: 'ParserRequestFailed' },
    });
    return null;
  }
}

/**
 * Compute a hash of patterns for cache invalidation
 * Uses Web Crypto API (built into Deno)
 */
async function hashPatterns(patterns: string[]): Promise<string> {
  const sorted = [...patterns].sort();
  const data = new TextEncoder().encode(sorted.join('\n'));
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}
/**
 * Match multiple texts against patterns with caching
 * Uncached texts are split into envelope-sized `/match/batch` requests. Only
 * texts whose every request succeeded are returned and cached; texts or
 * patterns over the parser's size limits are never sent (such texts are
 * absent from the result, such patterns absent from every text's map).
 * Results are cached keyed by title + patterns hash
 * Cache automatically invalidates when patterns change
 *
 * @param texts - Array of texts to match (e.g., release titles)
 * @param patterns - Array of regex patterns to test
 * @returns Map of text -> (pattern -> matched), or null if nothing could be returned
 */
export async function matchPatternsBatch(
  texts: string[],
  patterns: string[]
): Promise<Map<string, Map<string, boolean>> | null> {
  if (texts.length === 0 || patterns.length === 0) {
    return new Map();
  }

  // Refresh before selecting a namespace so a restart, upgrade, or rollback
  // cannot consume results produced by another parser behavior version.
  const refreshedParserVersion = await refreshParserVersion();
  const parserVersion = refreshedParserVersion ?? cachedParserVersion;
  if (!parserVersion) {
    return null;
  }

  const patternsHash = await hashPatterns(patterns);
  const cacheNamespace = getPatternMatchCacheNamespace(parserVersion, patternsHash);

  const cachedResults = patternMatchCacheQueries.getBatch(texts, cacheNamespace);
  const results = new Map<string, Map<string, boolean>>();
  const uncachedTexts: string[] = [];

  for (const text of texts) {
    const cached = cachedResults.get(text);
    if (cached) {
      const parsed = JSON.parse(cached) as Record<string, boolean>;
      results.set(text, new Map(Object.entries(parsed)));
    } else {
      uncachedTexts.push(text);
    }
  }

  const cacheHits = texts.length - uncachedTexts.length;

  // If all cached, return immediately
  if (uncachedTexts.length === 0) {
    await logger.debug(`Pattern match: ${texts.length} cache hits, 0 computed`, {
      source: 'PatternMatchCache',
      meta: { total: texts.length, cacheHits, cacheNamespace },
    });
    return results;
  }

  // A failed health refresh may read entries from the last proven namespace,
  // but it must never compute or write misses there: the service could have
  // restarted with a different behavior version while health was unavailable.
  if (!refreshedParserVersion) {
    return cacheHits > 0 ? results : null;
  }

  // Fetch uncached results from parser in envelope-sized requests; only complete texts come back
  const client = getClient();
  const fetchedResults = await fetchPatternMatchesChunked(uncachedTexts, patterns, (chunkTexts, chunkPatterns) =>
    client.matchBatch(chunkTexts, chunkPatterns)
  );
  if (fetchedResults.size === 0) {
    // Parser unavailable or every request failed - return partial results if any
    if (cacheHits > 0) {
      await logger.debug(`Pattern match: ${cacheHits} cache hits, parser unavailable for ${uncachedTexts.length}`, {
        source: 'PatternMatchCache',
        meta: { total: texts.length, cacheHits, uncached: uncachedTexts.length },
      });
      return results;
    }
    return null;
  }

  // Store new results in cache and add to return map
  const toCache: Array<{ title: string; matchResults: string }> = [];
  for (const [text, patternMatches] of fetchedResults) {
    results.set(text, patternMatches);
    const obj: Record<string, boolean> = {};
    for (const [pattern, matched] of patternMatches) {
      obj[pattern] = matched;
    }
    toCache.push({ title: text, matchResults: JSON.stringify(obj) });
  }

  // Batch insert into cache
  if (toCache.length > 0) {
    patternMatchCacheQueries.setBatch(toCache, cacheNamespace);
  }

  await logger.debug(`Pattern match: ${cacheHits} cache hits, ${fetchedResults.size} computed`, {
    source: 'PatternMatchCache',
    meta: {
      total: texts.length,
      cacheHits,
      computed: fetchedResults.size,
      incomplete: new Set(uncachedTexts).size - fetchedResults.size,
      cacheNamespace,
    },
  });

  return results;
}
