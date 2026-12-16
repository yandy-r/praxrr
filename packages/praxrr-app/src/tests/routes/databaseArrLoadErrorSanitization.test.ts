// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

/**
 * Arr logs and database snapshots page loads must not expose raw exception text to the page:
 * unexpected or upstream errors are logged server-side and mapped to fixed user-facing messages
 * (and appropriate gateway/internal HTTP status codes for the Arr logs page).
 */

import { assert, assertEquals } from '@std/assert';
import { isHttpError, type ServerLoad } from '@sveltejs/kit';
import { arrInstanceCredentialsQueries } from '#db/queries/arrInstanceCredentials.ts';
import { arrInstancesQueries, type ArrInstance } from '#db/queries/arrInstances.ts';
import { HttpError } from '#http/types.ts';
import { logger } from '#logger/logger.ts';
import type { LogOptions } from '#logger/types.ts';
import { BaseArrClient } from '#utils/arr/base.ts';
import type { ArrType } from '#utils/arr/types.ts';
import { load as arrLogsLoad } from '../../routes/arr/[id]/logs/+page.server.ts';

/** Pages typed through SvelteKit's generated `./$types` cannot be statically type-checked by `deno test`. */
async function loadPageServer(route: string): Promise<ServerLoad> {
  const specifier = new URL(`../../routes/${route}/+page.server.ts`, import.meta.url).href;
  return ((await import(specifier)) as { load: ServerLoad }).load;
}

const snapshotsLoad = await loadPageServer('databases/[id]/snapshots');

const SECRET = 'SQLITE_ERROR /var/lib/praxrr/secret.db apikey=sk_live_SECRET123';

type Logged = { message: string; options?: LogOptions }[];

