/**
 * Custom Format PCD fetch
 * Reads a custom format and all its conditions from the PCD cache
 */

import type { PCDCache } from '#pcd/index.ts';
import { getConditionsForEvaluation } from '#pcd/entities/customFormats/conditions/read.ts';
import type { PcdCustomFormat } from './transformerTypes.ts';

/**
 * Fetch a custom format from PCD cache with all conditions
 */
export async function fetchCustomFormatFromPcd(cache: PCDCache, formatName: string): Promise<PcdCustomFormat | null> {
  const format = await cache.kb
    .selectFrom('custom_formats')
    .select(['id', 'name', 'include_in_rename'])
    .where('name', '=', formatName)
    .executeTakeFirst();

  if (!format) return null;

  return {
    id: format.id,
    name: format.name,
    includeInRename: format.include_in_rename === 1,
    conditions: await getConditionsForEvaluation(cache, formatName),
  };
}
