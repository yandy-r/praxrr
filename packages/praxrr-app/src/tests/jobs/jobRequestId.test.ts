/** YAN-533: a job runs under the ID of the request that queued it, and never under a stale one. */

import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { jobQueueQueries } from '#db/queries/jobQueue.ts';
import { jobDispatcher } from '#jobs/dispatcher.ts';
import { jobQueueRegistry } from '#jobs/queueRegistry.ts';
import { enqueueJob } from '#jobs/queueService.ts';
import type { JobHandler } from '#jobs/queueTypes.ts';
import { rememberJobRequest, takeJobRequestId } from '#jobs/requestOrigin.ts';
import { logger } from '#logger/logger.ts';
import { currentRequestId, runWithRequestId } from '#logger/requestContext.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';

const now = () => new Date().toISOString();
const remember = (id: number, status: 'queued' | 'running' = 'queued', runAt = now()) =>
  rememberJobRequest({ id, status, runAt });

Deno.test('job request ID is claimed once, for the request that queued the job', () => {
  runWithRequestId('req-1', () => remember(1));
  assertEquals(takeJobRequestId(1), 'req-1');
  assertEquals(takeJobRequestId(1), undefined);
});

Deno.test('job request ID: requeueing outside a request clears it, a running job keeps it', () => {
  runWithRequestId('req-1', () => remember(1));
  runWithRequestId('req-2', () => remember(1, 'running'));
  assertEquals(takeJobRequestId(1), 'req-1');

  runWithRequestId('req-1', () => remember(1));
  remember(1);
  assertEquals(takeJobRequestId(1), undefined);
});

Deno.test('job request ID: later scheduled runs are not tied to the request, and memory is bounded', () => {
  runWithRequestId('req-1', () => remember(1, 'queued', new Date(Date.now() + 3_600_000).toISOString()));
  assertEquals(takeJobRequestId(1), undefined);

  runWithRequestId('req-1', () => {
    for (let id = 1; id <= 1001; id++) remember(id);
  });
  assertEquals(takeJobRequestId(1), undefined);
  for (let id = 2; id <= 1001; id++) assertEquals(takeJobRequestId(id), 'req-1');
});

/** Run `fn` against a migrated temp database with a silent logger and a restorable job handler. */
function dispatcherTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const basePath = await Deno.makeTempDir({ prefix: 'praxrr-job-request-id-' });
      const originalHandler = jobQueueRegistry.get('logs.cleanup');
      const restoreLogger = withNoopLogger();
      db.close();
      config.setBasePath(basePath);
      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        jobDispatcher.stop();
        if (originalHandler) jobQueueRegistry.register('logs.cleanup', originalHandler);
        restoreLogger();
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(basePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const enqueue = () => enqueueJob({ jobType: 'logs.cleanup', runAt: now(), source: 'manual' });

dispatcherTest('dispatcher: each job runs under its own request ID even when one timer drains both', async () => {
  const seen: (string | undefined)[] = [];
  const done = Promise.withResolvers<void>();
  jobQueueRegistry.register('logs.cleanup', (async () => {
    await Promise.resolve();
    seen.push(currentRequestId());
    if (seen.length === 2) done.resolve();
    return { status: 'success', output: 'ok' };
  }) as JobHandler);

  runWithRequestId('req-1', enqueue);
  enqueue(); // queued by the system: must not inherit the request that armed the timer
  await done.promise;
  await settle();
  assertEquals(seen, ['req-1', undefined]);
});

dispatcherTest('dispatcher: a failure outside the handler is logged under the request ID', async () => {
  const logged = Promise.withResolvers<[string, string | undefined]>();
  logger.error = async (message) => logged.resolve([message, currentRequestId()]);
  const originalGet = jobQueueRegistry.get;
  jobQueueRegistry.get = () => {
    throw new Error('registry lookup failed');
  };
  try {
    const job = runWithRequestId('req-1', enqueue);
    assertEquals(await logged.promise, ['Job execution failed unexpectedly', 'req-1']);
    await settle();
    assertEquals(jobQueueQueries.getById(job.id)?.status, 'failed');
  } finally {
    jobQueueRegistry.get = originalGet;
  }
});
