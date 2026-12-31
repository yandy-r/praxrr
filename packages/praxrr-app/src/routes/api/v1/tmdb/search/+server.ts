import { json, type RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { TMDBClient } from '#lib/server/utils/tmdb/client.ts';
import { tmdbSettingsQueries } from '#db/queries/tmdbSettings.ts';
import { logger } from '#lib/server/utils/logger/logger.ts';
import { parsePositiveInt } from '#http/params.ts';

type TmdbSearchResponse = components['schemas']['TmdbSearchResponse'];
type TmdbSearchResultItem = components['schemas']['TmdbSearchResultItem'];
type ErrorResponse = components['schemas']['ErrorResponse'];

const VALID_SEARCH_TYPES = new Set(['movie', 'tv', 'both']);

function fail(status: number, error: string): Response {
  return json({ error } satisfies ErrorResponse, { status });
}

/**
 * GET /api/v1/tmdb/search
 *
 * Search TMDB for movies and/or TV series.
 *
 * Query params:
 * - query: search term (required)
 * - type: `movie`, `tv`, or `both` (defaults to `both`)
 * - page: page number (defaults to 1)
 */
export const GET: RequestHandler = async ({ url }) => {
  const query = url.searchParams.get('query')?.trim() ?? '';
  const type = url.searchParams.get('type') || 'both';

  if (!query) {
    return fail(400, 'Query is required');
  }

  if (!VALID_SEARCH_TYPES.has(type)) {
    return fail(400, "Invalid type: must be 'movie', 'tv', or 'both'");
  }

  let page: number;
  try {
    page = parsePositiveInt(url.searchParams.get('page'), 1, 'page');
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : 'Invalid page');
  }

  const settings = tmdbSettingsQueries.get();
  if (!settings?.api_key) {
    return fail(400, 'TMDB API key not configured');
  }

  try {
    const client = new TMDBClient(settings.api_key);

    if (type === 'movie') {
      const result = await client.searchMovies(query, page);
      const body: TmdbSearchResponse = {
        results: result.results.map((m): TmdbSearchResultItem => ({
          id: m.id,
          type: 'movie',
          title: m.title,
          overview: m.overview,
          posterPath: m.poster_path,
          releaseDate: m.release_date,
          voteAverage: m.vote_average,
          popularity: m.popularity,
        })),
        totalPages: result.total_pages,
        totalResults: result.total_results,
        page: result.page,
      };
      return json(body);
    }

    if (type === 'tv') {
      const result = await client.searchTVShows(query, page);
      const body: TmdbSearchResponse = {
        results: result.results.map((t): TmdbSearchResultItem => ({
          id: t.id,
          type: 'series',
          title: t.name,
          overview: t.overview,
          posterPath: t.poster_path,
          releaseDate: t.first_air_date,
          voteAverage: t.vote_average,
          popularity: t.popularity,
        })),
        totalPages: result.total_pages,
        totalResults: result.total_results,
        page: result.page,
      };
      return json(body);
    }

    const [movies, tvShows] = await Promise.all([client.searchMovies(query, page), client.searchTVShows(query, page)]);

    const combined: TmdbSearchResultItem[] = [
      ...movies.results.map((m): TmdbSearchResultItem => ({
        id: m.id,
        type: 'movie',
        title: m.title,
        overview: m.overview,
        posterPath: m.poster_path,
        releaseDate: m.release_date,
        voteAverage: m.vote_average,
        popularity: m.popularity,
      })),
      ...tvShows.results.map((t): TmdbSearchResultItem => ({
        id: t.id,
        type: 'series',
        title: t.name,
        overview: t.overview,
        posterPath: t.poster_path,
        releaseDate: t.first_air_date,
        voteAverage: t.vote_average,
        popularity: t.popularity,
      })),
    ].sort((a, b) => b.popularity - a.popularity);

    const body: TmdbSearchResponse = {
      results: combined,
      totalPages: Math.max(movies.total_pages, tvShows.total_pages),
      totalResults: movies.total_results + tvShows.total_results,
      page,
    };
    return json(body);
  } catch (err) {
    await logger.error(`TMDB search failed: ${err instanceof Error ? err.message : 'Unknown error'}`, {
      source: 'TMDB',
    });
    return fail(500, 'Search failed');
  }
};
