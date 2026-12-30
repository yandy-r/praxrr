/**
 * Parser service HTTP transport.
 *
 * Non-health requests share a FIFO limiter. Regex requests also take a
 * matcher slot. Both limits are sized from health within the app's own
 * ceiling. Busy `503` retries honor `Retry-After`.
 */

import { config } from '#config';
import { BaseHttpClient } from '../../http/client.ts';
import type { HttpError } from '../../http/types.ts';
import {
  PARSER_FALLBACK_CONCURRENT_MATCH_REQUESTS,
  PARSER_MAX_CONCURRENT_REQUESTS,
  PARSER_MAX_PARSE_BATCH_CHARACTERS,
  PARSER_MAX_PARSE_BATCH_ITEMS,
  PARSER_MAX_TEXT_CHARACTERS,
  parserRetryDelayMs,
  type ParseBatchLimits,
} from './limits.ts';
import { RequestLimiter } from './requestLimiter.ts';
import type { MediaType } from './types.ts';

interface EpisodeResponse {
  seriesTitle: string | null;
  seasonNumber: number;
  episodeNumbers: number[];
  absoluteEpisodeNumbers: number[];
  airDate: string | null;
  fullSeason: boolean;
  isPartialSeason: boolean;
  isMultiSeason: boolean;
  isMiniSeries: boolean;
  special: boolean;
  releaseType: string;
}

export interface ParseResponse {
  title: string;
  type: MediaType;
  source: string;
  resolution: number;
  modifier: string;
  revision: {
    version: number;
    real: number;
    isRepack: boolean;
  };
  languages: string[];
  releaseGroup: string | null;
  movieTitles: string[];
  year: number;
  edition: string | null;
  imdbId: string | null;
  tmdbId: number;
  hardcodedSubs: string | null;
  releaseHash: string | null;
  episode: EpisodeResponse | null;
}

interface HealthResponse {
  status: string;
  version: string;
  limits?: {
    admissionLimit?: unknown;
    regexRequestLimit?: unknown;
    envelope?: {
      maxParseBatchItems?: unknown;
      maxParseBatchCharacters?: unknown;
    } | null;
  } | null;
}

export interface ParseItem {
  title: string;
  type: MediaType;
}

/** One entry per submitted item, in request order; exactly one field is non-null. */
export interface BatchParseResponse {
  results: Array<{ result: ParseResponse | null; errorClass: string | null }>;
}

interface MatchResponse {
  results: Record<string, boolean>;
}

interface BatchMatchResponse {
  results: Record<string, Record<string, boolean>>;
}

/** Shared by every ParserClient non-health request so callers cannot overrun parser admission. */
const parserRequestLimiter = new RequestLimiter(PARSER_MAX_CONCURRENT_REQUESTS);
/** Shared by every regex request so callers cannot overrun the parser's matcher admission. */
const parserMatchLimiter = new RequestLimiter(PARSER_FALLBACK_CONCURRENT_MATCH_REQUESTS);

/** `/parse/batch` limits from the latest health response; null when that parser has no such route. */
let parseBatchLimits: ParseBatchLimits | null = null;

export function getParseBatchLimits(): ParseBatchLimits | null {
  return parseBatchLimits;
}

function positiveIntegerOr<T>(value: unknown, fallback: T): number | T {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function applyHealthLimits(limits: HealthResponse['limits']): void {
  const admission = Math.min(
    PARSER_MAX_CONCURRENT_REQUESTS,
    positiveIntegerOr(limits?.admissionLimit, PARSER_MAX_CONCURRENT_REQUESTS)
  );
  const regex = Math.min(
    admission,
    positiveIntegerOr(limits?.regexRequestLimit, PARSER_FALLBACK_CONCURRENT_MATCH_REQUESTS)
  );
  parserRequestLimiter.setLimit(admission);
  parserMatchLimiter.setLimit(regex);

  const maxItems = positiveIntegerOr(limits?.envelope?.maxParseBatchItems, null);
  const maxCharacters = positiveIntegerOr(limits?.envelope?.maxParseBatchCharacters, null);
  // A batch that cannot hold one maximum-size title is unusable; such parsers get single requests.
  parseBatchLimits =
    maxItems === null || maxCharacters === null || maxCharacters < PARSER_MAX_TEXT_CHARACTERS
      ? null
      : {
          maxItems: Math.min(PARSER_MAX_PARSE_BATCH_ITEMS, maxItems),
          maxCharacters: Math.min(PARSER_MAX_PARSE_BATCH_CHARACTERS, maxCharacters),
        };
}

/**
 * Run a regex request under both limiters. Lock order is always matcher slot
 * first, then global slot (parse requests only take the global slot), so no
 * cycle exists and queued match requests never hold global slots that parse
 * requests could use. Slots are held across the request's retries on purpose:
 * releasing between attempts would let queued work take the slot and turn
 * every retry into another over-admission.
 */
function runMatchRequest<T>(request: () => Promise<T>): Promise<T> {
  return parserMatchLimiter.run(() => parserRequestLimiter.run(request));
}

/**
 * Parser service HTTP client
 * Extends BaseHttpClient with parser-specific methods
 */
class ParserClient extends BaseHttpClient {
  constructor(baseUrl: string) {
    super(baseUrl, {
      timeout: 30000,
      retries: 2,
      retryDelay: 500,
    });
  }

  protected override getRetryDelayMs(attempt: number, error: HttpError): number {
    return parserRetryDelayMs(super.getRetryDelayMs(attempt, error), error.retryAfterMs);
  }

  /**
   * Parse a release title
   */
  async parse(title: string, type: MediaType): Promise<ParseResponse> {
    // The slot is held across retries on purpose (see runMatchRequest).
    return parserRequestLimiter.run(() => this.post<ParseResponse>('/parse', { title, type }));
  }

  /**
   * Parse multiple release titles. Callers must check `getParseBatchLimits()` and keep the
   * request inside the parser envelope; `fetchParseResultsChunked` plans such requests.
   */
  async parseBatch(items: ParseItem[]): Promise<BatchParseResponse> {
    return parserRequestLimiter.run(() => this.post<BatchParseResponse>('/parse/batch', { items }));
  }

  /**
   * Check health and get version
   */
  async health(timeoutMs?: number): Promise<HealthResponse> {
    const response = await this.get<HealthResponse>(
      '/health',
      timeoutMs === undefined ? undefined : { signal: AbortSignal.timeout(timeoutMs) }
    );
    if (typeof response.version === 'string' && response.version.length > 0) {
      applyHealthLimits(response.limits);
    }
    return response;
  }

  /**
   * Match patterns against text
   */
  async match(text: string, patterns: string[]): Promise<MatchResponse> {
    return runMatchRequest(() => this.post<MatchResponse>('/match', { text, patterns }));
  }

  /**
   * Match patterns against multiple texts (batch). Callers must keep the request inside the
   * parser envelope; `matchPatternsBatch` plans envelope-sized requests.
   */
  async matchBatch(texts: string[], patterns: string[]): Promise<BatchMatchResponse> {
    return runMatchRequest(() => this.post<BatchMatchResponse>('/match/batch', { texts, patterns }));
  }
}

// Singleton client instance - lazy initialized, rebuilt if config.parserUrl changes
let parserClient: ParserClient | null = null;
let parserClientUrl: string | null = null;

export function getClient(): ParserClient {
  const url = config.parserUrl;
  if (!parserClient || parserClientUrl !== url) {
    parserClient = new ParserClient(url);
    parserClientUrl = url;
    parseBatchLimits = null;
  }
  return parserClient;
}
