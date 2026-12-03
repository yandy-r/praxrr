import { assertEquals, assertRejects } from '@std/assert';
import { withTimeout } from '../../lib/server/pull/startup/orchestrator.ts';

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
