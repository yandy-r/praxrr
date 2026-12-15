/**
 * Console (stdout) format and color selection: `LOG_FORMAT`, `NO_COLOR` and TTY detection.
 * Must not import `#config`: the parser launcher uses it before the config singleton loads.
 */

import { colors } from './colors.ts';
import type { LogEntry, LogFormat } from './types.ts';

/** Parse `LOG_FORMAT`. Unset or unknown values fall back to `text`. */
export function parseLogFormat(raw: string | undefined): LogFormat {
  return raw?.trim().toLowerCase() === 'json' ? 'json' : 'text';
}

export function resolveLogFormat(): LogFormat {
  return parseLogFormat(Deno.env.get('LOG_FORMAT'));
}

/** Colors need a terminal and no `NO_COLOR` (any non-empty value disables, see no-color.org). */
export function isColorEnabled(
  stream: { isTerminal(): boolean } = Deno.stdout,
  noColor: string | undefined = Deno.env.get('NO_COLOR')
): boolean {
  return !noColor && stream.isTerminal();
}

export function colorize(text: string, color: string, enabled: boolean): string {
  return enabled ? `${color}${text}${colors.reset}` : text;
}

/**
 * One JSON stdout line. Same shape as the log file entry, except `source` and `requestId` are
 * always present (null when unknown) so log pipelines can rely on the fields.
 */
export function formatJsonLine(entry: LogEntry): string {
  const { timestamp, level, message, source, requestId, meta } = entry;
  return JSON.stringify({
    timestamp,
    level,
    message,
    source: source ?? null,
    requestId: requestId ?? null,
    ...(meta !== undefined ? { meta } : {}),
  });
}
