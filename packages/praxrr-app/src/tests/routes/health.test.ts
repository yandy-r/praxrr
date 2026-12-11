// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals, assertRejects } from '@std/assert';
import type { components } from '#api/v1.d.ts';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import { forgetInstanceContacts } from '#arr/instanceContacts.ts';
import { PCDCache } from '#pcd/database/cache.ts';
import { clearAllCaches, setCache } from '#pcd/database/registry.ts';
import { checkParser } from '#server/health/dependencies.ts';
import { isHealthProbe } from '#server/health/probes.ts';
import { pluginHost, withPluginsFeature } from '#server/plugins/index.ts';
import { encryptArrInstanceApiKey } from '#server/utils/encryption/arr-credentials.ts';
import { GET as getHealth } from '../../routes/api/v1/health/+server.ts';
import { GET as getLive } from '../../routes/api/v1/health/live/+server.ts';
import { GET as getReady } from '../../routes/api/v1/health/ready/+server.ts';

const event = { url: new URL('http://localhost/api/v1/health?verbose=true') } as Parameters<typeof getHealth>[0];

Deno.test('the first-run probe exception matches only GET and HEAD on the two probe paths', () => {
  for (const path of ['/api/v1/health/live', '/api/v1/health/ready']) {
    assert(isHealthProbe('GET', path));
    assert(isHealthProbe('HEAD', path));
    assertEquals(isHealthProbe('POST', path), false);
    assertEquals(isHealthProbe('GET', `${path}/anything`), false);
  }
  assertEquals(isHealthProbe('GET', '/api/v1/health'), false);
});

/** Run `fn` with `PARSER_HOST` set to `value` (or unset when `undefined`), restoring it afterwards. */
async function withParserHost<T>(value: string | undefined, fn: () => Promise<T>): Promise<T> {
  const previous = Deno.env.get('PARSER_HOST');
  if (value === undefined) Deno.env.delete('PARSER_HOST');
  else Deno.env.set('PARSER_HOST', value);
  try {
    return await fn();
  } finally {
    if (previous === undefined) Deno.env.delete('PARSER_HOST');
    else Deno.env.set('PARSER_HOST', previous);
  }
}

