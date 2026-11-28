/**
 * Log file reader utility
 * Provides functions to read and parse log files
 * Supports reading from multiple files (for daily rotation)
 */

import { config } from '$config';
import type { LogEntry } from './types.ts';

/**
 * Get all log files sorted by modification time (newest first)
 */
async function getLogFiles(): Promise<string[]> {
  const logsDir = config.paths.logs;
  const logFiles: Array<{ path: string; mtime: Date }> = [];

  try {
    for await (const entry of Deno.readDir(logsDir)) {
      if (entry.isFile && entry.name.endsWith('.log')) {
        const filePath = `${logsDir}/${entry.name}`;
        try {
          const stat = await Deno.stat(filePath);
          if (stat.mtime) {
            logFiles.push({ path: filePath, mtime: stat.mtime });
          }
        } catch {
          // Skip files we can't stat
        }
      }
    }
  } catch {
    // If directory doesn't exist, return empty array
    return [];
  }

  // Sort by modification time (newest first)
  logFiles.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

  return logFiles.map((f) => f.path);
}

/**
 * Get all log files with metadata
 */
export async function getLogFilesList(): Promise<
  Array<{ filename: string; path: string; size: number; modified: Date }>
> {
  const logsDir = config.paths.logs;
  const logFiles: Array<{ filename: string; path: string; size: number; modified: Date }> = [];

  try {
    for await (const entry of Deno.readDir(logsDir)) {
      if (entry.isFile && entry.name.endsWith('.log')) {
        const filePath = `${logsDir}/${entry.name}`;
        try {
          const stat = await Deno.stat(filePath);
          if (stat.mtime) {
            logFiles.push({
              filename: entry.name,
              path: filePath,
              size: stat.size,
              modified: stat.mtime,
            });
          }
        } catch {
          // Skip files we can't stat
        }
      }
    }
  } catch {
    // If directory doesn't exist, return empty array
    return [];
  }

  // Sort by modification time (newest first)
  logFiles.sort((a, b) => b.modified.getTime() - a.modified.getTime());

  return logFiles;
}

/**
 * Read logs from a specific file
 * @param filename Name of the log file to read
 * @returns Array of log entries sorted by timestamp (oldest first)
 */
export async function readLogsFromFile(filename: string): Promise<LogEntry[]> {
  try {
    // Only open files the log viewer itself lists; blocks path traversal out of the logs dir.
    const known = await getLogFilesList();
    if (!known.some((f) => f.filename === filename)) {
      return [];
    }
    const logsDir = config.paths.logs;
    const filePath = `${logsDir}/${filename}`;
    const logs: LogEntry[] = [];

    const content = await Deno.readTextFile(filePath);
    const lines = content.split('\n').filter((line) => line.trim());

    // Parse each line as JSON
    for (const line of lines) {
      try {
        const entry = JSON.parse(line) as LogEntry;
        logs.push(entry);
      } catch {
        // Skip invalid JSON lines
      }
    }

    // Sort by timestamp (oldest first)
    logs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return logs;
  } catch (_error) {
    // If anything fails, return empty array
    return [];
  }
}

/**
 * Read all logs from all log files
 * @returns Array of log entries sorted by timestamp (oldest first)
 */
export async function readLastLogs(): Promise<LogEntry[]> {
  try {
    const logFiles = await getLogFiles();
    const logs: LogEntry[] = [];

    // Read from all log files
    for (const filePath of logFiles) {
      try {
        const content = await Deno.readTextFile(filePath);
        const lines = content.split('\n').filter((line) => line.trim());

        // Parse each line as JSON
        for (const line of lines) {
          try {
            const entry = JSON.parse(line) as LogEntry;
            logs.push(entry);
          } catch {
            // Skip invalid JSON lines
          }
        }
      } catch {
        // Skip files we can't read
      }
    }

    // Sort by timestamp (oldest first)
    logs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return logs;
  } catch (_error) {
    // If anything fails, return empty array
    return [];
  }
}

/**
 * Filter options for reading logs
 */
export interface LogFilterOptions {
  source?: string;
  instanceId?: number;
}
