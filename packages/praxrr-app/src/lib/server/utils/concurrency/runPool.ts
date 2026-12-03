/**
 * Run `worker` over `items` with at most `concurrency` tasks in flight.
 *
 * Unlike slicing into fixed batches and awaiting each slice, the pool starts the next item as
 * soon as any worker is free, so one slow item never holds up the rest. Results keep input
 * order.
 *
 * Fail-fast like `Promise.all`: the first rejecting worker rejects the returned promise and no
 * further items are started (tasks already in flight still run to completion). Callers that
 * must not lose sibling results pass a worker that never throws.
 */
export async function runPool<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError(`runPool concurrency must be a positive integer, got ${concurrency}`);
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let failed = false;

  const drain = async (): Promise<void> => {
    while (!failed && nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, drain));
  return results;
}
