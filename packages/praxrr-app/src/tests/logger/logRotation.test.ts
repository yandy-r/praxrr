/**
 * Log rotation and retention (YAN-3386): size-based segments, file-count, total-size, and age caps.
 */

import { assertEquals, assertThrows } from '@std/assert';
import { Logger } from '../../lib/server/utils/logger/logger.ts';
import {
  DEFAULT_LOG_ROTATION_LIMITS,
  listLogFiles,
  logFileName,
  logRotationLimitsFromMb,
  parseLogFileName,
  pruneLogFiles,
  resolveActiveSegment,
} from '../../lib/server/utils/logger/rotation.ts';
import { cleanupLogs } from '../../lib/server/jobs/logic/cleanupLogs.ts';

const MB = 1024 * 1024;
const NOW = new Date('2026-12-10T12:00:00.000Z');

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
}

function todayUtc(): string {
  return new Date().toISOString().split('T')[0];
}

async function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: 'praxrr-log-rotation-' });
  try {
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

function writeSized(dir: string, name: string, bytes: number): void {
  Deno.writeTextFileSync(`${dir}/${name}`, 'x'.repeat(bytes));
}

function names(dir: string): string[] {
  return listLogFiles(dir).map((f) => f.name);
}

const policy = (overrides: Partial<Parameters<typeof pruneLogFiles>[1]> = {}) => ({
  maxFileBytes: 100,
  maxFiles: 100,
  maxTotalBytes: 1_000_000,
  retentionDays: 30,
  ...overrides,
});

Deno.test('parseLogFileName accepts daily files and rotation segments only', () => {
  assertEquals(parseLogFileName('2026-12-10.log'), { date: '2026-12-10', segment: 0 });
  assertEquals(parseLogFileName('2026-12-10.3.log'), { date: '2026-12-10', segment: 3 });
  assertEquals(parseLogFileName('app.log'), null);
  assertEquals(parseLogFileName('2026-12-10.txt'), null);
  assertEquals(parseLogFileName('log-2026-12-10.log'), null);
  assertEquals(logFileName('2026-12-10', 0), '2026-12-10.log');
  assertEquals(logFileName('2026-12-10', 2), '2026-12-10.2.log');
});

Deno.test('default limits are 10 MB per file, 10 files, 50 MB total; MB settings override', () => {
  assertEquals(DEFAULT_LOG_ROTATION_LIMITS, { maxFileBytes: 10 * MB, maxFiles: 10, maxTotalBytes: 50 * MB });
  assertEquals(logRotationLimitsFromMb({ maxFileSizeMb: 2, maxFiles: 3, maxTotalSizeMb: 7 }), {
    maxFileBytes: 2 * MB,
    maxFiles: 3,
    maxTotalBytes: 7 * MB,
  });
  assertEquals(logRotationLimitsFromMb({ maxFiles: null }).maxFiles, 10);
});

Deno.test('listLogFiles orders newest first by date then segment', async () => {
  await withTempDir((dir) => {
    for (const name of ['2026-12-09.log', '2026-12-10.log', '2026-12-10.2.log', '2026-12-10.1.log', 'app.log']) {
      writeSized(dir, name, 1);
    }
    assertEquals(names(dir), ['2026-12-10.2.log', '2026-12-10.1.log', '2026-12-10.log', '2026-12-09.log']);
  });
});

Deno.test('resolveActiveSegment continues the latest segment, or opens the next when it is full', async () => {
  await withTempDir((dir) => {
    assertEquals(resolveActiveSegment(dir, '2026-12-10', 100), { segment: 0, size: 0 });
    writeSized(dir, '2026-12-10.log', 100);
    writeSized(dir, '2026-12-10.1.log', 40);
    assertEquals(resolveActiveSegment(dir, '2026-12-10', 100), { segment: 1, size: 40 });
    writeSized(dir, '2026-12-10.1.log', 100);
    assertEquals(resolveActiveSegment(dir, '2026-12-10', 100), { segment: 2, size: 0 });
  });
  assertEquals(resolveActiveSegment('/nonexistent/praxrr-logs', '2026-12-10', 100), { segment: 0, size: 0 });
});

Deno.test('pruneLogFiles deletes files older than the retention window', async () => {
  await withTempDir((dir) => {
    writeSized(dir, `${daysAgo(0)}.log`, 10);
    writeSized(dir, `${daysAgo(30)}.log`, 10);
    writeSized(dir, `${daysAgo(31)}.log`, 10);
    writeSized(dir, `${daysAgo(31)}.1.log`, 10);
    const result = pruneLogFiles(dir, policy(), { now: NOW });
    assertEquals(result.deleted.sort(), [`${daysAgo(31)}.1.log`, `${daysAgo(31)}.log`]);
    assertEquals(names(dir), [`${daysAgo(0)}.log`, `${daysAgo(30)}.log`]);
  });
});

Deno.test('pruneLogFiles keeps at most maxFiles, dropping the oldest', async () => {
  await withTempDir((dir) => {
    for (let i = 0; i < 6; i++) writeSized(dir, `${daysAgo(i)}.log`, 10);
    const result = pruneLogFiles(dir, policy({ maxFiles: 4 }), { now: NOW });
    assertEquals(result.deleted.length, 2);
    assertEquals(
      names(dir),
      [0, 1, 2, 3].map((i) => `${daysAgo(i)}.log`)
    );
  });
});

Deno.test('pruneLogFiles caps total bytes and drops everything older than the first overflow', async () => {
  await withTempDir((dir) => {
    writeSized(dir, `${daysAgo(0)}.log`, 40);
    writeSized(dir, `${daysAgo(1)}.log`, 40);
    writeSized(dir, `${daysAgo(2)}.log`, 40); // 120 > 100: overflow
    writeSized(dir, `${daysAgo(3)}.log`, 5); // would fit, but older than the overflow
    pruneLogFiles(dir, policy({ maxTotalBytes: 100 }), { now: NOW });
    assertEquals(names(dir), [`${daysAgo(0)}.log`, `${daysAgo(1)}.log`]);
  });
});

Deno.test('pruneLogFiles never deletes the newest or protected file for size/count', async () => {
  await withTempDir((dir) => {
    writeSized(dir, `${daysAgo(0)}.1.log`, 500);
    writeSized(dir, `${daysAgo(0)}.log`, 500);
    pruneLogFiles(dir, policy({ maxTotalBytes: 100, maxFiles: 1 }), { now: NOW });
    assertEquals(names(dir), [`${daysAgo(0)}.1.log`]);

    // With an explicit active file, only that file is exempt from the count/size caps.
    writeSized(dir, `${daysAgo(0)}.2.log`, 1);
    const protectedPath = `${dir}/${daysAgo(0)}.1.log`;
    pruneLogFiles(dir, policy({ maxFiles: 1 }), { now: NOW, protectedPath });
    assertEquals(names(dir), [`${daysAgo(0)}.1.log`]);
  });
});

Deno.test('pruneLogFiles reserves a slot for a not-yet-created active segment', async () => {
  await withTempDir((dir) => {
    writeSized(dir, `${daysAgo(0)}.1.log`, 10);
    writeSized(dir, `${daysAgo(0)}.log`, 10);
    pruneLogFiles(dir, policy({ maxFiles: 2 }), { now: NOW, protectedPath: `${dir}/${daysAgo(0)}.2.log` });
    assertEquals(names(dir), [`${daysAgo(0)}.1.log`]);
  });
});

Deno.test('pruneLogFiles ignores non-log files and throws on a missing directory', async () => {
  await withTempDir((dir) => {
    writeSized(dir, 'app.log', 10_000);
    writeSized(dir, 'notes.txt', 10_000);
    writeSized(dir, `${daysAgo(0)}.log`, 10);
    writeSized(dir, `${daysAgo(1)}.log`, 10);
    pruneLogFiles(dir, policy({ maxFiles: 1 }), { now: NOW });
    assertEquals([...Deno.readDirSync(dir)].map((e) => e.name).sort(), [`${daysAgo(0)}.log`, 'app.log', 'notes.txt']);
  });
  assertThrows(() => pruneLogFiles('/nonexistent/praxrr-logs', policy()));
});

Deno.test('cleanupLogs applies count and size limits as well as age', async () => {
  await withTempDir(async (dir) => {
    const today = new Date();
    const day = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString().split('T')[0];
    for (let i = 0; i < 5; i++) writeSized(dir, `${day(i)}.log`, 10);
    writeSized(dir, `${day(40)}.log`, 10);
    const result = await cleanupLogs(dir, 30, { maxFileBytes: 100, maxFiles: 3, maxTotalBytes: 1000 });
    assertEquals(result.deletedCount, 3);
    assertEquals(result.errorCount, 0);
    assertEquals(
      names(dir),
      [0, 1, 2].map((i) => `${day(i)}.log`)
    );
  });
});

Deno.test('Logger rotates into numbered segments at the size cap and bounds kept files', async () => {
  await withTempDir(async (dir) => {
    const logger = new Logger({
      logsDir: dir,
      minLevel: 'DEBUG',
      consoleLogging: false,
      rotation: { maxFileBytes: 400, maxFiles: 3, maxTotalBytes: 100_000 },
    });
    const originalLog = console.log;
    console.log = () => {};
    try {
      for (let i = 0; i < 40; i++) await logger.info(`message ${i} ${'y'.repeat(60)}`);
    } finally {
      console.log = originalLog;
    }

    const files = listLogFiles(dir);
    const today = todayUtc();
    assertEquals(files.length, 3);
    for (const file of files) {
      assertEquals(file.date, today);
      assertEquals(file.size <= 400, true, `${file.name} is ${file.size} bytes`);
    }
    // Newest segment holds the latest entry; segments are contiguous.
    const segments = files.map((f) => f.segment);
    assertEquals(segments, [segments[0], segments[0] - 1, segments[0] - 2]);
    const newest = Deno.readTextFileSync(files[0].path).trim().split('\n');
    assertEquals(JSON.parse(newest[newest.length - 1]).message.startsWith('message 39 '), true);
  });
});

Deno.test('Logger resumes the existing segment for today instead of overwriting it', async () => {
  await withTempDir(async (dir) => {
    const today = todayUtc();
    writeSized(dir, `${today}.log`, 1000);
    writeSized(dir, `${today}.1.log`, 10);
    const logger = new Logger({
      logsDir: dir,
      consoleLogging: false,
      rotation: { maxFileBytes: 1000, maxFiles: 10, maxTotalBytes: 100_000 },
    });
    const originalLog = console.log;
    console.log = () => {};
    try {
      await logger.info('resumed');
    } finally {
      console.log = originalLog;
    }
    assertEquals(Deno.statSync(`${dir}/${today}.log`).size, 1000);
    const lines = Deno.readTextFileSync(`${dir}/${today}.1.log`).split('\n');
    assertEquals(JSON.parse(lines[0].slice(10)).message, 'resumed');
  });
});

Deno.test('Logger prunes oversized history on its first write (post-upgrade cleanup)', async () => {
  await withTempDir(async (dir) => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().split('T')[0];
    for (let i = 1; i <= 20; i++) writeSized(dir, `${day(i)}.log`, 1000);
    const logger = new Logger({
      logsDir: dir,
      consoleLogging: false,
      rotation: { maxFileBytes: 10_000, maxFiles: 5, maxTotalBytes: 3_500 },
    });
    const originalLog = console.log;
    console.log = () => {};
    try {
      await logger.info('first write after upgrade');
    } finally {
      console.log = originalLog;
    }
    const files = listLogFiles(dir);
    assertEquals(files[0].name, `${todayUtc()}.log`);
    assertEquals(files.length <= 5, true);
    assertEquals(files.reduce((sum, f) => sum + f.size, 0) <= 3_500, true);
  });
});

