/**
 * Logger with console and file output
 * Supports configurable settings, daily files, size-based rotation, and bounded retention
 * Can run independently with provided config or use system defaults
 */

import { config } from '#config';
import { colors } from './colors.ts';
import { colorize, formatJsonLine, isColorEnabled, resolveLogFormat } from './consoleFormat.ts';
import { currentRequestId } from './requestContext.ts';
import { logSettings } from './settings.ts';
import { sanitizeLogMeta } from './sanitizer.ts';
import type { LogEntry, LoggerConfig, LogLevel, LogOptions } from './types.ts';
import { DEFAULT_LOG_ROTATION_LIMITS, logFileName, pruneLogFiles, resolveActiveSegment } from './rotation.ts';

const encoder = new TextEncoder();

class Logger {
  private config: Required<LoggerConfig>;
  /** Active file state; reset when the UTC day changes. */
  private activeDate: string | null = null;
  private activeSegment = 0;
  private activeBytes = 0;
  /** Age retention waits for persisted settings; until then only count/size limits apply. */
  private ageRetentionPending = false;

  constructor(config?: LoggerConfig) {
    // Use provided config or sensible defaults
    this.config = {
      logsDir: config?.logsDir ?? '/tmp/logs',
      enabled: config?.enabled ?? true,
      fileLogging: config?.fileLogging ?? true,
      consoleLogging: config?.consoleLogging ?? true,
      minLevel: config?.minLevel ?? 'INFO',
      rotation: config?.rotation ?? DEFAULT_LOG_ROTATION_LIMITS,
      format: config?.format ?? resolveLogFormat(),
      color: config?.color ?? isColorEnabled(),
    };
  }

  private paint(text: string, color: string): string {
    return colorize(text, color, this.config.color);
  }

  /** Human-readable console line: `timestamp | LEVEL | message | [source] | meta`. */
  private formatTextLine(entry: LogEntry, levelColor: string): string {
    return [
      this.paint(entry.timestamp, colors.grey),
      this.paint(entry.level.padEnd(5), levelColor),
      entry.message,
      entry.source ? this.paint(`[${entry.source}]`, colors.grey) : '',
      entry.meta ? this.paint(JSON.stringify(entry.meta), colors.grey) : '',
    ]
      .filter(Boolean)
      .join(' | ');
  }

  /** Build the entry shared by the file and JSON console sinks. `meta` must already be sanitized. */
  private createEntry(level: LogLevel, message: string, source?: string, meta?: unknown): LogEntry {
    const requestId = currentRequestId();
    return {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(source ? { source } : {}),
      ...(requestId ? { requestId } : {}),
      ...(meta ? { meta } : {}),
    };
  }

  private activePath(): string {
    return `${this.config.logsDir}/${logFileName(this.activeDate!, this.activeSegment)}`;
  }

  /**
   * Resolve the file the next `bytes` should go to: today's `YYYY-MM-DD.log`, or the next
   * `YYYY-MM-DD.N.log` segment once the active file would pass the size cap. Retention is
   * enforced whenever the active file changes (first write, new day, new segment).
   */
  private getLogFilePath(bytes: number): string {
    const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const { maxFileBytes } = this.config.rotation;

    if (date !== this.activeDate) {
      const active = resolveActiveSegment(this.config.logsDir, date, maxFileBytes);
      this.activeDate = date;
      this.activeSegment = active.segment;
      this.activeBytes = active.size;
      if (this.activeBytes > 0 && this.activeBytes + bytes > maxFileBytes) {
        this.activeSegment++;
        this.activeBytes = 0;
      }
      this.enforceRetention();
    } else if (this.activeBytes > 0 && this.activeBytes + bytes > maxFileBytes) {
      this.activeSegment++;
      this.activeBytes = 0;
      this.enforceRetention();
    } else if (this.ageRetentionPending && logSettings.isLoaded()) {
      this.enforceRetention();
    }

    return this.activePath();
  }

  /**
   * Delete files outside the age/count/size policy, never the active file. Before persisted
   * settings load (early startup), the default retention days could delete logs the saved
   * setting keeps, so age pruning is deferred to the first write after they load.
   */
  private enforceRetention(): void {
    const settingsLoaded = logSettings.isLoaded();
    this.ageRetentionPending = !settingsLoaded;
    try {
      const retentionDays = settingsLoaded ? logSettings.get().retention_days : null;
      const result = pruneLogFiles(
        this.config.logsDir,
        { ...this.config.rotation, retentionDays },
        { protectedPath: this.activePath() }
      );
      for (const { file, error } of result.errors) {
        console.error(`Failed to delete rotated log file ${file}:`, error);
      }
    } catch {
      // Logs directory missing or unreadable: nothing to prune yet.
    }
  }

