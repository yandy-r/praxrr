/**
 * YAN-533: `LOG_FORMAT=json` stdout, `NO_COLOR`/TTY color control, and request IDs in log entries.
 */

import { assert, assertEquals, assertMatch } from '@std/assert';
import { Logger } from '#logger/logger.ts';
import { isColorEnabled, parseLogFormat } from '#logger/consoleFormat.ts';
import { currentRequestId, resolveRequestId, runWithRequestId } from '#logger/requestContext.ts';
import { printBanner } from '#logger/startup.ts';
import type { LoggerConfig } from '#logger/types.ts';
import { formatParserLine } from '#utils/parser/outputFormat.ts';

const ESC = '\x1b[';
const API_KEY = 'deadbeefdeadbeefdeadbeefdeadbeef';
const tty = { isTerminal: () => true };
const pipe = { isTerminal: () => false };

/** Run `fn` with a logger writing to a temp dir; returns its stdout lines and file entries. */
async function capture(
  options: Partial<LoggerConfig>,
  fn: (logger: Logger) => Promise<void>
): Promise<{ stdout: string[]; file: Record<string, unknown>[] }> {
  const logsDir = await Deno.makeTempDir({ prefix: 'praxrr-structured-stdout-' });
  const stdout: string[] = [];
  const originalLog = console.log;
  console.log = (...args: unknown[]) => void stdout.push(args.map(String).join(' '));
  try {
    await fn(new Logger({ logsDir, ...options }));
    const file: Record<string, unknown>[] = [];
    for (const entry of Deno.readDirSync(logsDir)) {
      const content = Deno.readTextFileSync(`${logsDir}/${entry.name}`);
      file.push(
        ...content
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      );
    }
    return { stdout, file };
  } finally {
    console.log = originalLog;
    await Deno.remove(logsDir, { recursive: true });
  }
}

Deno.test('LOG_FORMAT parsing accepts json in any case and otherwise falls back to text', () => {
  assertEquals(parseLogFormat('json'), 'json');
  assertEquals(parseLogFormat(' JSON '), 'json');
  for (const raw of [undefined, '', 'text', 'yaml']) assertEquals(parseLogFormat(raw), 'text');
});

Deno.test('colors need a TTY and no non-empty NO_COLOR', () => {
  assertEquals(isColorEnabled(tty, ''), true);
  assertEquals(isColorEnabled(tty, '1'), false);
  assertEquals(isColorEnabled(pipe, ''), false);
});

Deno.test('json stdout: every line is one JSON object with the required fields', async () => {
  const { stdout, file } = await capture({ format: 'json', color: true }, async (logger) => {
    await logger.info('startup');
    await runWithRequestId('req-1', async () => {
      await logger.warn('line one\nline two', { source: 'Test', meta: { count: 2 } });
      await logger.errorWithTrace('failed', new Error('boom'), { source: 'Test' });
    });
  });

  assertEquals(stdout.length, 4);
  const entries = stdout.map((line) => {
    assert(!line.includes('\n') && !line.includes(ESC), 'one uncolored line per entry');
    return JSON.parse(line);
  });
  for (const entry of entries) {
    for (const key of ['timestamp', 'level', 'message', 'source', 'requestId']) assert(key in entry, `missing ${key}`);
  }
  assertEquals([entries[0].source, entries[0].requestId], [null, null]);
  assertEquals(entries[1], { ...file[1] }, 'stdout matches the file entry');
  assertEquals(entries[1].meta, { count: 2 });
  assertEquals(
    entries.slice(1).map((entry) => [entry.level, entry.source, entry.requestId]),
    [
      ['WARN', 'Test', 'req-1'],
      ['ERROR', 'Test', 'req-1'],
      ['ERROR', 'Test', 'req-1'],
    ]
  );
  assertEquals(entries[3].message, 'Stack trace');
  assertEquals('requestId' in file[0], false);
});