Deno.test('logRotationLimitsFromMb rejects a per-file size above the total size', () => {
  assertThrows(() => logRotationLimitsFromMb({ maxFileSizeMb: 100 }), Error, 'PRAXRR_LOG_MAX_FILE_SIZE_MB');
  assertEquals(logRotationLimitsFromMb({ maxFileSizeMb: 50, maxTotalSizeMb: 50 }).maxFileBytes, 50 * MB);
});

Deno.test('pruneLogFiles expires future-dated files and protects the newest real file', async () => {
  await withTempDir((dir) => {
    const future = new Date(NOW.getTime() + 20 * 86_400_000).toISOString().split('T')[0];
    writeSized(dir, `${future}.log`, 10);
    writeSized(dir, `${daysAgo(0)}.log`, 10);
    writeSized(dir, `${daysAgo(1)}.log`, 10);
    const result = pruneLogFiles(dir, policy({ maxFiles: 1 }), { now: NOW });
    assertEquals(result.deleted.sort(), [`${daysAgo(1)}.log`, `${future}.log`].sort());
    assertEquals(names(dir), [`${daysAgo(0)}.log`]);
  });
});

Deno.test('Logger opens a new segment on resume when the next entry would pass the cap', async () => {
  await withTempDir(async (dir) => {
    const today = todayUtc();
    writeSized(dir, `${today}.log`, 990);
    const logger = new Logger({
      logsDir: dir,
      rotation: { maxFileBytes: 1000, maxFiles: 10, maxTotalBytes: 100_000 },
    });
    const originalLog = console.log;
    console.log = () => {};
    try {
      await logger.info('does not fit in the remaining 10 bytes');
    } finally {
      console.log = originalLog;
    }
    assertEquals(Deno.statSync(`${dir}/${today}.log`).size, 990);
    assertEquals(names(dir), [`${today}.1.log`, `${today}.log`]);
  });
});

