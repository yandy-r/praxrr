import { assert, assertEquals, assertRejects } from '@std/assert';
import { ARR_MAX_RETRY_AFTER_MS, BaseArrClient } from '$arr/base.ts';
import { computeRetryDelayMs } from '$http/retry.ts';
import { HttpError } from '$http/types.ts';

/** Arr client that records retry sleeps instead of waiting them out. */
class RecordingArrClient extends BaseArrClient {
  readonly sleeps: number[] = [];

  constructor() {
    super('http://arr.invalid', 'test-key', { retries: 3 });
  }

  protected override sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }
}

async function withFetchSequence<T>(
  responses: Array<() => Response>,
  fn: (calls: () => number) => Promise<T>
): Promise<T> {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    const next = responses[Math.min(calls, responses.length - 1)];
    calls++;
    return Promise.resolve(next());
  }) as typeof fetch;
  try {
    return await fn(() => calls);
  } finally {
    globalThis.fetch = original;
  }
}

const tooMany = (retryAfter?: string) => () =>
  new Response('slow down', {
    status: 429,
    statusText: 'Too Many Requests',
    headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter },
  });
const ok = () => new Response(JSON.stringify({ version: '5.0.0' }), { status: 200 });

Deno.test('Arr client retries a 429 after its Retry-After delay', async () => {
  const client = new RecordingArrClient();
  await withFetchSequence([tooMany('2'), ok], async (calls) => {
    const status = await client.get<{ version: string }>('/api/v3/system/status');
    assertEquals(status.version, '5.0.0');
    assertEquals(calls(), 2);
  });
  assertEquals(client.sleeps.length, 1);
  // About 2 s: never earlier than requested, at most 20% jitter on top.
  assert(client.sleeps[0] >= 2000 && client.sleeps[0] <= 2400, `unexpected delay ${client.sleeps[0]}`);
});

Deno.test('Arr client gives up on 429 once the retry limit is spent', async () => {
  const client = new RecordingArrClient();
  await withFetchSequence([tooMany('1')], async (calls) => {
    const error = await assertRejects(() => client.get('/api/v3/system/status'), HttpError);
    assertEquals(error.status, 429);
    assertEquals(calls(), 4);
  });
  assertEquals(client.sleeps.length, 3);
});

Deno.test('Arr client does not retry when Retry-After exceeds the cap', async () => {
  const client = new RecordingArrClient();
  const overCapSeconds = String(ARR_MAX_RETRY_AFTER_MS / 1000 + 1);
  await withFetchSequence([tooMany(overCapSeconds), ok], async (calls) => {
    const error = await assertRejects(() => client.get('/api/v3/system/status'), HttpError);
    assertEquals(error.status, 429);
    assertEquals(calls(), 1);
  });
  assertEquals(client.sleeps, []);
});

Deno.test('Arr client backs off exponentially on a 429 without Retry-After', async () => {
  const client = new RecordingArrClient();
  await withFetchSequence([tooMany(), tooMany(), ok], async (calls) => {
    await client.get('/api/v3/system/status');
    assertEquals(calls(), 3);
  });
  assertEquals(client.sleeps.length, 2);
  assert(client.sleeps[0] >= 500 && client.sleeps[0] <= 600, `unexpected delay ${client.sleeps[0]}`);
  assert(client.sleeps[1] >= 1000 && client.sleeps[1] <= 1200, `unexpected delay ${client.sleeps[1]}`);
});

Deno.test('Arr client does not retry a non-retryable 4xx', async () => {
  const client = new RecordingArrClient();
  await withFetchSequence([() => new Response('nope', { status: 404 })], async (calls) => {
    await assertRejects(() => client.get('/api/v3/missing'), HttpError);
    assertEquals(calls(), 1);
  });
  assertEquals(client.sleeps, []);
});

Deno.test('computeRetryDelayMs takes the larger of backoff and Retry-After, plus jitter', () => {
  assertEquals(computeRetryDelayMs({ attempt: 0, baseDelayMs: 500, random: () => 0 }), 500);
  assertEquals(computeRetryDelayMs({ attempt: 2, baseDelayMs: 500, random: () => 0 }), 2000);
  assertEquals(computeRetryDelayMs({ attempt: 0, baseDelayMs: 500, retryAfterMs: 2000, random: () => 0 }), 2000);
  assertEquals(computeRetryDelayMs({ attempt: 3, baseDelayMs: 500, retryAfterMs: 1000, random: () => 0 }), 4000);
  assertEquals(computeRetryDelayMs({ attempt: 0, baseDelayMs: 500, retryAfterMs: 2000, random: () => 0.5 }), 2200);
  assertEquals(
    computeRetryDelayMs({ attempt: 0, baseDelayMs: 500, retryAfterMs: 2000, jitterRatio: 0, random: () => 0.9 }),
    2000
  );
});
