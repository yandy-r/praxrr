import { assertEquals } from '@std/assert';

import {
  filterRuns,
  formatRunDate,
  formatRunDuration,
  getRunNumber,
  matchesDateFilter,
  type RunLog,
} from '../../lib/client/utils/runHistory.ts';

interface TestRun extends RunLog {
  name: string;
}

// Local-time reference: 2026-06-15 12:00.
const NOW = new Date(2026, 5, 15, 12, 0, 0);

function localIso(year: number, month: number, day: number, hour = 9): string {
  return new Date(year, month, day, hour).toISOString();
}

function run(id: string, startedAt: string, status: RunLog['status'], name = id): TestRun {
  return { id, startedAt, completedAt: startedAt, status, name };
}

const runs: TestRun[] = [
  run('a', localIso(2026, 5, 15), 'success', 'Alpha'),
  run('b', localIso(2026, 5, 14), 'failed', 'Beta'),
  run('c', localIso(2026, 5, 10), 'partial', 'Gamma'),
  run('d', localIso(2026, 4, 25), 'skipped', 'Delta'),
  run('e', localIso(2026, 3, 1), 'success', 'Epsilon'),
];

const matchesName = (r: TestRun, q: string) => r.name.toLowerCase().includes(q);

function ids(result: TestRun[]): string[] {
  return result.map((r) => r.id);
}

Deno.test('matchesDateFilter buckets runs by local day ranges', () => {
  const at = (date: Parameters<typeof matchesDateFilter>[1]) =>
    ids(runs.filter((r) => matchesDateFilter(r.startedAt, date, NOW)));

  assertEquals(at('all'), ['a', 'b', 'c', 'd', 'e']);
  assertEquals(at('today'), ['a']);
  assertEquals(at('yesterday'), ['b']);
  assertEquals(at('week'), ['a', 'b', 'c']);
  assertEquals(at('month'), ['a', 'b', 'c', 'd']);
});

Deno.test('filterRuns matches the query against the feature fields and the status', () => {
  const base = { matchesQuery: matchesName, date: 'all' as const, status: 'all' as const, now: NOW };

  assertEquals(ids(filterRuns(runs, { ...base, query: '' })), ['a', 'b', 'c', 'd', 'e']);
  assertEquals(ids(filterRuns(runs, { ...base, query: 'GAM' })), ['c']);
  assertEquals(ids(filterRuns(runs, { ...base, query: 'fail' })), ['b']);
  assertEquals(ids(filterRuns(runs, { ...base, query: 'nothing' })), []);
});

Deno.test('filterRuns combines the date, status and extra filters', () => {
  const base = { query: '', matchesQuery: matchesName, now: NOW };

  assertEquals(ids(filterRuns(runs, { ...base, date: 'all', status: 'success' })), ['a', 'e']);
  assertEquals(ids(filterRuns(runs, { ...base, date: 'week', status: 'success' })), ['a']);
  assertEquals(
    ids(filterRuns(runs, { ...base, date: 'month', status: 'all', extraFilter: (r) => r.name.startsWith('D') })),
    ['d']
  );
  assertEquals(ids(filterRuns(runs, { ...base, date: 'all', status: 'all', extraFilter: null })).length, 5);
});

Deno.test('getRunNumber numbers newest-first runs from the oldest', () => {
  assertEquals(getRunNumber(runs, runs[0]), 5);
  assertEquals(getRunNumber(runs, runs[4]), 1);
});

Deno.test('formatRunDate labels today and yesterday', () => {
  assertEquals(formatRunDate(new Date(2026, 5, 15, 9, 5).toISOString(), NOW), 'Today, 9:05 AM');
  assertEquals(formatRunDate(new Date(2026, 5, 14, 21, 30).toISOString(), NOW), 'Yesterday, 9:30 PM');
  assertEquals(formatRunDate(new Date(2026, 5, 1, 13, 0).toISOString(), NOW), 'Jun 1, 1:00 PM');
});

Deno.test('formatRunDuration picks ms, seconds or minutes', () => {
  const start = '2026-06-15T12:00:00.000Z';
  assertEquals(formatRunDuration(start, '2026-06-15T12:00:00.250Z'), '250ms');
  assertEquals(formatRunDuration(start, '2026-06-15T12:00:02.500Z'), '2.5s');
  assertEquals(formatRunDuration(start, '2026-06-15T12:02:05.000Z'), '2m 5s');
});