Deno.test('a parser that was never configured reports healthy without degrading the report', async () => {
  const originalFetch = globalThis.fetch;
  let parserRequests = 0;
  globalThis.fetch = () => {
    parserRequests++;
    return Promise.reject(new TypeError('Connection refused'));
  };
  try {
    await withParserHost(undefined, async () => {
      assertEquals(await checkParser(), { status: 'healthy', message: 'Release parser not configured' });
    });
    await withParserHost('parser', async () => {
      assertEquals(await checkParser(), { status: 'degraded', message: 'Release parser unavailable' });
    });
    assertEquals(parserRequests, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('probes use local state and the diagnostic report degrades for unavailable optional components', () =>
  withParserHost('parser', probesAndDiagnosticReport)
);

async function probesAndDiagnosticReport() {
  const previousBase = config.paths.base;
  const base = await Deno.makeTempDir({ prefix: 'praxrr-health-' });
  const originalFetch = globalThis.fetch;
  let parserRequests = 0;
  let parserUp = false;
  globalThis.fetch = (input) => {
    assertEquals(new URL(String(input)).pathname, '/health');
    parserRequests++;
    if (!parserUp) return Promise.reject(new TypeError('Connection refused'));
    return Promise.resolve(Response.json({ status: 'ok', version: 'test' }));
  };
  config.setBasePath(base);
  db.close();
  try {
    assertEquals((await getLive(event)).status, 503);
    assertEquals((await getReady(event)).status, 503);
    await db.initialize();
    assertEquals((await getLive(event)).status, 200);
    assertEquals((await getReady(event)).status, 503);
    await runMigrations();
    assertEquals((await getReady(event)).status, 200);

    const databaseId = databaseInstancesQueries.create({
      uuid: crypto.randomUUID(),
      name: 'Offline repository',
      repositoryUrl: 'https://unreachable.invalid/pcd',
      localPath: base,
    });
    assertEquals((await getReady(event)).status, 503);
    assertEquals((await getLive(event)).status, 200);

    await Deno.mkdir(`${base}/deps/schema/ops`, { recursive: true });
    await Deno.copyFile('packages/praxrr-schema/ops/0.schema.sql', `${base}/deps/schema/ops/0.schema.sql`);
    const cache = new PCDCache(base, databaseId);
    setCache(databaseId, cache);
    await cache.build();
    const ready = await getReady(event);
    assertEquals(ready.status, 200);
    assertEquals(ready.headers.get('Cache-Control'), 'no-store');
    assertEquals(parserRequests, 0);

    await withPluginsFeature(true, async () => {
      await pluginHost.initialize();
      const reportResponse = await getHealth(event);
      const report: components['schemas']['HealthResponse'] = await reportResponse.json();
      assertEquals(reportResponse.status, 200);
      assertEquals(report.status, 'degraded');
      assertEquals(report.components.parser.status, 'degraded');
      assertEquals(report.components.plugins.status, 'degraded');
      assertEquals(report.components.plugins.enabled, true);
      assertEquals(parserRequests, 1);

      parserUp = true;
      await Deno.mkdir(config.paths.plugins);
      await pluginHost.reload();
      const recovered: components['schemas']['HealthResponse'] = await (await getHealth(event)).json();
      assertEquals(recovered.components.parser.status, 'healthy');
      assertEquals(recovered.components.plugins.status, 'healthy');
    });

    databaseInstancesQueries.update(databaseId, { enabled: false });
    assertEquals((await getHealth(event)).status, 503);
    assertEquals((await getReady(event)).status, 200);
    assertEquals((await getLive(event)).status, 200);
  } finally {
    pluginHost.reset();
    clearAllCaches();
    db.close();
    config.setBasePath(previousBase);
    globalThis.fetch = originalFetch;
    await Deno.remove(base, { recursive: true });
  }
}

Deno.test('the report returns timestamp-only contact evidence from the configured Arr clients', async () => {
  const previousBase = config.paths.base;
  const base = await Deno.makeTempDir({ prefix: 'praxrr-arr-health-' });
  const originalFetch = globalThis.fetch;
  const contacts: number[] = [];
  let arrUp = true;
  const requestPaths: string[] = [];
  globalThis.fetch = (input) => {
    const path = new URL(String(input)).pathname;
    if (path === '/health') return Promise.resolve(Response.json({ status: 'ok', version: 'test' }));
    requestPaths.push(path);
    return Promise.resolve(arrUp ? Response.json([]) : new Response(null, { status: 401 }));
  };
  config.setBasePath(base);
  db.close();
  try {
    await db.initialize();
    await runMigrations();
    const apiKey = 'fake-private-api-key';
    const { credential, fingerprint } = await encryptArrInstanceApiKey(apiKey);
    const targets = [
      { type: 'radarr', url: 'http://radarr.internal:7878', path: '/api/v3/tag' },
      { type: 'sonarr', url: 'http://sonarr.internal:8989', path: '/api/v3/tag' },
      { type: 'lidarr', url: 'http://lidarr.internal:8686', path: '/api/v1/tag' },
    ] as const;
    for (const { type, url } of targets) {
      const id = arrInstancesQueries.create(
        { name: `private-${type}`, type, url, apiKey, enabled: true },
        {
          ciphertext: credential.ciphertext,
          nonce: credential.nonce,
          keyVersion: credential.keyVersion,
          fingerprint: fingerprint.value + type,
        }
      );
      contacts.push(id);
      const client = await getArrInstanceClient(type, id, url);
      await client.getTags();
    }
    assertEquals(
      requestPaths,
      targets.map(({ path }) => path)
    );

    const raw = await (await getHealth(event)).text();
    assert(!raw.includes('private-'));
    assert(!raw.includes('.internal'));
    const report: components['schemas']['HealthResponse'] = JSON.parse(raw);
    const initial = report.components.arrInstances;
    assertEquals(initial.status, 'healthy');
    assertEquals(initial.instances.length, targets.length);
    for (const row of initial.instances) {
      assert(contacts.includes(row.instanceId));
      assert(row.lastSuccessfulContactAt && Number.isFinite(Date.parse(row.lastSuccessfulContactAt)));
    }

    const [{ type, url }] = targets;
    const client = await getArrInstanceClient(type, contacts[0], url);
    arrUp = false;
    await assertRejects(() => client.getTags());
    const afterFailure: components['schemas']['HealthResponse'] = await (await getHealth(event)).json();
    assertEquals(afterFailure.components.arrInstances, initial);
  } finally {
    for (const id of contacts) forgetInstanceContacts(id);
    db.close();
    config.setBasePath(previousBase);
    globalThis.fetch = originalFetch;
    await Deno.remove(base, { recursive: true });
  }
});
