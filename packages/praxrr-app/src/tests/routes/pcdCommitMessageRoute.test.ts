// POST /api/v1/pcd/{databaseId}/commit-message

import { assert, assertEquals, assertFalse } from '@std/assert';
import { aiSettingsQueries } from '#db/queries/aiSettings.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { POST } from '../../routes/api/v1/pcd/[databaseId]/commit-message/+server.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';
import { git } from '../pcd/incoming/incomingTestHelpers.ts';
import { migratedTest } from '../pcd/snapshots/rollbackTestHelpers.ts';

const API_KEY = 'test-provider-key-do-not-leak';

type ProviderCall = { url: string; body: string };

interface Harness {
  databaseId: number;
  root: string;
  calls: ProviderCall[];
  logs: string[];
  respond: (provider: () => Response) => void;
}

async function call(databaseId: number | string, body: unknown) {
  const response = await POST({
    params: { databaseId: String(databaseId) },
    request: new Request('http://localhost/', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  } as unknown as Parameters<typeof POST>[0]);
  return { status: response.status, body: await response.json() };
}

/** Runs `fn` against a migrated app DB with AI enabled and the provider's HTTP calls stubbed. */
function routeTest(name: string, fn: (harness: Harness) => Promise<void>): void {
  migratedTest(`commit message route: ${name}`, async () => {
    const restoreLogger = withNoopLogger();
    const originalFetch = globalThis.fetch;
    const root = await Deno.makeTempDir({ prefix: 'commit-message-route-' });
    const calls: ProviderCall[] = [];
    const logs: string[] = [];
    let provider = () => Response.json({ choices: [{ message: { content: ' create(custom-format): HDR \n' } }] });

    const record = async (message: string, options?: unknown) => {
      logs.push(`${message} ${JSON.stringify(options)}`);
    };
    logger.error = record;
    logger.debug = record;
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), body: String(init?.body) });
      return provider();
    };

    try {
      aiSettingsQueries.update({
        enabled: true,
        apiUrl: 'https://ai.example.invalid/v1',
        apiKey: API_KEY,
        model: 'test-model',
      });
      const databaseId = databaseInstancesQueries.create({
        uuid: crypto.randomUUID(),
        name: `commit-message-${crypto.randomUUID()}`,
        repositoryUrl: 'https://example.invalid/praxrr/db',
        localPath: root,
      });
      await fn({ databaseId, root, calls, logs, respond: (next) => (provider = next) });
    } finally {
      globalThis.fetch = originalFetch;
      restoreLogger();
      await Deno.remove(root, { recursive: true });
    }
  });
}

function createDraft(databaseId: number): number {
  return pcdOpsQueries.create({
    databaseId,
    origin: 'base',
    state: 'draft',
    source: 'local',
    sql: 'SELECT 1',
    metadata: JSON.stringify({ operation: 'create', entity: 'custom_format', name: 'HDR' }),
  });
}

routeTest('describes the selected draft ops and returns the trimmed message', async ({ databaseId, calls }) => {
  const opId = createDraft(databaseId);

  assertEquals(await call(databaseId, { opIds: [opId] }), {
    status: 200,
    body: { message: 'create(custom-format): HDR' },
  });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, 'https://ai.example.invalid/v1/chat/completions');
  assert(calls[0].body.includes('1.create-custom_format-HDR.sql'));
});

routeTest('sends the Git diff of the selected files', async ({ databaseId, root, calls }) => {
  await git(['init', '--initial-branch=main'], root);
  await Deno.writeTextFile(`${root}/selected.yml`, 'name: selected-file');
  await Deno.writeTextFile(`${root}/other.yml`, 'name: other-file');

  assertEquals((await call(databaseId, { files: ['selected.yml'] })).status, 200);
  assert(calls[0].body.includes('name: selected-file'));
  assertFalse(calls[0].body.includes('other-file'));
});

routeTest('rejects bad input without calling the provider', async ({ databaseId, calls }) => {
  for (const id of ['x', '0', '-1', '1abc']) {
    assertEquals((await call(id, { opIds: [1] })).status, 400, `databaseId=${id}`);
  }
  assertEquals(await call(987654, { opIds: [1] }), { status: 404, body: { error: 'Database not found' } });
  for (const body of ['not json', {}, { opIds: ['1'] }]) {
    assertEquals((await call(databaseId, body)).status, 400, JSON.stringify(body));
  }
  assertEquals(await call(databaseId, { opIds: [987654] }), {
    status: 400,
    body: { error: 'No changes to generate message for' },
  });
  // The database's clone is a plain directory here.
  assertEquals(await call(databaseId, { files: ['a.yml'] }), {
    status: 400,
    body: { error: 'Repository is not a Git repository' },
  });
  assertEquals(calls, []);
});

routeTest('returns 503 ai_not_configured while AI is disabled', async ({ databaseId, calls }) => {
  aiSettingsQueries.update({ enabled: false });
  const { status, body } = await call(databaseId, { opIds: [1] });
  assertEquals(status, 503);
  assertEquals(body.code, 'ai_not_configured');
  assertEquals(calls, []);
});

routeTest('never returns or logs provider error text', async ({ databaseId, logs, respond }) => {
  const opId = createDraft(databaseId);

  respond(() => Response.json({ error: { message: `Incorrect API key provided: ${API_KEY}` } }, { status: 401 }));
  const rejected = await call(databaseId, { opIds: [opId] });
  assertEquals(rejected, {
    status: 502,
    body: { error: 'The AI provider request failed (HTTP 401)', code: 'ai_request_failed' },
  });

  respond(() => {
    throw new TypeError(`error sending request with ${API_KEY}`);
  });
  const unreachable = await call(databaseId, { opIds: [opId] });
  assertEquals(unreachable, {
    status: 502,
    body: { error: 'The AI provider could not be reached', code: 'ai_request_failed' },
  });

  assertEquals(logs.length, 2);
  assertFalse(logs.join('\n').includes(API_KEY));
});

routeTest('returns 502 when a successful provider response has no message', async ({ databaseId, logs, respond }) => {
  const opId = createDraft(databaseId);
  const responses = [
    () => Response.json({ choices: [] }),
    () => new Response(''),
    () => Response.json({ error: { message: `Incorrect API key provided: ${API_KEY}` } }),
  ];
  for (const response of responses) {
    respond(response);
    assertEquals(await call(databaseId, { opIds: [opId] }), {
      status: 502,
      body: { error: 'The AI provider returned an unexpected response', code: 'ai_request_failed' },
    });
  }
  assertFalse(logs.join('\n').includes(API_KEY));
});
