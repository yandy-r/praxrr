/**
 * YAN-533: runs `server-entry.js` against a stub of adapter-node's `index.js`, checking the parts
 * that cannot live in the app bundle: JSON startup output and `X-Request-Id` on raw responses.
 */

import { assertEquals, assertMatch } from '@std/assert';
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(new URL('../../../server-entry.js', import.meta.url));

const STUB = `
import http from 'node:http';
const server = http.createServer((req, res) => {
  res.writeHead(303, { location: '/auth/login', 'x-seen-id': req.headers['x-request-id'] });
  res.end();
});
server.listen({ host: '127.0.0.1', port: 0 }, () => {
  console.log('Listening on http://127.0.0.1:' + server.address().port);
  console.log('\\x1b[32mDownloading\\x1b[39m %s', 'lib.so');
  console.log('{"timestamp":"t","level":"INFO"}');
});
export { server };
`;

async function withEntry(
  logFormat: string,
  fn: (lines: string[], origin: string) => Promise<void> | void
): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: 'praxrr-server-entry-' });
  await Deno.copyFile(ENTRY, `${dir}/server-entry.js`);
  await Deno.writeTextFile(`${dir}/index.js`, STUB);
  const child = new Deno.Command(Deno.execPath(), {
    args: ['run', '--no-config', '-A', `${dir}/server-entry.js`],
    env: { LOG_FORMAT: logFormat },
    stdout: 'piped',
    stderr: 'null',
  }).spawn();
  const reader = child.stdout.getReader();
  try {
    const decoder = new TextDecoder();
    let output = '';
    while (output.split('\n').length < 4) {
      const { done, value } = await reader.read();
      if (done) break;
      output += decoder.decode(value, { stream: true });
    }
    const lines = output.trim().split('\n');
    await fn(lines, /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0])![0]);
  } finally {
    child.kill('SIGKILL');
    await child.status;
    await reader.cancel();
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test('server entry: json mode wraps plain dependency output and passes logger lines through', async () => {
  await withEntry('json', (lines) => {
    const { timestamp, message, ...rest } = JSON.parse(lines[0]);
    assertMatch(timestamp, /^\d{4}-.*Z$/);
    assertMatch(message, /^Listening on http/);
    assertEquals(rest, { level: 'INFO', source: 'Console', requestId: null });
    assertEquals(JSON.parse(lines[1]).message, 'Downloading lib.so');
    assertEquals(lines[2], '{"timestamp":"t","level":"INFO"}');
  });
});

Deno.test('server entry: redirects carry X-Request-Id, matching what the app sees', async () => {
  await withEntry('text', async (lines, origin) => {
    assertMatch(lines[0], /^Listening on /);
    const request = async (id?: string) => {
      const response = await fetch(origin, { redirect: 'manual', headers: id ? { 'X-Request-Id': id } : {} });
      await response.body?.cancel();
      assertEquals(response.status, 303);
      assertEquals(response.headers.get('x-request-id'), response.headers.get('x-seen-id'));
      return response.headers.get('x-request-id') ?? '';
    };
    assertEquals(await request('edge-42'), 'edge-42');
    assertMatch(await request(), /^[0-9a-f-]{36}$/);
    assertMatch(await request('not valid'), /^[0-9a-f-]{36}$/);
  });
});

Deno.test('server entry and request context accept the same request IDs', async () => {
  const pattern = async (path: string) =>
    /REQUEST_ID_PATTERN = (\/.+\/);/.exec(await Deno.readTextFile(path))?.[1] ?? `missing in ${path}`;
  const context = fileURLToPath(new URL('../../lib/server/utils/logger/requestContext.ts', import.meta.url));
  assertEquals(await pattern(ENTRY), await pattern(context));
});
