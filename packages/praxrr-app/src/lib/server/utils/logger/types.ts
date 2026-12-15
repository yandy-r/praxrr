/**
 * Logger types and interfaces
 */

import type { LogRotationLimits } from './rotation.ts';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

/** Console output format (`LOG_FORMAT`); log files are always JSON */
export type LogFormat = 'text' | 'json';

export interface LogOptions {
  /** Optional metadata to include with the log */
  meta?: unknown;
  /** Optional source/context tag (e.g., "database", "api") */
  source?: string;
}

export interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  source?: string;
  /** HTTP request the entry was logged for (`X-Request-Id`) */
  requestId?: string;
  meta?: unknown;
}

/**
 * Logger configuration
 * Allows logger to run independently without config/database dependencies
 */
export interface LoggerConfig {
  /** Directory where log files will be written (e.g., "/app/logs") */
  logsDir: string;
  /** Master toggle for all logging */
  enabled?: boolean;
  /** Enable file logging */
  fileLogging?: boolean;
  /** Enable console logging */
  consoleLogging?: boolean;
  /** Minimum log level to output */
  minLevel?: LogLevel;
  /** Size-rotation and retention limits (defaults: 10 MB per file, 10 files, 50 MB total) */
  rotation?: LogRotationLimits;
  /** Console output format (default: `LOG_FORMAT`) */
  format?: LogFormat;
  /** Color text console output (default: off when `NO_COLOR` is set or stdout is not a TTY) */
  color?: boolean;
}