  /** Append one JSON line to the active log file, rotating first when needed. */
  private writeEntry(entry: LogEntry): void {
    const line = JSON.stringify(entry) + '\n';
    const bytes = encoder.encode(line).length;

    try {
      // Ensure logs directory exists
      try {
        Deno.mkdirSync(this.config.logsDir, { recursive: true });
      } catch {
        // Directory may already exist.
      }

      Deno.writeTextFileSync(this.getLogFilePath(bytes), line, { append: true });
      this.activeBytes += bytes;
    } catch (error) {
      // If file write fails, at least we have console output
      console.error('Failed to write to log file:', error);
    }
  }

  /**
   * Check if logging is enabled
   */
  private isEnabled(): boolean {
    const currentSettings = logSettings.get();
    return currentSettings.enabled === 1;
  }

  /**
   * Check if file logging is enabled
   */
  private isFileLoggingEnabled(): boolean {
    const currentSettings = logSettings.get();
    return currentSettings.file_logging === 1;
  }

  /**
   * Check if console logging is enabled
   */
  private isConsoleLoggingEnabled(): boolean {
    const currentSettings = logSettings.get();
    return currentSettings.console_logging === 1;
  }

  /**
   * Check if a log level should be logged based on minimum level
   */
  private shouldLog(level: LogLevel): boolean {
    if (!this.isEnabled()) {
      return false;
    }

    // Get fresh settings from database instead of using cached config
    const currentSettings = logSettings.get();
    const currentMinLevel = currentSettings.min_level;

    const levels: LogLevel[] = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
    const minIndex = levels.indexOf(currentMinLevel);
    const levelIndex = levels.indexOf(level);

    return levelIndex >= minIndex;
  }

  private log(level: LogLevel, color: string, message: string, options?: LogOptions): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const sanitizedMeta = options?.meta ? sanitizeLogMeta(options.meta) : undefined;

    const entry = this.createEntry(level, message, options?.source, sanitizedMeta);

    if (this.isConsoleLoggingEnabled()) {
      console.log(this.config.format === 'json' ? formatJsonLine(entry) : this.formatTextLine(entry, color));
    }

    // File output (JSON)
    if (this.isFileLoggingEnabled()) {
      this.writeEntry(entry);
    }
  }

  async debug(message: string, options?: LogOptions): Promise<void> {
    this.log('DEBUG', colors.cyan, message, options);
  }

  async info(message: string, options?: LogOptions): Promise<void> {
    this.log('INFO', colors.green, message, options);
  }

  async warn(message: string, options?: LogOptions): Promise<void> {
    this.log('WARN', colors.yellow, message, options);
  }

  async error(message: string, options?: LogOptions): Promise<void> {
    this.log('ERROR', colors.red, message, options);
  }

  async errorWithTrace(message: string, error?: Error, options?: LogOptions): Promise<void> {
    this.log('ERROR', colors.red, message, options);

    if (!error?.stack) return;

    const meta = sanitizeLogMeta({ stack: error.stack }) as { stack?: unknown };
    const entry = this.createEntry('ERROR', 'Stack trace', options?.source, meta);

    // Print stack trace to console
    if (this.isConsoleLoggingEnabled()) {
      console.log(this.config.format === 'json' ? formatJsonLine(entry) : this.paint(String(meta.stack), colors.grey));
    }

    if (this.isFileLoggingEnabled()) {
      this.writeEntry(entry);
    }
  }
}

// Export Logger class for creating custom instances (for testing)
export { Logger };

/**
 * Default logger singleton for production use
 * Uses system config and database settings
 *
 * For testing, create a standalone Logger instance:
 * @example
 * import { Logger } from './logger.ts';
 * const testLogger = new Logger({ logsDir: '/tmp/test-logs', minLevel: 'DEBUG' });
 * await testLogger.info('test message');
 */
const settings = logSettings.get();
export const logger = new Logger({
  logsDir: config.paths.logs,
  enabled: settings.enabled === 1,
  fileLogging: settings.file_logging === 1,
  consoleLogging: settings.console_logging === 1,
  minLevel: settings.min_level,
  rotation: config.logRotation,
});
