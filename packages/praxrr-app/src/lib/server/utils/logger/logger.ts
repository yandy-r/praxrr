/**
 * Logger with console and file output
 * Supports configurable settings, daily files, size-based rotation, and bounded retention
 * Can run independently with provided config or use system defaults
 */

import { config } from '#config';
import { colors } from './colors.ts';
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
    };
  }

  private formatTimestamp(): string {
    const timestamp = new Date().toISOString();
    return `${colors.grey}${timestamp}${colors.reset}`;
  }

  private formatLevel(level: string, color: string): string {
    return `${color}${level.padEnd(5)}${colors.reset}`;
  }

  private formatSource(source?: string): string {
    if (!source) return '';
    return `${colors.grey}[${source}]${colors.reset}`;
  }

  private formatMeta(meta?: unknown): string {
    if (!meta) return '';
    return `${colors.grey}${JSON.stringify(meta)}${colors.reset}`;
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
    // Check if this log level should be logged
    if (!this.shouldLog(level)) {
      return;
    }

    const sanitizedMeta = options?.meta ? sanitizeLogMeta(options.meta) : undefined;

    const timestamp = new Date().toISOString();

    // Console output (colored)
    if (this.isConsoleLoggingEnabled()) {
      const consoleParts = [
        this.formatTimestamp(),
        this.formatLevel(level, color),
        message,
        options?.source ? this.formatSource(options.source) : '',
        sanitizedMeta ? this.formatMeta(sanitizedMeta) : '',
      ].filter(Boolean);

      console.log(consoleParts.join(' | '));
    }

    // File output (JSON)
    if (this.isFileLoggingEnabled()) {
      const logEntry: LogEntry = {
        timestamp,
        level,
        message,
        ...(options?.source ? { source: options.source } : {}),
        ...(sanitizedMeta ? { meta: sanitizedMeta } : {}),
      };

      this.writeEntry(logEntry);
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

    // Print stack trace to console
    if (error?.stack && this.isConsoleLoggingEnabled()) {
      const sanitizedTraceMeta = sanitizeLogMeta({ stack: error.stack }) as { stack?: unknown };
      console.log(`${colors.grey}${String(sanitizedTraceMeta.stack)}${colors.reset}`);
    }

    // Write stack trace to file
    if (error?.stack && this.isFileLoggingEnabled()) {
      const traceEntry: LogEntry = {
        timestamp: new Date().toISOString(),
        level: 'ERROR',
        message: 'Stack trace',
        meta: sanitizeLogMeta({ stack: error.stack }),
      };

      this.writeEntry(traceEntry);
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