/** Replace methods for one test and restore them (own property or prototype) afterwards. */
async function withStubs(stubs: [target: object, key: string, value: unknown][], run: () => Promise<void>) {
  const saved = stubs.map(([target, key]) => [target, key, Object.getOwnPropertyDescriptor(target, key)] as const);
  for (const [target, key, value] of stubs) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  try {
    await run();
  } finally {
    for (const [target, key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else delete (target as Record<string, unknown>)[key];
    }
  }
}

function loadTest(
  name: string,
  stubs: [target: object, key: string, value: unknown][],
  run: (logged: Logged) => Promise<void>
): void {
  Deno.test(name, async () => {
    const logged: Logged = [];
    const noop = async () => {};
    await withStubs(
      [
        [logger, 'debug', noop],
        [logger, 'info', noop],
        [logger, 'warn', noop],
        [logger, 'error', async (message: string, options?: LogOptions) => void logged.push({ message, options })],
        ...stubs,
      ],
      () => run(logged)
    );
  });
}

function makeInstance(id: number, type: ArrType = 'radarr'): ArrInstance {
  return {
    id,
    name: `Test ${type}`,
    type,
    url: 'http://127.0.0.1:7878',
    api_key: 'test-key',
  } as unknown as ArrInstance;
}

async function runArrLogsLoadExpectError(
  params: { id?: string } = { id: '42' },
  query = ''
): Promise<{ status: number; message: string }> {
  const url = new URL(`http://localhost/arr/${params.id ?? ''}/logs${query}`);
  try {
    await arrLogsLoad({ params, url } as never);
    throw new Error('Expected arr logs load to throw a SvelteKit HttpError');
  } catch (err) {
    if (!isHttpError(err)) {
      throw err;
    }
    return { status: err.status, message: err.body.message };
  }
}

function assertLoggedSecret(logged: Logged, expectedSource: string): void {
  assertEquals(logged.length, 1);
  assertEquals(logged[0].options?.source, expectedSource);
  const serialized = JSON.stringify(logged[0].options?.meta, (_key, value) =>
    value instanceof Error ? { name: value.name, message: value.message } : value
  );
  assert(serialized.includes('SECRET123'), 'raw error details must be logged server-side');
}

const arrLogErrorCases: {
  name: string;
  arrType: ArrType;
  thrown: unknown;
  expectedStatus: number;
  expectedMessage: string;
}[] = [
  {
    name: 'unreachable Arr instance returns 502 with fixed message',
    arrType: 'radarr',
    thrown: new HttpError(`connect ECONNREFUSED 10.0.0.5:7878 ${SECRET}`, 0),
    expectedStatus: 502,
    expectedMessage: 'Could not reach the Arr instance. Check that it is running and reachable from Praxrr.',
  },
  {
    name: 'rejected API key (401) returns 502 with fixed message',
    arrType: 'sonarr',
    thrown: new HttpError(`HTTP 401: Unauthorized | ${SECRET}`, 401, { message: SECRET }),
    expectedStatus: 502,
    expectedMessage: 'The Arr instance rejected the API key. Check the instance credentials in settings.',
  },
  {
    name: 'rejected API key (403) returns 502 with fixed message',
    arrType: 'lidarr',
    thrown: new HttpError(`HTTP 403: Forbidden | ${SECRET}`, 403, { message: SECRET }),
    expectedStatus: 502,
    expectedMessage: 'The Arr instance rejected the API key. Check the instance credentials in settings.',
  },
  {
    name: 'upstream timeout (408) returns 504 with fixed message',
    arrType: 'radarr',
    thrown: new HttpError(`Request timeout ${SECRET}`, 408),
    expectedStatus: 504,
    expectedMessage: 'The Arr instance did not respond in time. Try again later.',
  },
  {
    name: 'upstream gateway timeout (504) returns 504 with fixed message',
    arrType: 'sonarr',
    thrown: new HttpError(`HTTP 504: Gateway Timeout | ${SECRET}`, 504),
    expectedStatus: 504,
    expectedMessage: 'The Arr instance did not respond in time. Try again later.',
  },
  {
    name: 'AbortError returns 504 with fixed message',
    arrType: 'lidarr',
    thrown: Object.assign(new Error(`aborted ${SECRET}`), { name: 'AbortError' }),
    expectedStatus: 504,
    expectedMessage: 'The Arr instance did not respond in time. Try again later.',
  },
  {
    name: 'missing log endpoint (404) returns 502 with fixed message',
    arrType: 'radarr',
    thrown: new HttpError(`HTTP 404: Not Found | ${SECRET}`, 404),
    expectedStatus: 502,
    expectedMessage: 'The Arr instance log endpoint was not found. Verify the instance URL and API version.',
  },
  {
    name: 'upstream server error (500) returns 502 with fixed message',
    arrType: 'sonarr',
    thrown: new HttpError(`HTTP 500: Internal Server Error | ${SECRET}`, 500),
    expectedStatus: 502,
    expectedMessage: 'The Arr instance returned an error while fetching logs. Check the instance status and try again.',
  },
  {
    name: 'upstream 4xx rejection (429) returns 502 with fixed message',
    arrType: 'lidarr',
    thrown: new HttpError(`HTTP 429: Too Many Requests | ${SECRET}`, 429),
    expectedStatus: 502,
    expectedMessage: 'The Arr instance rejected the log request.',
  },
  {
    name: 'unexpected upstream redirect (302) returns 502 with fixed message',
    arrType: 'radarr',
    thrown: new HttpError(`HTTP 302: Found | ${SECRET}`, 302),
    expectedStatus: 502,
    expectedMessage: 'Failed to fetch logs from the Arr instance. Check the server logs for details.',
  },
  {
    name: 'unexpected internal error returns 500 with fixed message',
    arrType: 'radarr',
    thrown: new Error(SECRET),
    expectedStatus: 500,
    expectedMessage: 'Failed to fetch logs. Check the server logs for details.',
  },
];

for (const tc of arrLogErrorCases) {
  loadTest(
    `arr logs load: ${tc.name}`,
    [
      [arrInstancesQueries, 'getById', () => makeInstance(42, tc.arrType)],
      [arrInstanceCredentialsQueries, 'getByInstanceId', () => undefined],
      [
        BaseArrClient.prototype,
        'getLogs',
        async () => {
          throw tc.thrown;
        },
      ],
    ],
    async (logged) => {
      const failure = await runArrLogsLoadExpectError({ id: '42' });
      assertEquals(failure.status, tc.expectedStatus);
      assertEquals(failure.message, tc.expectedMessage);
      assert(!failure.message.includes('SECRET123'));
      assert(!failure.message.includes('SQLITE_ERROR'));
      assertLoggedSecret(logged, 'arr/logs');
    }
  );
}

loadTest(
  'arr logs load: credential lookup error returns 500 without leaking raw exception text',
  [
    [arrInstancesQueries, 'getById', () => makeInstance(42, 'radarr')],
    [
      arrInstanceCredentialsQueries,
      'getByInstanceId',
      () => {
        throw new Error(SECRET);
      },
    ],
  ],
  async (logged) => {
    const failure = await runArrLogsLoadExpectError({ id: '42' });
    assertEquals(failure.status, 500);
    assertEquals(failure.message, 'Failed to fetch logs. Check the server logs for details.');
    assert(!failure.message.includes('SECRET123'));
    assertLoggedSecret(logged, 'arr/logs');
  }
);

loadTest(
  'arr logs load: unknown instance keeps its 404 without logging a server error',
  [[arrInstancesQueries, 'getById', () => undefined]],
  async (logged) => {
    const failure = await runArrLogsLoadExpectError({ id: '999' });
    assertEquals(failure.status, 404);
    assertEquals(failure.message, 'Instance not found: 999');
    assertEquals(logged.length, 0);
  }
);

loadTest('database snapshots load: hides raw fetch exception text and logs server-side', [], async (logged) => {
  const result = (await snapshotsLoad({
    params: { id: '7' },
    fetch: async () => {
      throw new Error(SECRET);
    },
  } as never)) as { databaseId: number | null; snapshots: unknown[]; total: number; loadError: string | null };

  assertEquals(result, {
    databaseId: 7,
    snapshots: [],
    total: 0,
    loadError: 'Failed to load snapshots',
  });
  assert(!JSON.stringify(result).includes('SECRET123'));
  assert(!JSON.stringify(result).includes('SQLITE_ERROR'));
  assertLoggedSecret(logged, 'databases/snapshots');
});

loadTest('database snapshots load: hides raw JSON parse exception text and logs server-side', [], async (logged) => {
  const result = (await snapshotsLoad({
    params: { id: '7' },
    fetch: async () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError(`Unexpected token in ${SECRET}`);
        },
      }) as unknown as Response,
  } as never)) as { databaseId: number | null; snapshots: unknown[]; total: number; loadError: string | null };

  assertEquals(result, {
    databaseId: 7,
    snapshots: [],
    total: 0,
    loadError: 'Failed to load snapshots',
  });
  assert(!JSON.stringify(result).includes('SECRET123'));
  assertLoggedSecret(logged, 'databases/snapshots');
});

