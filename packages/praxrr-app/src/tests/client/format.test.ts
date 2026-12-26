import { assertEquals } from '@std/assert';

import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatMediaSize,
  formatRelativeDate,
  formatRelativeTime,
  formatShortDate,
  formatTimeAgo,
  formatTimeRemaining,
  SHORT_DATE_TIME,
} from '../../lib/client/utils/format.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;
const GB = 1024 * MB;

const now = Date.UTC(2026, 5, 15, 12);
const ago = (ms: number) => new Date(now - ms);

Deno.test('date formatters use the fallback for missing or unparseable input', () => {
  const formatters = [formatDateTime, formatShortDate, formatRelativeTime, formatTimeAgo, formatRelativeDate];
  for (const format of formatters) {
    for (const value of [null, undefined, '', 'not a date', new Date(NaN)]) {
      assertEquals(format(value, 'Never'), 'Never');
    }
  }
});

Deno.test('formatDateTime and formatShortDate format strings and dates', () => {
  const date = new Date(2026, 0, 5, 15, 4);
  assertEquals(formatDateTime(date, '-'), date.toLocaleString());
  assertEquals(formatDateTime(date.toISOString(), '-'), date.toLocaleString());
  assertEquals(formatDateTime(date, '-', SHORT_DATE_TIME), date.toLocaleString(undefined, SHORT_DATE_TIME));
  assertEquals(formatShortDate(date, '-'), 'Jan 5, 26');
});

Deno.test('formatRelativeTime covers past and future', () => {
  assertEquals(formatRelativeTime(ago(10 * SECOND), '-', now), '10s ago');
  assertEquals(formatRelativeTime(ago(MINUTE), '-', now), '1m ago');
  assertEquals(formatRelativeTime(ago(DAY - 1), '-', now), '23h ago');
  assertEquals(formatRelativeTime(ago(-3 * DAY), '-', now), 'in 3d');
  assertEquals(formatRelativeTime(ago(0), '-', now), 'in 0s');
});

Deno.test('formatTimeAgo options', () => {
  assertEquals(formatTimeAgo(ago(59 * SECOND), '-', { now }), '59s ago');
  assertEquals(formatTimeAgo(ago(59 * SECOND), '-', { now, justNow: true }), 'Just now');
  assertEquals(formatTimeAgo(ago(MINUTE), '-', { now, justNow: true }), '1m ago');
  assertEquals(formatTimeAgo(ago(40 * DAY), '-', { now }), '40d ago');
  assertEquals(formatTimeAgo(ago(7 * DAY - 1), '-', { now, dateAfterDays: 7 }), '6d ago');
  assertEquals(formatTimeAgo(ago(7 * DAY), '-', { now, dateAfterDays: 7 }), ago(7 * DAY).toLocaleDateString());
});

Deno.test('formatRelativeDate switches from ages to dates', () => {
  assertEquals(formatRelativeDate(ago(0), '-', { now }), '0m ago');
  assertEquals(formatRelativeDate(ago(HOUR), '-', { now }), '1h ago');
  assertEquals(formatRelativeDate(ago(DAY), '-', { now }), 'Yesterday');
  assertEquals(formatRelativeDate(ago(6 * DAY), '-', { now }), '6d ago');
  assertEquals(formatRelativeDate(ago(8 * DAY), '-', { now }), ago(8 * DAY).toLocaleDateString());
  assertEquals(formatRelativeDate(ago(29 * DAY), '-', { now, weeks: true }), '4w ago');
  assertEquals(formatRelativeDate(ago(30 * DAY), '-', { now, weeks: true }), ago(30 * DAY).toLocaleDateString());
  assertEquals(formatRelativeDate(ago(-HOUR), '-', { now }), ago(-HOUR).toLocaleDateString());
});

Deno.test('size formatters', () => {
  assertEquals(formatBytes(0), '0 B');
  assertEquals(formatBytes(1536), '1.5 KB');
  assertEquals(formatBytes(2 * MB), '2.0 MB');
  assertEquals(formatBytes(1.25 * GB), '1.25 GB');
  assertEquals(formatBytes(2 * GB, 'MB'), '2048.0 MB');
  assertEquals(formatMediaSize(null, '-'), '-');
  assertEquals(formatMediaSize(0, '-'), '0 MB');
  assertEquals(formatMediaSize(700 * MB, '-'), '700 MB');
  assertEquals(formatMediaSize(1.4 * GB, '-'), '1.4 GB');
});

Deno.test('duration formatters', () => {
  assertEquals(formatDuration(null, '-'), '-');
  assertEquals(formatDuration(0, '-'), '0ms');
  assertEquals(formatDuration(1500, '-'), '1.5s');
  assertEquals(formatDuration(2 * MINUTE, '-'), '2.0m');
  assertEquals(formatTimeRemaining(0), 'now');
  assertEquals(formatTimeRemaining(10 * SECOND), '10s');
  assertEquals(formatTimeRemaining(5 * MINUTE), '5m');
  assertEquals(formatTimeRemaining(26 * HOUR + 5 * MINUTE), '26h 5m');
});
