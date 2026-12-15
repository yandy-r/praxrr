/** YAN-533: every response carries `X-Request-Id`, and the logger sees the same ID. */

import { assertEquals, assertMatch, assertNotEquals, assertRejects } from '@std/assert';
import { requestIdHandle } from '#http/requestIdHandle.ts';
import { currentRequestId, runWithRequestId } from '#logger/requestContext.ts';

type HandleInput = Parameters<typeof requestIdHandle>[0];

async function run(
  headers: Record<string, string>,
  respond: () => Response | Promise<Response> = () => new Response('ok'),
  isSubRequest = false
): Promise<{ response: Response; seen: string | undefined }> {
  let seen: string | undefined;
  const response = await requestIdHandle({
    event: { request: new Request('http://localhost/', { headers }), isSubRequest },
    resolve: async () => {
      await Promise.resolve();
      seen = currentRequestId();
      return await respond();
    },
  } as unknown as HandleInput);
  return { response, seen };
}

Deno.test('requestIdHandle reuses a valid incoming ID for the response and the log context', async () => {
  const { response, seen } = await run({ 'X-Request-Id': 'edge-42' });
  assertEquals(response.headers.get('x-request-id'), 'edge-42');
  assertEquals(seen, 'edge-42');
});

Deno.test('requestIdHandle generates an ID when the header is missing or unsafe', async () => {
  for (const headers of [{}, { 'X-Request-Id': 'not a valid id' }]) {
    const { response, seen } = await run(headers as Record<string, string>);
    assertMatch(response.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
    assertEquals(response.headers.get('x-request-id'), seen);
  }
});

Deno.test('requestIdHandle handles responses with immutable headers', async () => {
  const { response } = await run({ 'X-Request-Id': 'edge-42' }, () => Response.redirect('http://localhost/next', 303));
  assertEquals(response.status, 303);
  assertEquals(response.headers.get('location'), 'http://localhost/next');
  assertEquals(response.headers.get('x-request-id'), 'edge-42');
});

Deno.test('requestIdHandle: only sub-requests inherit the surrounding ID', async () => {
  const child = await runWithRequestId('parent', () => run({}, undefined, true));
  assertEquals(child.seen, 'parent');
  const independent = await runWithRequestId('parent', () => run({}));
  assertNotEquals(independent.seen, 'parent');
});

Deno.test('requestIdHandle lets thrown redirects and errors through to SvelteKit', async () => {
  await assertRejects(() => run({}, () => Promise.reject(new Error('redirect'))), Error, 'redirect');
});