Deno.test('json stdout: metadata and stack traces are redacted', async () => {
  const { stdout } = await capture({ format: 'json' }, async (logger) => {
    await logger.error('Arr call failed', {
      source: 'Test',
      meta: { apiKey: 'short', note: API_KEY, nested: { password: 'hunter2' }, error: new Error(`key ${API_KEY}`) },
    });
    await logger.errorWithTrace('Arr call failed', new Error(`apikey=${API_KEY}`));
  });

  const output = stdout.join('\n');
  for (const secret of [API_KEY, 'hunter2', '"short"']) assert(!output.includes(secret), `leaked ${secret}`);
  assert(output.includes('[REDACTED]'));
});

Deno.test('text stdout: colored only when enabled, with an unchanged layout', async () => {
  const log = (logger: Logger) => logger.info('hello', { source: 'Test', meta: { a: 1 } });
  const colored = await capture({ format: 'text', color: true }, log);
  assert(colored.stdout[0].includes(ESC));

  const plain = await capture({ format: 'text', color: false }, async (logger) => {
    await log(logger);
    await logger.errorWithTrace('failed', new Error('boom'));
  });
  assert(!plain.stdout.join('').includes(ESC));
  assertMatch(plain.stdout[0], /^\d{4}-\d\d-\d\dT[\d:.]+Z \| INFO {2}\| hello \| \[Test\] \| \{"a":1\}$/);
});

Deno.test('json stdout: the startup banner is not printed', () => {
  const original = Deno.env.get('LOG_FORMAT');
  const originalLog = console.log;
  let printed = 0;
  console.log = () => void printed++;
  Deno.env.set('LOG_FORMAT', 'json');
  try {
    printBanner();
    assertEquals(printed, 0);
  } finally {
    console.log = originalLog;
    if (original === undefined) Deno.env.delete('LOG_FORMAT');
    else Deno.env.set('LOG_FORMAT', original);
  }
});

Deno.test('parser output: structured lines are mapped and redacted, plain lines are wrapped', () => {
  const structured = JSON.parse(
    formatParserLine(
      JSON.stringify({ time: '2026-12-15T00:00:00Z', level: 'WARN', msg: 'slow', ms: 12, token: 'abc' }),
      'json'
    )
  );
  assertEquals(structured, {
    timestamp: '2026-12-15T00:00:00Z',
    level: 'WARN',
    message: 'slow',
    source: 'Parser',
    requestId: null,
    meta: { ms: 12, token: '[REDACTED]' },
  });

  const plain = JSON.parse(formatParserLine(`panic: ${API_KEY}`, 'json'));
  assertEquals([plain.level, plain.source], ['INFO', 'Parser']);
  assert(!plain.message.includes(API_KEY));

  assertEquals(formatParserLine('ready', 'text', false), '[parser] ready');
  assert(formatParserLine('ready', 'text', true).startsWith(ESC));
});

Deno.test('resolveRequestId reuses plain identifiers and replaces anything else', () => {
  for (const id of ['abc-123', 'f'.repeat(32), crypto.randomUUID(), 'a'.repeat(64)]) {
    assertEquals(resolveRequestId(id), id);
  }
  for (const id of [null, undefined, '', 'a b', 'a\nb', 'a, b', '<script>', 'aaa.bbb.ccc', 'a'.repeat(65)]) {
    assertMatch(resolveRequestId(id), /^[0-9a-f-]{36}$/);
  }
});

Deno.test('request context follows async work, stays isolated, and can be exited', async () => {
  const read = async (id: string) =>
    await runWithRequestId(id, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return currentRequestId();
    });
  assertEquals(await Promise.all([read('a'), read('b')]), ['a', 'b']);
  assertEquals(
    runWithRequestId('a', () => runWithRequestId(undefined, currentRequestId)),
    undefined
  );
  assertEquals(currentRequestId(), undefined);
});
