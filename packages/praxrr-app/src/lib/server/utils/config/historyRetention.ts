/**
 * Retention limits for the append-only `job_run_history` and `notification_history` tables,
 * enforced by the daily `history.cleanup` job. The `jobRuns` limits also apply to the per-run
 * detail tables `upgrade_runs`, `rename_runs` and `startup_pull_runs`.
 *
 * Each table has an age limit (days) and a row cap. `0` disables that limit for that table; both
 * at `0` keeps the table unbounded. Defaults mirror the sync-history retention defaults.
 */

export interface HistoryRetentionPolicy {
  /** Delete rows older than this many days. `0` disables age pruning. */
  readonly days: number;
  /** Keep at most this many newest rows. `0` disables the cap. */
  readonly maxEntries: number;
}

export interface HistoryRetentionConfig {
  readonly jobRuns: HistoryRetentionPolicy;
  readonly notifications: HistoryRetentionPolicy;
}

export const HISTORY_RETENTION_ENV = {
  jobRunDays: 'PRAXRR_JOB_HISTORY_RETENTION_DAYS',
  jobRunMaxEntries: 'PRAXRR_JOB_HISTORY_MAX_ENTRIES',
  notificationDays: 'PRAXRR_NOTIFICATION_HISTORY_RETENTION_DAYS',
  notificationMaxEntries: 'PRAXRR_NOTIFICATION_HISTORY_MAX_ENTRIES',
} as const;

export const DEFAULT_HISTORY_RETENTION: HistoryRetentionConfig = {
  jobRuns: { days: 90, maxEntries: 10000 },
  notifications: { days: 90, maxEntries: 10000 },
};

type EnvReader = (name: string) => string | undefined;

function parseNonNegativeInt(read: EnvReader, name: string, fallback: number): number {
  const raw = read(name);
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }

  const normalized = raw.trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Invalid value for ${name}: "${raw}". Expected a non-negative integer.`);
  }

  const parsed = Number.parseInt(normalized, 10);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Invalid value for ${name}: "${raw}". Expected a finite non-negative integer.`);
  }

  return parsed;
}

/**
 * Parse the history retention env vars. Pure (the reader is injected) so it is unit-testable.
 * Unset or empty values use the defaults; malformed values fail fast at startup.
 */
export function parseHistoryRetention(read: EnvReader): HistoryRetentionConfig {
  const defaults = DEFAULT_HISTORY_RETENTION;
  return {
    jobRuns: {
      days: parseNonNegativeInt(read, HISTORY_RETENTION_ENV.jobRunDays, defaults.jobRuns.days),
      maxEntries: parseNonNegativeInt(read, HISTORY_RETENTION_ENV.jobRunMaxEntries, defaults.jobRuns.maxEntries),
    },
    notifications: {
      days: parseNonNegativeInt(read, HISTORY_RETENTION_ENV.notificationDays, defaults.notifications.days),
      maxEntries: parseNonNegativeInt(
        read,
        HISTORY_RETENTION_ENV.notificationMaxEntries,
        defaults.notifications.maxEntries
      ),
    },
  };
}
