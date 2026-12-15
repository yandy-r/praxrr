/** Executes a parse job as envelope-sized `/parse/batch` requests. */

import { logger } from '#logger/logger.ts';
import { HttpError } from '../../http/types.ts';
import {
  PARSER_MAX_REQUEST_BODY_BYTES,
  PARSER_MAX_TEXT_CHARACTERS,
  jsonElementBytes,
  runeLength,
  type ParseBatchLimits,
} from './limits.ts';
import { toParseResult } from './parseResult.ts';
import type { BatchParseResponse, ParseItem } from './transport.ts';
import type { ParseResult } from './types.ts';

interface PlannedItem {
  /** Position in the caller's list. */
  index: number;
  item: ParseItem;
}

/** Bytes of `{"items":[]}` — the body without any elements. */
const EMPTY_BODY_BYTES = 12;

/**
 * Split items, in order, into requests inside the parser's item, total-character,
 * and body-byte limits. Titles the parser would reject as oversized are skipped.
 */
export function planParseBatches(
  items: ParseItem[],
  limits: ParseBatchLimits
): { requests: PlannedItem[][]; skipped: number } {
  const requests: PlannedItem[][] = [];
  let skipped = 0;
  let characters = 0;
  let bytes = 0;
  items.forEach(({ title, type }, index) => {
    const titleCharacters = runeLength(title);
    if (titleCharacters > PARSER_MAX_TEXT_CHARACTERS) {
      skipped += 1;
      return;
    }
    const item = { title, type };
    const itemBytes = jsonElementBytes(item) + 1; // plus a comma separator
    const current = requests.at(-1);
    if (
      !current ||
      current.length >= limits.maxItems ||
      characters + titleCharacters > limits.maxCharacters ||
      bytes + itemBytes > PARSER_MAX_REQUEST_BODY_BYTES
    ) {
      requests.push([{ index, item }]);
      characters = titleCharacters;
      bytes = EMPTY_BODY_BYTES + itemBytes;
      return;
    }
    current.push({ index, item });
    characters += titleCharacters;
    bytes += itemBytes;
  });
  return { requests, skipped };
}

/**
 * Parse items without caching. Returns one entry per item in the same order,
 * null where the title was skipped, its request failed, or the parser reported
 * an error class for it. Logs carry only counts and error classes, never titles.
 */
export async function fetchParseResultsChunked(
  items: ParseItem[],
  limits: ParseBatchLimits,
  parseBatch: (items: ParseItem[]) => Promise<BatchParseResponse>
): Promise<Array<ParseResult | null>> {
  const { requests, skipped } = planParseBatches(items, limits);
  const results = new Array<ParseResult | null>(items.length).fill(null);
  const failures = new Map<string, number>();
  const countFailure = (errorClass: string, count = 1) =>
    failures.set(errorClass, (failures.get(errorClass) ?? 0) + count);
  if (skipped > 0) {
    countFailure('ParserLimitExceeded', skipped);
  }

  // Requests start together; the parser client's shared limiter gates how many are in flight.
  await Promise.all(
    requests.map(async (request) => {
      try {
        const { results: outcomes } = await parseBatch(request.map(({ item }) => item));
        // Outcomes are matched by position, so a miscounted response cannot be attributed to titles.
        if (outcomes.length !== request.length) {
          throw new Error('Parser batch response does not match its request');
        }
        const parsed = outcomes.map(({ result }) => (result ? toParseResult(result) : null));
        parsed.forEach((result, position) => {
          results[request[position].index] = result;
          if (!result) {
            countFailure(outcomes[position].errorClass ?? 'ParserRequestFailed');
          }
        });
      } catch (error) {
        const limitExceeded = error instanceof HttpError && error.status === 413;
        countFailure(limitExceeded ? 'ParserLimitExceeded' : 'ParserRequestFailed', request.length);
      }
    })
  );

  for (const [errorClass, failedItems] of failures) {
    await logger.warn('Failed to parse release titles in parser batch', {
      source: 'ParserCache',
      meta: { errorClass, failedItems, items: items.length, requests: requests.length },
    });
  }
  return results;
}
