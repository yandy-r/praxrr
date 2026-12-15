/** Formats the spawned parser's output for Praxrr's own stdout. */

import { colors } from '../logger/colors.ts';
import { colorize, formatJsonLine, isColorEnabled, resolveLogFormat } from '../logger/consoleFormat.ts';
import { sanitizeLogMeta } from '../logger/sanitizer.ts';
import type { LogFormat } from '../logger/types.ts';

const LEVELS = new Set(['DEBUG', 'INFO', 'WARN', 'ERROR']);

/** Parse one of the parser's structured (slog JSON) lines; null for anything else. */
function parseStructuredLine(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function formatParserLine(
  line: string,
  format: LogFormat = resolveLogFormat(),
  color: boolean = isColorEnabled()
): string {
  if (format === 'text') return `${colorize('[parser]', colors.yellow, color)} ${line}`;

  const { time, level, msg, ...rest } = parseStructuredLine(line) ?? {};
  return formatJsonLine({
    timestamp: typeof time === 'string' ? time : new Date().toISOString(),
    level: typeof level === 'string' && LEVELS.has(level) ? level : 'INFO',
    message: String(sanitizeLogMeta(typeof msg === 'string' ? msg : line)),
    source: 'Parser',
    ...(Object.keys(rest).length > 0 ? { meta: sanitizeLogMeta(rest) } : {}),
  });
}
