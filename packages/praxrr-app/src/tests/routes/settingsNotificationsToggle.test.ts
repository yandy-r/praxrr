// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { notificationServicesQueries } from '#db/queries/notificationServices.ts';
import { actions } from '../../routes/settings/notifications/+page.server.ts';

type ActionEvent = Parameters<NonNullable<(typeof actions)['toggleEnabled']>>[0];

const SERVICE_ID = 'svc-1';

/** Real scratch SQLite DB per test with the full migration chain and one enabled service. */
function serviceTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/settings-notifications-toggle-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await runMigrations();
        assert(
          notificationServicesQueries.create({
            id: SERVICE_ID,
            name: 'Ops',
            serviceType: 'webhook',
            enabled: true,
            config: { url: 'https://hooks.example.com/ops' },
            enabledTypes: ['upgrade.success'],
          })
        );
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function toggle(id: string, enabled: boolean) {
  const body = new FormData();
  body.set('id', id);
  body.set('enabled', String(enabled));
  const action = actions.toggleEnabled;
  assert(action);
  return action({
    request: new Request('http://localhost/settings/notifications', { method: 'POST', body }),
  } as unknown as ActionEvent);
}

serviceTest('toggleEnabled: disabling stops delivery but keeps config, and enabling restores it', async () => {
  const before = notificationServicesQueries.getById(SERVICE_ID);

  assertEquals(await toggle(SERVICE_ID, false), { success: true });
  const disabled = notificationServicesQueries.getById(SERVICE_ID);
  assertEquals(disabled?.enabled, 0);
  assertEquals(disabled?.config, before?.config);
  assertEquals(disabled?.enabled_types, before?.enabled_types);
  assertEquals(notificationServicesQueries.getAllEnabled(), []);

  assertEquals(await toggle(SERVICE_ID, true), { success: true });
  assertEquals(
    notificationServicesQueries.getAllEnabled().map((service) => service.id),
    [SERVICE_ID]
  );
});

serviceTest('toggleEnabled: unknown service fails and changes nothing', async () => {
  const result = (await toggle('missing', false)) as { status?: number };
  assertEquals(result.status, 400);
  assertEquals(notificationServicesQueries.getById(SERVICE_ID)?.enabled, 1);
});

Deno.test('notifications page submits the toggleEnabled action', async () => {
  const page = await Deno.readTextFile(new URL('../../routes/settings/notifications/+page.svelte', import.meta.url));
  const form = page.split('<form').find((chunk) => chunk.includes('action="?/toggleEnabled"'));
  assert(form, 'no form submits ?/toggleEnabled');
  assertStringIncludes(form, 'name="id" value={row.id}');
  assertStringIncludes(form, `name="enabled" value={row.enabled ? 'false' : 'true'}`);
  assertStringIncludes(form, 'type="submit"');
});
