/**
 * YAN-612: startup recovery (running jobs, in_progress Arr sync claims) must run only in the
 * process holding the job system lease, and initializeJobs must start the job system once.
 */
import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { jobSystemLeaseQueries } from '#db/queries/jobSystemLease.ts';
import { createJobSystemRunner, type JobSystemLeaseStore } from '#jobs/systemLease.ts';

const TTL = 60_000;

function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/job-system-lease-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });
      db.close();
      config.setBasePath(tempBasePath);
      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

migratedTest('job system lease: a live holder blocks other processes until its heartbeat goes stale', () => {
  assertEquals(jobSystemLeaseQueries.tryAcquire('A', 1_000, TTL), true);
  assertEquals(jobSystemLeaseQueries.tryAcquire('B', 1_000 + TTL - 1, TTL), false);
  // The holder renews; B is still locked out relative to the new heartbeat.
  assertEquals(jobSystemLeaseQueries.renew('A', 50_000), true);
  assertEquals(jobSystemLeaseQueries.tryAcquire('B', 50_000 + TTL - 1, TTL), false);
  // A dies: once its heartbeat is a full TTL old, B takes over and A can no longer renew.
  assertEquals(jobSystemLeaseQueries.tryAcquire('B', 50_000 + TTL, TTL), true);
  assertEquals(jobSystemLeaseQueries.renew('A', 200_000), false);
  assertEquals(jobSystemLeaseQueries.renew('B', 200_000), true);
});

migratedTest('job system lease: reacquiring keeps ownership; release frees it immediately', () => {
  assertEquals(jobSystemLeaseQueries.tryAcquire('A', 1_000, TTL), true);
  assertEquals(jobSystemLeaseQueries.tryAcquire('A', 2_000, TTL), true);
  jobSystemLeaseQueries.release('B'); // not the holder: no effect
  assertEquals(jobSystemLeaseQueries.tryAcquire('B', 3_000, TTL), false);
  jobSystemLeaseQueries.release('A');
  assertEquals(jobSystemLeaseQueries.tryAcquire('B', 3_000, TTL), true);
});

