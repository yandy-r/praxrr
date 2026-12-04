import type { SortDirection, SortState } from './types.ts';

/**
 * Three-state header sort cycle, anchored on the column's first direction (its `defaultSortDirection`,
 * else ascending): first → opposite → cleared. A column whose default is `desc` therefore still reaches
 * ascending order (YAN-503).
 */
export function nextSortState(
  current: SortState | null,
  column: { key: string; defaultSortDirection?: SortDirection }
): SortState | null {
  const first: SortDirection = column.defaultSortDirection ?? 'asc';
  if (current?.key !== column.key) return { key: column.key, direction: first };
  const opposite: SortDirection = first === 'asc' ? 'desc' : 'asc';
  if (current.direction === first) return { key: column.key, direction: opposite };
  return null;
}
