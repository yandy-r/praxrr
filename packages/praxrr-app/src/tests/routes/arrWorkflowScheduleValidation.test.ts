// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals } from '@std/assert';
import { config } from '$config';
import { db } from '$db/db.ts';
import { runMigrations } from '$db/migrations.ts';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrRenameSettingsQueries } from '$db/queries/arrRenameSettings.ts';
import { upgradeConfigsQueries } from '$db/queries/upgradeConfigs.ts';
import { jobDispatcher } from '$jobs/dispatcher.ts';
import {
  ARR_WORKFLOW_SCHEDULE_RANGE_ERROR,
  MAX_SCHEDULE_INTERVAL_MINUTES,
  parseArrWorkflowScheduleMinutes,
} from '$jobs/scheduleUtils.ts';
import { actions as renameActions } from '../../routes/arr/[id]/rename/+page.server.ts';
import { actions as upgradeActions } from '../../routes/arr/[id]/upgrades/+page.server.ts';

type ActionFailure = { status: number; data?: { error?: string } };

const OUT_OF_RANGE = ['525601', '99999999999', '0', '-5', '1.5', '1e3', 'abc'];

/** Real scratch SQLite DB per test with the full migration chain. */
function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/arr-schedule-route-${crypto.randomUUID()}`;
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
    name: `Schedule Bounds ${crypto.randomUUID()}`,
    type: 'radarr',
    url: 'http://localhost:7878',
    apiKey: 'test-api-key',
  });
}

function formEvent(id: number, path: string, fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return {
    params: { id: String(id) },
    request: new Request(`http://localhost/arr/${id}/${path}`, { method: 'POST', body: fd }),
  };
}

// SvelteKit action events are typed per route; tests pass a minimal { params, request } event.
type AnyAction = (event: never) => unknown;

async function runAction(action: AnyAction | undefined, event: unknown): Promise<unknown> {
  assert(action, 'action must exist');
  return await action(event as never);
}

Deno.test('parseArrWorkflowScheduleMinutes accepts in-range integers and falls back on blank', () => {
  assertEquals(parseArrWorkflowScheduleMinutes(null, 360), 360);
  assertEquals(parseArrWorkflowScheduleMinutes('  ', 360), 360);
  assertEquals(parseArrWorkflowScheduleMinutes('1', 360), 1);
  assertEquals(parseArrWorkflowScheduleMinutes(' 60 ', 360), 60);
  assertEquals(
    parseArrWorkflowScheduleMinutes(String(MAX_SCHEDULE_INTERVAL_MINUTES), 360),
    MAX_SCHEDULE_INTERVAL_MINUTES
  );
  for (const raw of OUT_OF_RANGE) {
    assertEquals(parseArrWorkflowScheduleMinutes(raw, 360), null, `"${raw}" must be rejected`);
  }
});

migratedTest('upgrades save rejects out-of-range schedule with 400 and persists nothing', async () => {
  const id = seedRadarr();
  for (const schedule of OUT_OF_RANGE) {
    const result = (await runAction(
      upgradeActions.save as AnyAction,
      formEvent(id, 'upgrades', { enabled: 'true', dryRun: 'true', schedule, filterMode: 'round_robin', filters: '[]' })
    )) as ActionFailure;
    assertEquals(result.status, 400, `schedule "${schedule}"`);
    assertEquals(result.data?.error, ARR_WORKFLOW_SCHEDULE_RANGE_ERROR);
  }
  assertEquals(upgradeConfigsQueries.getByArrInstanceId(id), undefined);

  const ok = await runAction(
    upgradeActions.save as AnyAction,
    formEvent(id, 'upgrades', {
      enabled: 'false',
      dryRun: 'true',
      schedule: String(MAX_SCHEDULE_INTERVAL_MINUTES),
      filterMode: 'round_robin',
      filters: '[]',
    })
  );
  assertEquals(ok, { success: true });
  assertEquals(upgradeConfigsQueries.getByArrInstanceId(id)?.schedule, MAX_SCHEDULE_INTERVAL_MINUTES);
});

migratedTest('rename save/update reject out-of-range schedule with 400 and persist nothing', async () => {
  const id = seedRadarr();
  for (const schedule of OUT_OF_RANGE) {
    const result = (await runAction(
      renameActions.save as AnyAction,
      formEvent(id, 'rename', { enabled: 'true', dryRun: 'true', schedule })
    )) as ActionFailure;
    assertEquals(result.status, 400, `save schedule "${schedule}"`);
    assertEquals(result.data?.error, ARR_WORKFLOW_SCHEDULE_RANGE_ERROR);
  }
  assertEquals(arrRenameSettingsQueries.getByInstanceId(id), undefined);

  const saved = await runAction(
    renameActions.save as AnyAction,
    formEvent(id, 'rename', { enabled: 'false', dryRun: 'true', schedule: '1440' })
  );
  assertEquals(saved, { success: true });

  for (const schedule of OUT_OF_RANGE) {
    const result = (await runAction(
      renameActions.update as AnyAction,
      formEvent(id, 'rename', { enabled: 'false', dryRun: 'true', schedule })
    )) as ActionFailure;
    assertEquals(result.status, 400, `update schedule "${schedule}"`);
  }
  assertEquals(arrRenameSettingsQueries.getByInstanceId(id)?.schedule, 1440);
});
