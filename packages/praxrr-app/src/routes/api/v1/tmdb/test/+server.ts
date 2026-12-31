import { json, type RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { TMDBClient } from '#lib/server/utils/tmdb/client.ts';
import { HttpError } from '#http/types.ts';
import { logger } from '#lib/server/utils/logger/logger.ts';
import { isRecord } from '#shared/utils/isRecord.ts';

type TmdbTestSuccessResponse = components['schemas']['TmdbTestSuccessResponse'];
type TmdbTestFailureResponse = components['schemas']['TmdbTestFailureResponse'];

const ASCII_PRINTABLE_TOKEN = /^[\x21-\x7e]+$/;

/**
 * POST /api/v1/tmdb/test
 *
 * Validate a TMDB API key by calling the provider test endpoint.
 *
 * Body:
 * - apiKey: TMDB API Read Access Token to validate
 */
export const POST: RequestHandler = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: 'Invalid request body' } satisfies TmdbTestFailureResponse, { status: 400 });
  }

  const apiKey = isRecord(body) && typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!apiKey) {
    return json({ success: false, error: 'API key is required' } satisfies TmdbTestFailureResponse, { status: 400 });
  }
  if (!ASCII_PRINTABLE_TOKEN.test(apiKey)) {
    return json({ success: false, error: 'Invalid API key format' } satisfies TmdbTestFailureResponse, {
      status: 400,
    });
  }

  try {
    const client = new TMDBClient(apiKey);
    const result = await client.validateKey();

    if (result.success) {
      return json({ success: true } satisfies TmdbTestSuccessResponse);
    }
    return json(
      { success: false, error: result.status_message || 'Connection failed' } satisfies TmdbTestFailureResponse,
      { status: 400 }
    );
  } catch (err) {
    await logger.warn('TMDB key validation failed', {
      source: 'TMDB',
      meta: { error: err instanceof Error ? err.message : String(err) },
    });
    let message = 'Connection failed';
    if (err instanceof HttpError) {
      if (err.status === 401 || err.status === 403) {
        message = 'Invalid TMDB API token';
      } else if (err.status === 408) {
        message = 'TMDB request timed out';
      }
    }
    return json({ success: false, error: message } satisfies TmdbTestFailureResponse, { status: 400 });
  }
};