loadTest('database snapshots load: non-ok HTTP response keeps status-based fixed message', [], async (logged) => {
  const result = (await snapshotsLoad({
    params: { id: '7' },
    fetch: async () => new Response('upstream secret body', { status: 503 }),
  } as never)) as { databaseId: number | null; snapshots: unknown[]; total: number; loadError: string | null };

  assertEquals(result, {
    databaseId: 7,
    snapshots: [],
    total: 0,
    loadError: 'Failed to load snapshots (HTTP 503)',
  });
  assertEquals(logged.length, 0);
});

Deno.test('database and Arr page loads never put raw error text in error(5xx) or loadError', async () => {
  const routesRoot = new URL('../../routes/', import.meta.url);
  const offenders: string[] = [];

  async function scan(dir: URL, relative: string): Promise<void> {
    for await (const entry of Deno.readDir(dir)) {
      const childRelative = `${relative}/${entry.name}`;
      if (entry.isDirectory) {
        await scan(new URL(`${encodeURIComponent(entry.name)}/`, dir), childRelative);
      } else if (entry.name.endsWith('.server.ts')) {
        const source = await Deno.readTextFile(new URL(encodeURIComponent(entry.name), dir));
        for (const match of source.matchAll(/(?:error\(\s*5\d\d\s*,[^;]*|loadError:[^,}\n]*)/g)) {
          if (/\.message\b|String\(/.test(match[0])) {
            offenders.push(`${childRelative}: ${match[0].replace(/\s+/g, ' ')}`);
          }
        }
      }
    }
  }

  for (const dir of ['databases', 'arr']) await scan(new URL(`${dir}/`, routesRoot), dir);

  assertEquals(offenders, [], 'Log the raw error and return a fixed user-facing message');
});
