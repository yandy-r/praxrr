/**
 * Tag-based cooldown tracking for upgrade searches
 *
 * Basic mode (current implementation):
 * - Uses filter-level tags: praxrr-filter-{filterId}
 * - Items are tagged when searched
 * - Tagged items are skipped on subsequent runs
 * - When filter is exhausted (no untagged items), all tags are cleared to reset
 *
 * Future: Advanced mode with adaptive backoff per scratchpad.md
 */

import type { RadarrTag, RadarrMovie } from '#lib/server/utils/arr/types.ts';
import type { RadarrClient } from '#lib/server/utils/arr/clients/radarr.ts';

const FILTER_TAG_PREFIX = 'praxrr-';

/**
 * Slugify a filter name for use in tags
 * Converts "Things I Don't Want to Upgrade" -> "things-i-dont-want-to-upgrade"
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/['']/g, '') // Remove apostrophes
    .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with dashes
    .replace(/^-+|-+$/g, '') // Trim leading/trailing dashes
    .slice(0, 50); // Limit length
}

/**
 * Get the tag label for a specific filter
 */
export function getFilterTagLabel(filterName: string): string {
  return `${FILTER_TAG_PREFIX}${slugify(filterName)}`;
}

/**
 * Check if an item has a specific filter's tag
 */
export function hasFilterTag(itemTagIds: number[], allTags: RadarrTag[], filterName: string): boolean {
  const targetLabel = getFilterTagLabel(filterName);
  const tagMap = new Map(allTags.map((t) => [t.id, t.label]));

  for (const tagId of itemTagIds) {
    const label = tagMap.get(tagId);
    if (label === targetLabel) {
      return true;
    }
  }

  return false;
}

/**
 * Filter items that do NOT have the filter's tag
 * Returns only items eligible for searching (not yet searched by this filter)
 */
export function filterByFilterTag<T extends { _tags: number[] }>(
  items: T[],
  allTags: RadarrTag[],
  filterName: string
): T[] {
  return items.filter((item) => !hasFilterTag(item._tags, allTags, filterName));
}

/**
 * Apply a filter's tag to a movie
 * Adds the tag to the movie's existing tags and updates via API
 */
async function applyFilterTag(client: RadarrClient, movie: RadarrMovie, tagId: number): Promise<RadarrMovie> {
  const currentTags = movie.tags ?? [];
  if (currentTags.includes(tagId)) {
    return movie; // Already has the tag
  }

  const updatedMovie = {
    ...movie,
    tags: [...currentTags, tagId],
  };

  return await client.updateMovie(updatedMovie);
}

/**
 * Apply filter tag to multiple movies
 */
export async function applyFilterTagToMovies(
  client: RadarrClient,
  movies: RadarrMovie[],
  tagId: number
): Promise<{ success: number; failed: number; errors: string[] }> {
  let success = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const movie of movies) {
    try {
      await applyFilterTag(client, movie, tagId);
      success++;
    } catch (error) {
      failed++;
      errors.push(`Failed to tag "${movie.title}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { success, failed, errors };
}

/**
 * Remove a filter's tag from a single movie
 */
async function removeFilterTag(client: RadarrClient, movie: RadarrMovie, tagId: number): Promise<RadarrMovie> {
  const currentTags = movie.tags ?? [];
  if (!currentTags.includes(tagId)) {
    return movie; // Doesn't have the tag
  }

  const updatedMovie = {
    ...movie,
    tags: currentTags.filter((id) => id !== tagId),
  };

  return await client.updateMovie(updatedMovie);
}

/**
 * Result of a filter cooldown reset
 */
export interface FilterCooldownResetResult {
  reset: number;
  failed: number;
  errors: string[];
  /** ID of the filter tag that was removed (absent when no tag exists) */
  tagId?: number;
  /** IDs of movies whose filter tag was successfully removed */
  resetMovieIds: number[];
}

/**
 * Reset filter cooldown by removing the filter's tag from all movies that have it
 * Called when a filter is "exhausted" (no more untagged items to search)
 *
 * @returns Count and IDs of movies that had their tags removed
 */
export async function resetFilterCooldown(
  client: RadarrClient,
  filterName: string
): Promise<FilterCooldownResetResult> {
  const tagLabel = getFilterTagLabel(filterName);

  // Find the tag ID
  const tags = await client.getTags();
  const filterTag = tags.find((t) => t.label === tagLabel);

  if (!filterTag) {
    // No tag exists, nothing to reset
    return { reset: 0, failed: 0, errors: [], resetMovieIds: [] };
  }

  // Get all movies that have this tag
  const movies = await client.getMovies();
  const taggedMovies = movies.filter((m) => m.tags?.includes(filterTag.id));

  if (taggedMovies.length === 0) {
    return { reset: 0, failed: 0, errors: [], tagId: filterTag.id, resetMovieIds: [] };
  }

  let reset = 0;
  const resetMovieIds: number[] = [];
  let failed = 0;
  const errors: string[] = [];

  for (const movie of taggedMovies) {
    try {
      await removeFilterTag(client, movie, filterTag.id);
      reset++;
      resetMovieIds.push(movie.id);
    } catch (error) {
      failed++;
      errors.push(`Failed to untag "${movie.title}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { reset, failed, errors, tagId: filterTag.id, resetMovieIds };
}

/**
 * Remove a filter tag from in-memory item snapshots after a successful reset.
 * Keeps `_tags` and `_raw.tags` consistent with Radarr so the same run can select
 * the freshly reset items and re-tag them after searching.
 *
 * Only items whose ID is in `movieIds` are updated (movies that failed to untag
 * keep their tag). Items are mutated in place; `_raw` is replaced with a copy.
 *
 * @returns Number of items whose tags were changed
 */
export function clearFilterTagFromItems<T extends { id: number; _tags: number[]; _raw?: { tags?: number[] } }>(
  items: T[],
  tagId: number,
  movieIds: Iterable<number>
): number {
  const ids = new Set(movieIds);
  let cleared = 0;

  for (const item of items) {
    if (!ids.has(item.id) || !item._tags.includes(tagId)) continue;
    item._tags = item._tags.filter((id) => id !== tagId);
    if (item._raw) {
      item._raw = { ...item._raw, tags: (item._raw.tags ?? []).filter((id) => id !== tagId) };
    }
    cleared++;
  }

  return cleared;
}

/**
 * Check if a filter is exhausted (all matched items are tagged)
 * When true, the filter should be reset before the next run
 */
export function isFilterExhausted<T extends { _tags: number[] }>(
  matchedItems: T[],
  allTags: RadarrTag[],
  filterName: string
): boolean {
  const untaggedItems = filterByFilterTag(matchedItems, allTags, filterName);
  return untaggedItems.length === 0 && matchedItems.length > 0;
}
