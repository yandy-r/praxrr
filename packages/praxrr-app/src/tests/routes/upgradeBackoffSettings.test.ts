// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { upgradeConfigsQueries } from '#db/queries/upgradeConfigs.ts';
import { jobDispatcher } from '#jobs/dispatcher.ts';
import { backoffMatchSignature, createBackoffState, DEFAULT_BACKOFF_SETTINGS } from '#shared/upgrades/backoff.ts';
import { createEmptyFilterConfig, type FilterConfig } from '#shared/upgrades/filters.ts';
import { actions as upgradeActions } from '../../routes/arr/[id]/upgrades/+page.server.ts';

type ActionFailure = { status: number; data?: { error?: string } };

/** Real scratch SQLite DB per test with the full migration chain. */
function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/upgrade-backoff-route-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      // Stub the dispatcher wake so scheduling a job never fires a run under test.
      const originalNotify = jobDispatcher.notifyJobEnqueued;
      jobDispatcher.notifyJobEnqueued = () => {};

      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        jobDispatcher.notifyJobEnqueued = originalNotify;
        jobDispatcher.stop();
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function seedRadarr(): number {
  return arrInstancesQueries.create({
    name: `Backoff Settings ${crypto.randomUUID()}`,
    type: 'radarr',
    url: 'http://localhost:7878',
    apiKey: 'test-api-key',
  });
}

// SvelteKit action events are typed per route; tests pass a minimal { params, request } event.
type AnyAction = (event: never) => unknown;

async function save(id: number, filters: unknown[], dryRun = true): Promise<unknown> {
  const body = new FormData();
  const fields = { enabled: 'false', dryRun: String(dryRun), schedule: '60', filterMode: 'round_robin' };
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  body.set('filters', JSON.stringify(filters));
  const action = upgradeActions.save as AnyAction | undefined;
  assert(action, 'save action must exist');
  return await action({
    params: { id: String(id) },
    request: new Request(`http://localhost/arr/${id}/upgrades`, { method: 'POST', body }),
  } as never);
}

function storedFilter(id: number): FilterConfig | undefined {
  return upgradeConfigsQueries.getByArrInstanceId(id)?.filters[0];
}

migratedTest('upgrades save persists backoff settings and leaves filters without them alone', async () => {
  const id = seedRadarr();
  const filter = createEmptyFilterConfig('A');

  assertEquals(await save(id, [filter]), { success: true });
  assertEquals(storedFilter(id)?.backoffSettings, undefined);

  const backoffSettings = { enabled: true, emptyRunThreshold: 5, maxMultiplier: 128, maxDelayMinutes: 720 };
  assertEquals(await save(id, [{ ...filter, backoffSettings }]), { success: true });
  assertEquals(storedFilter(id)?.backoffSettings, backoffSettings);
});

migratedTest('upgrades save resets stored backoff only when its settings change', async () => {
  const id = seedRadarr();
  const filter = createEmptyFilterConfig('A');
  const backoff = { ...createBackoffState(4), emptyRunCount: 3, backoffMultiplier: 2, sleeping: true };
  upgradeConfigsQueries.upsert(id, { dryRun: true, filters: [{ ...filter, backoff }] });

  assertEquals(await save(id, [{ ...filter, backoffSettings: DEFAULT_BACKOFF_SETTINGS }]), { success: true });
  assertEquals(storedFilter(id)?.backoff, backoff);

  await save(id, [{ ...filter, backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, enabled: false } }]);
  assertEquals(storedFilter(id)?.backoff, undefined);
});

migratedTest('upgrades save rejects invalid backoff settings with 400 and persists nothing', async () => {
  const id = seedRadarr();
  const filter = createEmptyFilterConfig('Bad');
  for (const change of [
    { emptyRunThreshold: 0 },
    { maxMultiplier: 1.5 },
    { maxDelayMinutes: 1e9 },
    { enabled: 'on' },
  ]) {
    const result = (await save(id, [
      { ...filter, backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, ...change } },
    ])) as ActionFailure;
    assertEquals(result.status, 400, JSON.stringify(change));
    assert(result.data?.error?.startsWith('Filter "Bad": '), result.data?.error);
  }
  assertEquals(upgradeConfigsQueries.getByArrInstanceId(id), undefined);
});

migratedTest('a run that outlives a backoff reset cannot restore its old state', async () => {
  const id = seedRadarr();
  const filter = createEmptyFilterConfig('A');
  const backoff = { ...createBackoffState(4), emptyRunCount: 2 };
  const slept = { ...backoff, emptyRunCount: 3, backoffMultiplier: 2, sleeping: true };
  const signature = backoffMatchSignature(filter);
  const finishRun = () =>
    upgradeConfigsQueries.updateFilterBackoff(id, filter.id, signature, slept, { dryRun: true, backoff });
  const seed = () => upgradeConfigsQueries.upsert(id, { dryRun: true, filters: [{ ...filter, backoff }] });

  // Backoff switched off and on again while the run was in flight.
  seed();
  await save(id, [{ ...filter, backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, enabled: false } }]);
  await save(id, [{ ...filter, backoffSettings: DEFAULT_BACKOFF_SETTINGS }]);
  assertEquals(finishRun(), false);
  assertEquals(storedFilter(id)?.backoff, undefined);

  // Without a reset the same result is stored.
  seed();
  assertEquals(finishRun(), true);
  assertEquals(storedFilter(id)?.backoff, slept);
});

migratedTest('a dry run that started without backoff state cannot put a now-live filter to sleep', async () => {
  const id = seedRadarr();
  const filter = {
    ...createEmptyFilterConfig('A'),
    backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, emptyRunThreshold: 1 },
  };
  const slept = { ...createBackoffState(4), emptyRunCount: 1, backoffMultiplier: 2, sleeping: true };
  const startedFrom = { dryRun: true, backoff: undefined };
  const finishRun = () =>
    upgradeConfigsQueries.updateFilterBackoff(id, filter.id, backoffMatchSignature(filter), slept, startedFrom);

  await save(id, [filter], true);
  await save(id, [filter], false);
  assertEquals(finishRun(), false);
  assertEquals(storedFilter(id)?.backoff, undefined);

  await save(id, [filter], true);
  assertEquals(finishRun(), true);
});