Deno.test('pruneLogFiles with null retention days applies only count/size limits', async () => {
  await withTempDir((dir) => {
    writeSized(dir, `${daysAgo(0)}.log`, 10);
    writeSized(dir, `${daysAgo(400)}.log`, 10);
    pruneLogFiles(dir, policy({ retentionDays: null }), { now: NOW });
    assertEquals(names(dir), [`${daysAgo(0)}.log`, `${daysAgo(400)}.log`]);
  });
});

Deno.test('Logger defers age pruning until persisted log settings load', async () => {
  // logSettings is never loaded in unit tests, so get() returns the 30-day default.
  await withTempDir(async (dir) => {
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString().split('T')[0];
    writeSized(dir, `${old}.log`, 10);
    const logger = new Logger({ logsDir: dir, rotation: { maxFileBytes: 1000, maxFiles: 10, maxTotalBytes: 100_000 } });
    const originalLog = console.log;
    console.log = () => {};
    try {
      await logger.info('early startup write');
    } finally {
      console.log = originalLog;
    }
    assertEquals(names(dir), [`${todayUtc()}.log`, `${old}.log`]);
  });
});

Deno.test({
  name: 'pruneLogFiles reports files it cannot stat as errors',
  ignore: Deno.build.os === 'windows',
  fn: async () => {
    await withTempDir(async (dir) => {
      writeSized(dir, `${daysAgo(40)}.log`, 10);
      await Deno.chmod(dir, 0o444); // listable, but entries cannot be stat-ed
      try {
        try {
          Deno.statSync(`${dir}/${daysAgo(40)}.log`);
          return; // Running as root: permissions are not enforced, nothing to test.
        } catch {
          // Expected: permission denied.
        }
        const result = pruneLogFiles(dir, policy(), { now: NOW });
        assertEquals(result.deleted, []);
        assertEquals(
          result.errors.map((e) => e.file),
          [`${daysAgo(40)}.log`]
        );
      } finally {
        await Deno.chmod(dir, 0o755);
      }
    });
  },
});
