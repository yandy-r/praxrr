/**
 * Log file rotation and retention.
 *
 * Log files are daily (`YYYY-MM-DD.log`); once a day's file reaches the size cap the logger
 * continues in numbered segments (`YYYY-MM-DD.1.log`, `YYYY-MM-DD.2.log`, …). Retention keeps
 * the newest contiguous window of files that fits every limit: age (days), file count, and total
 * bytes. Pure Deno filesystem code with no config/database imports so it can be tested in isolation.
 */

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Matches daily log files and their size-rotation segments. */
export const LOG_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:\.(\d+))?\.log$/;

/** Size/count limits; `PRAXRR_LOG_*` env vars override these defaults. */
export interface LogRotationLimits {
  /** Start a new segment once the active file reaches this many bytes. */
  maxFileBytes: number;
  /** Keep at most this many log files (including the active one). */
  maxFiles: number;
  /** Keep at most this many bytes of log files in total. */
  maxTotalBytes: number;
}

export interface LogRetentionPolicy extends LogRotationLimits {
  /** Delete log files dated more than this many days ago; null skips the age limit. */
  retentionDays: number | null;
}

export const DEFAULT_LOG_MAX_FILE_SIZE_MB = 10;
export const DEFAULT_LOG_MAX_FILES = 10;
export const DEFAULT_LOG_MAX_TOTAL_SIZE_MB = 50;
export const DEFAULT_LOG_RETENTION_DAYS = 30;

/** Build byte limits from megabyte settings, falling back to the defaults for unset values. */
export function logRotationLimitsFromMb(settings: {
  maxFileSizeMb?: number | null;
  maxFiles?: number | null;
  maxTotalSizeMb?: number | null;
}): LogRotationLimits {
  const maxFileSizeMb = settings.maxFileSizeMb ?? DEFAULT_LOG_MAX_FILE_SIZE_MB;
  const maxTotalSizeMb = settings.maxTotalSizeMb ?? DEFAULT_LOG_MAX_TOTAL_SIZE_MB;
  if (maxFileSizeMb > maxTotalSizeMb) {
    // Otherwise every completed segment would exceed the total cap and be deleted immediately.
    throw new Error(
      `Invalid log rotation limits: PRAXRR_LOG_MAX_FILE_SIZE_MB (${maxFileSizeMb}) must not exceed ` +
        `PRAXRR_LOG_MAX_TOTAL_SIZE_MB (${maxTotalSizeMb}).`
    );
  }
  return {
    maxFileBytes: maxFileSizeMb * MB,
    maxFiles: settings.maxFiles ?? DEFAULT_LOG_MAX_FILES,
    maxTotalBytes: maxTotalSizeMb * MB,
  };
}

export const DEFAULT_LOG_ROTATION_LIMITS: LogRotationLimits = logRotationLimitsFromMb({});

export interface LogFileInfo {
  name: string;
  path: string;
  date: string;
  segment: number;
  size: number;
}

export interface PruneLogFilesResult {
  deleted: string[];
  errors: Array<{ file: string; error: unknown }>;
}

/** Parse a log file name into its date and segment number, or null when it is not a log file. */
export function parseLogFileName(name: string): { date: string; segment: number } | null {
  const match = name.match(LOG_FILE_PATTERN);
  if (!match) return null;
  return { date: match[1], segment: match[2] ? Number.parseInt(match[2], 10) : 0 };
}

/** File name for a day's segment; segment 0 is the plain `YYYY-MM-DD.log`. */
export function logFileName(date: string, segment: number): string {
  return segment === 0 ? `${date}.log` : `${date}.${segment}.log`;
}

/** Newest first: by date, then by segment. */
function compareNewestFirst(a: LogFileInfo, b: LogFileInfo): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return b.segment - a.segment;
}

/**
 * List rotation-managed log files, newest first.
 * Throws when the directory cannot be read (callers decide whether that is fatal). A file that
 * vanished before it could be stat-ed is skipped; other stat failures go to `errors` when given.
 */
export function listLogFiles(logsDir: string, errors?: Array<{ file: string; error: unknown }>): LogFileInfo[] {
  const files: LogFileInfo[] = [];
  for (const entry of Deno.readDirSync(logsDir)) {
    if (!entry.isFile) continue;
    const parsed = parseLogFileName(entry.name);
    if (!parsed) continue;
    const path = `${logsDir}/${entry.name}`;
    try {
      files.push({ name: entry.name, path, ...parsed, size: Deno.statSync(path).size });
    } catch (error) {
      // A file that vanished between readDir and stat is not an error.
      if (!(error instanceof Deno.errors.NotFound)) errors?.push({ file: entry.name, error });
    }
  }
  return files.sort(compareNewestFirst);
}

/**
 * Find the segment to append to for `date`: the day's highest existing segment, or the next one
 * when that segment is already at the size cap. Returns the segment and its current size.
 */
export function resolveActiveSegment(
  logsDir: string,
  date: string,
  maxFileBytes: number
): { segment: number; size: number } {
  let latest: LogFileInfo | undefined;
  try {
    latest = listLogFiles(logsDir).find((file) => file.date === date);
  } catch {
    // Directory missing: start fresh.
  }
  if (!latest) return { segment: 0, size: 0 };
  if (latest.size >= maxFileBytes) return { segment: latest.segment + 1, size: 0 };
  return { segment: latest.segment, size: latest.size };
}

/** UTC `YYYY-MM-DD` of `now` minus `days`. Files dated before this are expired. */
export function retentionCutoffDate(now: Date, days: number): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString().split('T')[0];
}

/**
 * Delete log files outside the retention policy. Keeps the newest contiguous window of files
 * within `maxFiles` and `maxTotalBytes`; drops anything dated before the age cutoff or after
 * today. The
 * protected file (`protectedPath`, the logger's active file, or else the newest file) is never
 * removed for count or size.
 *
 * Throws when the directory cannot be read.
 */
export function pruneLogFiles(
  logsDir: string,
  policy: LogRetentionPolicy,
  options: { now?: Date; protectedPath?: string } = {}
): PruneLogFilesResult {
  const now = options.now ?? new Date();
  const cutoff = policy.retentionDays === null ? null : retentionCutoffDate(now, policy.retentionDays);
  const today = now.toISOString().split('T')[0];
  const deleted: string[] = [];
  const errors: Array<{ file: string; error: unknown }> = [];
  const files = listLogFiles(logsDir, errors);
  // Expired: older than the age cutoff, or dated in the future (left behind by a clock jump).
  const isExpired = (file: LogFileInfo) => (cutoff !== null && file.date < cutoff) || file.date > today;

  // The protected file (the active one, or else the newest) is counted first and always kept,
  // even when it does not exist yet (a segment about to be opened still takes a slot).
  const protectedPath = options.protectedPath ?? files.find((file) => !isExpired(file))?.path;
  const protectedFile = files.find((file) => file.path === protectedPath);
  let keptCount = protectedPath ? 1 : 0;
  let keptBytes = protectedFile?.size ?? 0;
  let overflow = false;

  for (const file of files) {
    if (file.path === protectedPath) continue;

    const expired = isExpired(file);
    if (!expired && !overflow) {
      overflow = keptCount + 1 > policy.maxFiles || keptBytes + file.size > policy.maxTotalBytes;
    }

    if (expired || overflow) {
      try {
        Deno.removeSync(file.path);
        deleted.push(file.name);
      } catch (error) {
        errors.push({ file: file.name, error });
      }
      continue;
    }

    keptCount++;
    keptBytes += file.size;
  }

  return { deleted, errors };
}