/** In-memory lease store mirroring the SQL semantics, with a controllable clock and timer. */
function harness(
  ownerId: string,
  store: { owner: string | null; heartbeat: number },
  faults: { renewThrows?: boolean; startFailures?: number } = {}
) {
  let clock = 0;
  let tickFn: (() => void) | null = null;
  const events: string[] = [];
  const lease: JobSystemLeaseStore = {
    tryAcquire(owner, nowMs, ttlMs) {
      if (store.owner === null || store.owner === owner || store.heartbeat <= nowMs - ttlMs) {
        store.owner = owner;
        store.heartbeat = nowMs;
        return true;
      }
      return false;
    },
    renew(owner, nowMs) {
      if (faults.renewThrows) throw new Error('database is locked');
      if (store.owner !== owner) return false;
      store.heartbeat = nowMs;
      return true;
    },
    release(owner) {
      if (store.owner === owner) store.owner = null;
    },
  };
  const runner = createJobSystemRunner({
    lease,
    ownerId,
    now: () => clock,
    ttlMs: TTL,
    intervalMs: 15_000,
    setInterval: (fn) => {
      tickFn = fn;
      return 1;
    },
    clearInterval: () => {
      tickFn = null;
    },
    start: () => {
      events.push('start');
      if ((faults.startFailures ?? 0) > 0) {
        faults.startFailures!--;
        return Promise.reject(new Error('recovery failed'));
      }
      return Promise.resolve();
    },
    stop: () => {
      events.push('stop');
    },
    onHeartbeat: () => {
      events.push('heartbeat');
    },
    log: { info: () => Promise.resolve(), warn: () => Promise.resolve(), error: () => Promise.resolve() },
  });
  return {
    runner,
    events,
    faults,
    advance: async (ms: number) => {
      clock += ms;
      tickFn?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    setClock: (ms: number) => {
      clock = ms;
    },
  };
}

Deno.test('job system runner: a second initialize call does nothing', async () => {
  const h = harness('A', { owner: null, heartbeat: 0 });
  await Promise.all([h.runner.initialize(), h.runner.initialize()]);
  await h.runner.initialize();
  assertEquals(h.events, ['start']);
  h.runner.shutdown();
});

Deno.test('job system runner: a second process does not recover while the first is alive', async () => {
  const store = { owner: null as string | null, heartbeat: 0 };
  const a = harness('A', store);
  const b = harness('B', store);

  await a.runner.initialize();
  await b.runner.initialize();
  assertEquals(a.events, ['start']);
  assertEquals(b.events, []); // B never runs startup recovery against A's live claims
  a.events.length = 0;

  // A keeps heartbeating, so B keeps waiting.
  for (let i = 0; i < 8; i++) {
    await a.advance(15_000);
    b.setClock((i + 1) * 15_000);
    await b.advance(0);
  }
  assertEquals(b.events, []);
  // Each successful heartbeat lets A poll for work B queued.
  assertEquals(a.events, Array(8).fill('heartbeat'));

  // A shuts down cleanly: B takes over on its next tick and only then recovers and starts.
  a.runner.shutdown();
  await b.advance(15_000);
  assertEquals(b.events, ['start']);
  assertEquals(b.runner.isLeader(), true);
  b.runner.shutdown();
});

Deno.test('job system runner: a crashed holder is replaced after the TTL; the old one stops', async () => {
  const store = { owner: null as string | null, heartbeat: 0 };
  const a = harness('A', store);
  const b = harness('B', store);
  await a.runner.initialize(); // heartbeat at t=0, then A "crashes" (no more ticks)
  await b.runner.initialize();

  b.setClock(TTL - 1);
  await b.advance(0);
  assertEquals(b.events, []);
  await b.advance(1);
  assertEquals(b.events, ['start']);

  // If A was only paused, its next heartbeat finds the lease gone and it stops dispatching.
  a.setClock(TTL + 1);
  await a.advance(0);
  assertEquals(a.events, ['start', 'stop']);
  assertEquals(a.runner.isLeader(), false);
  a.runner.shutdown();
  b.runner.shutdown();
});

Deno.test('job system runner: a holder that cannot renew stops dispatching before takeover is possible', async () => {
  const store = { owner: null as string | null, heartbeat: 0 };
  const a = harness('A', store);
  const b = harness('B', store);
  await a.runner.initialize();
  await b.runner.initialize();

  a.faults.renewThrows = true; // e.g. SQLite write contention on every heartbeat
  await a.advance(15_000);
  await a.advance(15_000);
  assertEquals(a.runner.isLeader(), true); // 30s since the last renewal: still inside TTL - interval
  await a.advance(15_000);
  assertEquals(a.runner.isLeader(), false); // 45s: closed one interval before a takeover could happen
  assertEquals(a.events, ['start', 'stop']);

  // Only after that can B take over; A's gate was already closed.
  b.setClock(TTL);
  await b.advance(0);
  assertEquals(b.events, ['start']);
  a.runner.shutdown();
  b.runner.shutdown();
});

Deno.test('job system runner: a failed start releases the lease and the full start is retried', async () => {
  const store = { owner: null as string | null, heartbeat: 0 };
  const a = harness('A', store, { startFailures: 1 });
  await a.runner.initialize();
  assertEquals(a.events, ['start', 'stop']); // failed start: dispatcher stopped, leadership dropped
  assertEquals(a.runner.isLeader(), false);
  assertEquals(store.owner, null); // released, so any process can retry recovery

  await a.advance(15_000);
  assertEquals(a.events, ['start', 'stop', 'start']);
  assertEquals(a.runner.isLeader(), true);
  a.runner.shutdown();
});
