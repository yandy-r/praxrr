/**
 * Display formatters for dates, sizes and durations.
 *
 * Strings are parsed with `new Date()`. SQLite timestamps carry no timezone, so pass them
 * through `parseUTC` first. Every formatter returns `fallback` for missing or unparseable input.
 */

type DateValue = Date | string | null | undefined;

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** "Jan 5, 2026, 3:04 PM" */
export const MEDIUM_DATE_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

/** "Jan 5, 3:04 PM" */
export const SHORT_DATE_TIME: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

function toValidDate(value: DateValue): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Date and time in the viewer's locale. */
export function formatDateTime(value: DateValue, fallback: string, options?: Intl.DateTimeFormatOptions): string {
  return toValidDate(value)?.toLocaleString(undefined, options) ?? fallback;
}

/** "Jan 5, 26" */
export function formatShortDate(value: DateValue, fallback: string): string {
  return (
    toValidDate(value)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) ?? fallback
  );
}

/** Largest whole unit: "3d", "2h", "5m" or "10s". */
function largestUnit(ms: number): string {
  if (ms >= DAY_MS) return `${Math.floor(ms / DAY_MS)}d`;
  if (ms >= HOUR_MS) return `${Math.floor(ms / HOUR_MS)}h`;
  if (ms >= MINUTE_MS) return `${Math.floor(ms / MINUTE_MS)}m`;
  return `${Math.floor(ms / SECOND_MS)}s`;
}

/** Past or future: "5m ago" or "in 5m". */
export function formatRelativeTime(value: DateValue, fallback: string, now: number = Date.now()): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  const diff = date.getTime() - now;
  const span = largestUnit(Math.abs(diff));
  return diff < 0 ? `${span} ago` : `in ${span}`;
}

export interface TimeAgoOptions {
  /** Show "Just now" instead of seconds. */
  justNow?: boolean;
  /** Show the date once the value is this many days old. */
  dateAfterDays?: number;
  now?: number;
}

/** Past only: "5m ago". */
export function formatTimeAgo(value: DateValue, fallback: string, options: TimeAgoOptions = {}): string {
  const { justNow = false, dateAfterDays = Infinity, now = Date.now() } = options;
  const date = toValidDate(value);
  if (!date) return fallback;
  const elapsed = now - date.getTime();
  if (justNow && elapsed < MINUTE_MS) return 'Just now';
  if (elapsed >= dateAfterDays * DAY_MS) return date.toLocaleDateString();
  return `${largestUnit(elapsed)} ago`;
}

export interface RelativeDateOptions {
  /** Show "2w ago" up to 30 days instead of switching to the date after a week. */
  weeks?: boolean;
  now?: number;
}

/** "5m ago", "3h ago", "Yesterday", "4d ago", then the date. Future values show the date. */
export function formatRelativeDate(value: DateValue, fallback: string, options: RelativeDateOptions = {}): string {
  const { weeks = false, now = Date.now() } = options;
  const date = toValidDate(value);
  if (!date) return fallback;
  const elapsed = now - date.getTime();
  const days = Math.floor(elapsed / DAY_MS);

  if (elapsed < 0) return date.toLocaleDateString();
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m ago`;
  if (days === 0) return `${Math.floor(elapsed / HOUR_MS)}h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  if (weeks && days < 30) return `${Math.floor(days / 7)}w ago`;
  return date.toLocaleDateString();
}

/** "512 B", "1.5 KB", "2.0 MB", "1.25 GB". `maxUnit: 'MB'` keeps larger values in MB. */
export function formatBytes(bytes: number, maxUnit: 'MB' | 'GB' = 'GB'): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
  if (bytes < GB || maxUnit === 'MB') return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / GB).toFixed(2)} GB`;
}

/** Media file size: "1.4 GB", or whole MB below 1 GB. */
export function formatMediaSize(bytes: number | null | undefined, fallback: string): string {
  if (bytes === null || bytes === undefined) return fallback;
  return bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${(bytes / MB).toFixed(0)} MB`;
}

/** "250ms", "1.5s" or "2.0m" */
export function formatDuration(ms: number | null | undefined, fallback: string): string {
  if (ms === null || ms === undefined) return fallback;
  if (ms < SECOND_MS) return `${ms}ms`;
  if (ms < MINUTE_MS) return `${(ms / SECOND_MS).toFixed(1)}s`;
  return `${(ms / MINUTE_MS).toFixed(1)}m`;
}

/** Countdown: "2h 5m", "5m", "10s", or "now" once it has passed. */
export function formatTimeRemaining(ms: number): string {
  if (ms <= 0) return 'now';
  if (ms >= HOUR_MS) return `${Math.floor(ms / HOUR_MS)}h ${Math.floor((ms % HOUR_MS) / MINUTE_MS)}m`;
  return largestUnit(ms);
}
