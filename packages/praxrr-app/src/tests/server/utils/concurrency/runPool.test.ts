import { assertEquals, assertRejects } from '@std/assert';
import { runPool } from '$utils/concurrency/runPool.ts';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let pending promise continuations run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

Deno.test('runPool preserves input order and never exceeds the concurrency limit', async () => {
  let active = 0;
  let maxActive = 0;
  const results = await runPool(
    [5, 1, 4, 2, 3],
    async (value) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, value));
      active--;
      return value * 10;
    },
    2
  );
  assertEquals(results, [50, 10, 40, 20, 30]);
  assertEquals(maxActive, 2);
});

Deno.test('runPool starts task N+1 as soon as any worker is free, without waiting on a slow one', async () => {
  const gates = [0, 1, 2, 3].map(() => deferred<number>());
  const started: number[] = [];
  const run = runPool(
    [0, 1, 2, 3],
    (item) => {
      started.push(item);
      return gates[item].promise;
    },
    2
  );

  await flush();
  assertEquals(started, [0, 1]);

  // Item 0 is the slow instance and stays pending. Freeing item 1 must start item 2 now.
  gates[1].resolve(1);
  await flush();
  assertEquals(started, [0, 1, 2]);

  gates[2].resolve(2);
  await flush();
  assertEquals(started, [0, 1, 2, 3]);

  gates[3].resolve(3);
  gates[0].resolve(0);
  assertEquals(await run, [0, 1, 2, 3]);
});

Deno.test('runPool rejects on the first failure and starts no further items', async () => {
  const started: number[] = [];
  await assertRejects(
    () =>
      runPool(
        [0, 1, 2, 3, 4],
        async (item) => {
          started.push(item);
          await Promise.resolve();
          if (item === 0) throw new Error('boom');
          return item;
        },
        1
      ),
    Error,
    'boom'
  );
  assertEquals(started, [0]);
});

Deno.test('runPool returns an empty array for no items', async () => {
  assertEquals(await runPool([], () => Promise.resolve(1), 3), []);
});

Deno.test('runPool rejects a non-positive or fractional concurrency', async () => {
  for (const concurrency of [0, -1, 1.5, Number.NaN]) {
    await assertRejects(() => runPool([1], () => Promise.resolve(1), concurrency), RangeError);
  }
});
