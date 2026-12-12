/**
 * YAN-612: a process without the job system lease must never run jobs, whether woken by an
 * enqueue notification or by an active drain that outlives the lease.
 */
import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { jobQueueQueries } from '#db/queries/jobQueue.ts';
import { jobDispatcher } from '#jobs/dispatcher.ts';
import { jobQueueRegistry } from '#jobs/queueRegistry.ts';
import { enqueueJob } from '#jobs/queueService.ts';
import type { JobHandler } from '#jobs/queueTypes.ts';
import { logger } from '#logger/logger.ts';

function gatedTest(name: string, fn: (gate: { open: boolean }) => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/dispatcher-gate-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });
      const originalHandler = jobQueueRegistry.get('logs.cleanup');
      const originals = { debug: logger.debug, info: logger.info, warn: logger.warn, error: logger.error };
      const gate = { open: true };
      db.close();
      config.setBasePath(tempBasePath);
      try {
        await db.initialize();
        await runMigrations();
        logger.debug = async () => {};
        logger.info = async () => {};
        logger.warn = async () => {};
        logger.error = async () => {};
        jobDispatcher.setDispatchGate(() => gate.open);
        await fn(gate);
      } finally {
        jobDispatcher.setDispatchGate(() => true);
        jobDispatcher.stop();
        if (originalHandler) jobQueueRegistry.register('logs.cleanup', originalHandler);
        Object.assign(logger, originals);
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

const tick = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const statusOf = (id: number) => jobQueueQueries.getById(id)?.status;
const enqueueDue = () => enqueueJob({ jobType: 'logs.cleanup', runAt: new Date().toISOString(), source: 'manual' });

gatedTest('dispatcher gate: an enqueue in a process without the lease runs nothing', async (gate) => {
  let runs = 0;
  jobQueueRegistry.register('logs.cleanup', (() => {
    runs++;
    return Promise.resolve({ status: 'success', output: 'ok' });
  }) as JobHandler);

  gate.open = false;
  const job = enqueueDue();
  await tick();
  assertEquals(runs, 0);
  assertEquals(statusOf(job.id), 'queued');
});

gatedTest('dispatcher gate: an active drain claims no further job after the lease is lost', async (gate) => {
  let runs = 0;
  const { promise: firstStarted, resolve: markStarted } = Promise.withResolvers<void>();
  const { promise: releaseFirst, resolve: finishFirst } = Promise.withResolvers<void>();
  jobQueueRegistry.register('logs.cleanup', (async () => {
    runs++;
    if (runs === 1) {
      markStarted();
      await releaseFirst;
    }
    return { status: 'success', output: 'ok' };
  }) as JobHandler);

  const first = enqueueDue();
  await firstStarted;
  const second = enqueueDue();

  gate.open = false; // lease lost while the first job is in flight
  finishFirst();
  await tick();

  assertEquals(runs, 1);
  assertEquals(statusOf(second.id), 'queued');
  assertEquals(statusOf(first.id) === 'running', false);
});

gatedTest('dispatcher poll: the lease holder picks up work another process enqueued', async () => {
  let runs = 0;
  jobQueueRegistry.register('logs.cleanup', (() => {
    runs++;
    return Promise.resolve({ status: 'success', output: 'ok' });
  }) as JobHandler);

  // Another process inserts a due job; it cannot notify this process's dispatcher.
  const id = jobQueueQueries.create({ jobType: 'logs.cleanup', runAt: new Date().toISOString(), source: 'manual' });
  await tick();
  assertEquals(runs, 0);

  jobDispatcher.pollQueue(); // what the holder does on each heartbeat
  await tick();
  assertEquals(runs, 1);
  assertEquals(statusOf(id) === 'queued', false);
});

gatedTest('dispatcher poll: a process without the lease does not pick up work', async (gate) => {
  let runs = 0;
  jobQueueRegistry.register('logs.cleanup', (() => {
    runs++;
    return Promise.resolve({ status: 'success', output: 'ok' });
  }) as JobHandler);
  gate.open = false;
  const id = jobQueueQueries.create({ jobType: 'logs.cleanup', runAt: new Date().toISOString(), source: 'manual' });
  jobDispatcher.pollQueue();
  await tick();
  assertEquals(runs, 0);
  assertEquals(statusOf(id), 'queued');
});
