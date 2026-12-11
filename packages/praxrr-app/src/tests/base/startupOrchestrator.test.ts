import { assertEquals, assertRejects } from '@std/assert';
import type { ArrInstance } from '#db/queries/arrInstances.ts';
import { processInstance, withTimeout } from '../../lib/server/pull/startup/orchestrator.ts';

Deno.test('withTimeout resolves when wrapped promise finishes in time', async () => {
  const result = await withTimeout(Promise.resolve('completed'), 25);
  assertEquals(result, 'completed');
});

Deno.test('withTimeout rejects with timeout error after elapsed ms', async () => {
  await assertRejects(
    () =>
      withTimeout(
        new Promise<never>(() => {
          // never resolves
        }),
        20
      ),
    Error,
    'Startup pull timed out after 20ms'
  );
});

Deno.test('withTimeout runs onTimeout only when the deadline elapses', async () => {
  let timedOut = 0;
  await withTimeout(Promise.resolve('done'), 25, () => timedOut++);
  assertEquals(timedOut, 0);

  await assertRejects(
    () => withTimeout(new Promise<never>(() => {}), 10, () => timedOut++),
    Error,
    'Startup pull timed out after 10ms'
  );
  assertEquals(timedOut, 1);
});

Deno.test('processInstance aborts the pipeline signal when the startup deadline passes', async () => {
  let pipelineSignal: AbortSignal | undefined;
  let release: () => void = () => {};
  const pipelineDone = new Promise<void>((resolve) => (release = resolve));

  const result = await processInstance(
    { id: 9_001 } as ArrInstance,
    { instanceId: 9_001, instanceName: 'lidarr-slow', arrType: 'lidarr', url: 'http://lidarr:8686', databaseIds: [1] },
    10,
    async (_instance, input, _timeoutMs, signal) => {
      pipelineSignal = signal;
      await pipelineDone;
      return {
        instanceId: input.instanceId,
        instanceName: input.instanceName,
        arrType: input.arrType,
        status: 'success',
        imported: 1,
        skippedDefault: 0,
        skippedNoMatch: 0,
        conflicted: 0,
        failed: 0,
      };
    }
  );

  assertEquals(result.status, 'failure');
  assertEquals(pipelineSignal?.aborted, true);
  release();
});
