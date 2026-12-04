/**
 * YAN-1284: the rename and upgrades pages refresh `lastRunAt` from the live events stream, and the
 * relative-time components share one clock instead of running their own `setInterval`.
 */
import { assert, assertEquals, assertMatch, assertNotMatch } from '@std/assert';
import { isInstanceRunFinished } from '$lib/client/events/instanceRunFilter.ts';
import { LIVE_DEPENDENCY_KEYS, type LiveEvent, type LiveJobFinishedEvent } from '$shared/events/types.ts';

const ROUTES = new URL('../../routes/arr/[id]/', import.meta.url);

function finished(overrides: Partial<LiveJobFinishedEvent> = {}): LiveJobFinishedEvent {
  return {
    type: 'job.finished',
    jobId: 7,
    jobType: 'arr.rename',
    source: 'schedule',
    displayName: 'Rename Synthetic Instance',
    instanceId: 3,
    arrType: 'radarr',
    databaseId: null,
    status: 'success',
    runStatus: 'success',
    rescheduled: true,
    handedBack: false,
    nextRunAt: '2026-12-02T00:00:00.000Z',
    runId: 9,
    failureCode: null,
    durationMs: 120,
    finishedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

async function source(path: string): Promise<string> {
  return await Deno.readTextFile(new URL(path, ROUTES));
}

Deno.test('isInstanceRunFinished matches only finished runs of the job type for the exact instance', () => {
  assert(isInstanceRunFinished(finished(), 'arr.rename', 3));
  assert(isInstanceRunFinished(finished({ status: 'failed', runStatus: 'failure' }), 'arr.rename', 3));
  assert(isInstanceRunFinished(finished({ jobType: 'arr.upgrade' }), 'arr.upgrade', 3));

  assertEquals(isInstanceRunFinished(finished({ instanceId: 4 }), 'arr.rename', 3), false);
  assertEquals(isInstanceRunFinished(finished({ instanceId: null }), 'arr.rename', 3), false);
  assertEquals(isInstanceRunFinished(finished({ jobType: 'arr.upgrade' }), 'arr.rename', 3), false);
  assertEquals(isInstanceRunFinished(finished({ jobType: 'arr.sync' }), 'arr.upgrade', 3), false);

  const running: LiveEvent = {
    type: 'job.running',
    jobId: 7,
    jobType: 'arr.rename',
    source: 'schedule',
    displayName: 'Rename Synthetic Instance',
    instanceId: 3,
    arrType: 'radarr',
    databaseId: null,
    startedAt: '2026-12-01T00:00:00.000Z',
  };
  assertEquals(isInstanceRunFinished(running, 'arr.rename', 3), false);
});

Deno.test('rename and upgrades loads depend on their live keys and pages subscribe to finished runs', async () => {
  const cases = [
    { dir: 'rename', key: 'rename', jobType: 'arr.rename' },
    { dir: 'upgrades', key: 'upgrades', jobType: 'arr.upgrade' },
  ] as const;
  for (const { dir, key, jobType } of cases) {
    assertEquals(LIVE_DEPENDENCY_KEYS[key], `praxrr:${key}`);
    assertMatch(await source(`${dir}/+page.server.ts`), new RegExp(`depends\\(LIVE_DEPENDENCY_KEYS\\.${key}\\)`));
    const page = await source(`${dir}/+page.svelte`);
    assertMatch(
      page,
      new RegExp(`createInstanceRunsSubscription\\(LIVE_DEPENDENCY_KEYS\\.${key}, '${jobType.replace('.', '\\.')}'\\)`)
    );
    // Reactive, so navigating between instances (same component, new `[id]`) re-subscribes.
    assertMatch(page, /\$: liveRuns\.follow\(data\.instance\.id\);/);
    assertMatch(page, /onDestroy\(liveRuns\.stop\)/);
  }
});

Deno.test('relative-time components use the shared clock instead of their own setInterval', async () => {
  for (const path of [
    'rename/components/RenameSettings.svelte',
    'upgrades/components/CoreSettings.svelte',
    'sync/components/SyncPreviewPanel.svelte',
  ]) {
    const text = await source(path);
    assertNotMatch(text, /setInterval/, `${path} should not run its own interval`);
    assertMatch(text, /import \{ clock \} from '\$stores\/clock(\.ts)?';/, `${path} should import the shared clock`);
    assertMatch(text, /\$clock\b/, `${path} should read the shared clock`);
  }
});
