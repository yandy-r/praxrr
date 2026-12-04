/**
 * YAN-505: unchecking every timeline event source must show no events, not the unfiltered feed.
 */
import { assert, assertEquals, assertMatch } from '@std/assert';
import { emptyTimelineResponse, sourceParam } from '../../routes/timeline/timelineQuery.ts';

const PAGE_PATH = '../../routes/timeline/+page.svelte';

Deno.test('sourceParam: all sources selected sends no filter', () => {
  assertEquals(sourceParam({ sync: true, canary: true, snapshot: true, rollback: true }), null);
});

Deno.test('sourceParam: a subset is sent as a comma-separated list', () => {
  assertEquals(sourceParam({ sync: true, canary: false, snapshot: true, rollback: false }), 'sync,snapshot');
});

Deno.test('sourceParam: no sources selected is distinguishable from "all"', () => {
  assertEquals(sourceParam({ sync: false, canary: false, snapshot: false, rollback: false }), '');
});

Deno.test('emptyTimelineResponse is an empty first page', () => {
  const empty = emptyTimelineResponse(50);
  assertEquals(empty.items, []);
  assertEquals(empty.totalRecords, 0);
  assertEquals(empty.hasNext, false);
  assertEquals(empty.pageSize, 50);
  assertEquals(empty.sourceCounts, { sync: 0, canary: 0, snapshot: 0, rollback: 0 });
});

Deno.test('timeline page short-circuits load and export when no source is selected', async () => {
  const source = (await Deno.readTextFile(new URL(PAGE_PATH, import.meta.url))).replace(/\s+/g, ' ');
  const loadBody = source.slice(source.indexOf('async function load()'), source.indexOf('function applyFilters'));
  const guardAt = loadBody.indexOf("if (sourceParam(sourceFilters) === '')");
  assert(guardAt >= 0, 'load() must check for an empty source selection');
  assert(guardAt < loadBody.indexOf('fetch('), 'the empty-selection guard must run before fetching');
  assertMatch(loadBody, /result = emptyTimelineResponse\(PAGE_SIZE\);/);

  const exportBody = source.slice(source.indexOf('function exportHref'), source.indexOf('function formatWhen'));
  assertMatch(exportBody, /if \(sourceParam\(sourceFilters\) === ''\) return undefined;/);
  assertMatch(source, /text="Export JSON" variant="secondary" disabled=\{noSourceSelected\}/);
  assertMatch(source, /text="Export CSV" variant="secondary" disabled=\{noSourceSelected\}/);
});
