/**
 * YAN-503: header sort must reach both directions even when a column defaults to descending.
 */
import { assert, assertEquals } from '@std/assert';
import { nextSortState } from '#ui/table/sort.ts';
import type { SortState } from '#ui/table/types.ts';

function cycle(
  column: { key: string; defaultSortDirection?: 'asc' | 'desc' },
  start: SortState | null,
  clicks: number
) {
  const states: Array<SortState | null> = [];
  let state = start;
  for (let i = 0; i < clicks; i++) {
    state = nextSortState(state, column);
    states.push(state);
  }
  return states;
}

Deno.test('ascending-default column cycles asc → desc → cleared', () => {
  assertEquals(cycle({ key: 'name' }, null, 3), [
    { key: 'name', direction: 'asc' },
    { key: 'name', direction: 'desc' },
    null,
  ]);
});

Deno.test('descending-default column cycles desc → asc → cleared', () => {
  assertEquals(cycle({ key: 'score', defaultSortDirection: 'desc' }, null, 4), [
    { key: 'score', direction: 'desc' },
    { key: 'score', direction: 'asc' },
    null,
    { key: 'score', direction: 'desc' },
  ]);
});

Deno.test('initial desc sort on a descending-default column reaches ascending on the next click', () => {
  assertEquals(
    nextSortState({ key: 'timestamp', direction: 'desc' }, { key: 'timestamp', defaultSortDirection: 'desc' }),
    {
      key: 'timestamp',
      direction: 'asc',
    }
  );
});

Deno.test('initial desc sort on an ascending-default column can still reach ascending', () => {
  const states = cycle({ key: 'date' }, { key: 'date', direction: 'desc' }, 2);
  assertEquals(states, [null, { key: 'date', direction: 'asc' }]);
});

Deno.test('switching columns starts at the new column default', () => {
  assertEquals(nextSortState({ key: 'name', direction: 'desc' }, { key: 'score', defaultSortDirection: 'desc' }), {
    key: 'score',
    direction: 'desc',
  });
});

Deno.test('Table and ExpandableTable delegate to nextSortState', async () => {
  const handlers: Array<[string, string]> = [
    ['Table.svelte', 'function toggleSort('],
    ['ExpandableTable.svelte', 'function handleSort('],
  ];
  for (const [file, signature] of handlers) {
    const source = await Deno.readTextFile(new URL(`../../lib/client/ui/table/${file}`, import.meta.url));
    const start = source.indexOf(signature);
    assert(start >= 0, `${signature} not found in ${file}`);
    const body = source.slice(start, source.indexOf('\n  }\n', start));
    assert(body.includes('nextSortState('), `${file} must use nextSortState`);
    assert(!body.includes("=== 'asc'"), `${file} must not hard-code an ascending-first cycle`);
  }
});
