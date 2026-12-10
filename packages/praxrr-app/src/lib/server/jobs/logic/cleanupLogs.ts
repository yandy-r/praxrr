/**
 * Core cleanup logic for log files
 * Separated from job definition to avoid database/config dependencies for testing
 */

import { DEFAULT_LOG_ROTATION_LIMITS, type LogRotationLimits, pruneLogFiles } from '#logger/rotation.ts';

interface CleanupLogsResult {
  deletedCount: number;
  errorCount: number;
  errors: Array<{ file: string; error: unknown }>;
}

/**
 * Delete log files (daily `YYYY-MM-DD.log` and rotated `YYYY-MM-DD.N.log` segments) that are
 * older than the retention period or outside the file-count / total-size limits.
 * Only depends on Deno APIs.
 *
 * @param logsDir Directory containing log files
 * @param retentionDays Number of days to retain logs
 * @param limits File-count and total-size limits (defaults to the built-in rotation limits)
 * @returns Cleanup result with counts
 */
export async function cleanupLogs(
  logsDir: string,
  retentionDays: number,
  limits: LogRotationLimits = DEFAULT_LOG_ROTATION_LIMITS
): Promise<CleanupLogsResult> {
  try {
    const result = pruneLogFiles(logsDir, { ...limits, retentionDays });
    return { deletedCount: result.deleted.length, errorCount: result.errors.length, errors: result.errors };
  } catch (error) {
    // If we can't read the directory at all, that's a critical error
    throw new Error(`Failed to read logs directory: ${error instanceof Error ? error.message : String(error)}`);
  }
}
