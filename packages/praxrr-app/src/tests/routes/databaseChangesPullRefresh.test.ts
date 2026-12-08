/**
 * YAN-1688: the Changes page refreshes its Incoming list when the queued `pcd.sync` pull job
 * finishes, and surfaces the run's safe error (leaving the list unchanged) when it fails.
 */
import { assert, assertEquals, assertMatch, assertNotMatch } from '@std/assert';
import {
  classifyPullJobOutcome,
  PullJobWatcher,
  type PullJobEventSource,
} from '../../routes/databases/[id]/changes/components/pullJobWatcher.ts';
import { getPcdSyncRunResult } from '#jobs/helpers/pcdSyncRunResult.ts';
import type { JobRunHistoryRecord } from '#jobs/queueTypes.ts';
import type { LiveJobFinishedEvent } from '#shared/events/types.ts';

const PAGE_PATH = new URL('../../routes/databases/[id]/changes/+page.svelte', import.meta.url);

function finished(overrides: Partial<LiveJobFinishedEvent> = {}): LiveJobFinishedEvent {
  return {
    type: 'job.finished',
    jobId: 11,
    jobType: 'pcd.sync',
    source: 'manual',
    displayName: 'Sync Synthetic DB',
    instanceId: null,
    arrType: null,
    databaseId: 4,
    status: 'success',
    runStatus: 'success',
    rescheduled: false,
    handedBack: false,
    nextRunAt: null,
    runId: 21,
    failureCode: null,
    durationMs: 50,
    finishedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

class FakeSource {
  handlers = new Set<(e: LiveJobFinishedEvent) => void>();
  readonly subscribe: PullJobEventSource = (fn) => {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  };
  emit(e: LiveJobFinishedEvent): void {
    for (const fn of [...this.handlers]) fn(e);
  }
}

Deno.test('PullJobWatcher delivers the tracked job run once and stops listening', () => {
  const source = new FakeSource();
  const watcher = new PullJobWatcher(source.subscribe, 4);
  const seen: LiveJobFinishedEvent[] = [];
  watcher.track(11, (e) => seen.push(e));

  source.emit(finished({ jobId: 99 }));
  source.emit(finished({ databaseId: 5 }));
  source.emit(finished({ jobType: 'arr.sync' }));
  assertEquals(seen.length, 0);

  source.emit(finished());
  source.emit(finished({ runId: 22 }));
  assertEquals(
    seen.map((e) => e.runId),
    [21]
  );
  assertEquals(source.handlers.size, 0);
  assert(!watcher.active);
});

Deno.test('PullJobWatcher replays a run that finished before the job ID was known', () => {
  const source = new FakeSource();
  const watcher = new PullJobWatcher(source.subscribe, 4);
  source.emit(finished({ runStatus: 'failure', status: 'failed', runId: 30 }));
  source.emit(finished({ runId: 31 }));

  const seen: LiveJobFinishedEvent[] = [];
  watcher.track(11, (e) => seen.push(e));
  assertEquals(
    seen.map((e) => e.runId),
    [30]
  );
  assertEquals(source.handlers.size, 0);
});

Deno.test('PullJobWatcher runs onResync while waiting and unsubscribes when the run arrives', () => {
  const source = new FakeSource();
  const resyncHandlers = new Set<() => void>();
  const resync = (fn: () => void) => {
    resyncHandlers.add(fn);
    return () => resyncHandlers.delete(fn);
  };
  const watcher = new PullJobWatcher(source.subscribe, 4, resync);
  assertEquals(resyncHandlers.size, 0);

  let resyncs = 0;
  const seen: LiveJobFinishedEvent[] = [];
  watcher.track(11, (e) => seen.push(e), { onResync: () => resyncs++ });
  for (const fn of [...resyncHandlers]) fn();
  assertEquals(resyncs, 1);
  assert(watcher.active);

  source.emit(finished());
  assertEquals(seen.length, 1);
  assertEquals(resyncHandlers.size, 0);
});

Deno.test('PullJobWatcher ignores replayed runs that finished before the pull was requested', () => {
  const source = new FakeSource();
  const watcher = new PullJobWatcher(source.subscribe, 4);
  // A replayed finish of an earlier run of the reused queue ID arrives before the action responds.
  source.emit(finished({ runId: 40, runStatus: 'failure', finishedAt: '2026-12-01T00:00:00.000Z' }));

  const seen: LiveJobFinishedEvent[] = [];
  watcher.track(11, (e) => seen.push(e), { requestedAt: '2026-12-01T00:05:00.000Z' });
  assertEquals(seen.length, 0);
  assert(watcher.active);

  source.emit(finished({ runId: 41, finishedAt: '2026-12-01T00:04:59.999Z' }));
  assertEquals(seen.length, 0);

  // An already-running run that finishes after the request still counts.
  source.emit(finished({ runId: 42, finishedAt: '2026-12-01T00:05:03.000Z' }));
  assertEquals(
    seen.map((e) => e.runId),
    [42]
  );
  assertEquals(source.handlers.size, 0);
});

Deno.test('PullJobWatcher ignores events after dispose and track after dispose', () => {
  const source = new FakeSource();
  const watcher = new PullJobWatcher(source.subscribe, 4);
  const seen: LiveJobFinishedEvent[] = [];
  watcher.dispose();
  watcher.track(11, (e) => seen.push(e));
  source.emit(finished());
  assertEquals(seen.length, 0);
  assertEquals(source.handlers.size, 0);
});

Deno.test('classifyPullJobOutcome refreshes only on success', () => {
  assertEquals(classifyPullJobOutcome(finished()), 'success');
  assertEquals(classifyPullJobOutcome(finished({ runStatus: 'failure' })), 'failure');
  assertEquals(classifyPullJobOutcome(finished({ runStatus: 'skipped' })), 'ended');
  assertEquals(classifyPullJobOutcome(finished({ runStatus: 'cancelled' })), 'ended');
});

function run(overrides: Partial<JobRunHistoryRecord> = {}): JobRunHistoryRecord {
  return {
    id: 21,
    queueId: 11,
    jobType: 'pcd.sync',
    status: 'failure',
    startedAt: '2026-12-01T00:00:00.000Z',
    finishedAt: '2026-12-01T00:00:01.000Z',
    durationMs: 1000,
    error: 'raw legacy text',
    output: null,
    evidence: {
      schemaVersion: 1,
      target: 'Synthetic DB',
      decision: null,
      output: null,
      failure: { code: 'gitNetwork', message: 'Could not reach the Git remote.' },
      recovery: 'Check the repository URL and network.',
    },
    createdAt: '2026-12-01T00:00:01.000Z',
    ...overrides,
  };
}

Deno.test('getPcdSyncRunResult returns safe failure copy for the matching pcd.sync run', () => {
  const result = getPcdSyncRunResult('11', '21', (id) => (id === 21 ? run() : undefined));
  assertEquals(result, {
    status: 'failure',
    error: 'Could not reach the Git remote.',
    recovery: 'Check the repository URL and network.',
  });
});

Deno.test('getPcdSyncRunResult never returns raw error text', () => {
  const result = getPcdSyncRunResult('11', '21', () => run({ evidence: null }));
  assertEquals(result, { status: 'failure', error: null, recovery: null });
  assertEquals(getPcdSyncRunResult('11', '21', () => run({ status: 'success' }))?.error, null);
});

Deno.test('getPcdSyncRunResult rejects invalid ids and runs of other jobs', () => {
  const lookup = () => run();
  assertEquals(getPcdSyncRunResult(null, '21', lookup), null);
  assertEquals(getPcdSyncRunResult('11', '-1', lookup), null);
  assertEquals(getPcdSyncRunResult('11', '2.5', lookup), null);
  assertEquals(getPcdSyncRunResult('12', '21', lookup), null);
  assertEquals(
    getPcdSyncRunResult('11', '21', () => run({ jobType: 'arr.sync' })),
    null
  );
  assertEquals(
    getPcdSyncRunResult('11', '21', () => undefined),
    null
  );
});

Deno.test('Changes page waits for the pull job instead of refetching right after queueing', async () => {
  const source = await Deno.readTextFile(PAGE_PATH);
  const pull = source.slice(
    source.indexOf('async function handlePull()'),
    source.indexOf('function resetIncomingPreview')
  );
  assertMatch(
    pull,
    /new PullJobWatcher\(\s*\(fn\) => eventsStore\.on\('job\.finished', fn\),\s*databaseId,\s*\(fn\) => eventsStore\.onResync\(fn\)/
  );
  assertMatch(pull, /requestedAt,\s*onResync: \(\) => void handlePullResync\(databaseId\)/);
  assertMatch(pull, /get\(eventsStore\.status\) !== 'stopped'/);
  assertMatch(pull, /watcher\.track\(\s*jobId/);
  assertMatch(pull, /if \(!tracking\) await fetchChanges\(\)/);
  // On failure the list is left unchanged: the failure branch shows the error and never refetches.
  const failure = pull.slice(pull.indexOf("outcome === 'failure'"));
  assertMatch(failure, /requestPullResult\(e\.jobId, e\.runId\)/);
  assertNotMatch(failure, /fetchChanges/);
  assertMatch(source, /onDestroy\(stopPullWatch\)/);
});
