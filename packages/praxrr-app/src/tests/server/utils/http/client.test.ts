import { assertEquals, assertInstanceOf, assertRejects } from '@std/assert';
import { BaseHttpClient } from '../../../../lib/server/utils/http/client.ts';
import { HttpError } from '../../../../lib/server/utils/http/types.ts';

Deno.test('BaseHttpClient keeps the network failure as the cause of a status-0 HttpError', async () => {
  const originalFetch = globalThis.fetch;
  const networkFailure = new TypeError('fetch failed', {
    cause: Object.assign(new Error('getaddrinfo EAI_AGAIN lidarr'), { code: 'EAI_AGAIN' }),
  });
  globalThis.fetch = () => Promise.reject(networkFailure);

  try {
    const client = new BaseHttpClient('http://user:secret@lidarr:8686/', { retries: 0 });
    const error = await assertRejects(() => client.get('/api/v1/qualityprofile'), HttpError, 'fetch failed');
    assertEquals(error.status, 0);
    assertInstanceOf(error.cause, TypeError);
    assertEquals(error.cause, networkFailure);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('BaseHttpClient.targetHost exposes host and port only', () => {
  assertEquals(new BaseHttpClient('http://user:secret@lidarr:8686/base/').targetHost, 'lidarr:8686');
  assertEquals(new BaseHttpClient('not a url').targetHost, '');
});
