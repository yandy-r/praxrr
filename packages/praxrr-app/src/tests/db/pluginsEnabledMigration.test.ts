/**
 * Regression tests for migration 20260725 (YAN-488).
 *
 * The runner commits `up` and records the version row in separate transactions around `afterUp`.
 * A crash between them re-runs the migration on the next boot, so adding `plugins_enabled` must
 * be idempotent or every later startup fails with "duplicate column name".
 */
import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, runMigrations } from '#db/migrations.ts';
import { addPluginsEnabledColumn } from '#db/migrations/20260725_add_plugins_enabled_to_general_settings.ts';

const TARGET = 20260725;

function tempDbTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/plugins-enabled-migration-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

/** Run `fn` with `PLUGINS_ENABLED` set to `value` (or unset), restoring the caller's value after. */
async function withPluginsEnabledEnv(value: string | undefined, fn: () => Promise<void>): Promise<void> {
  const previous = Deno.env.get('PLUGINS_ENABLED');
  if (value === undefined) Deno.env.delete('PLUGINS_ENABLED');
  else Deno.env.set('PLUGINS_ENABLED', value);
  try {
    await fn();
  } finally {
    if (previous === undefined) Deno.env.delete('PLUGINS_ENABLED');
    else Deno.env.set('PLUGINS_ENABLED', previous);
  }
}

function pluginsEnabledColumnCount(): number {
  return db
    .query<{ name: string }>('PRAGMA table_info(general_settings)')
    .filter((column) => column.name === 'plugins_enabled').length;
}

function isApplied(version: number): boolean {
  return (
    (db.queryFirst<{ count: number }>('SELECT COUNT(*) AS count FROM migrations WHERE version = ?', version)?.count ??
      0) > 0
  );
}

tempDbTest('fresh install: plugins_enabled column exists and defaults to 0', async () => {
  await withPluginsEnabledEnv(undefined, () => runMigrations());

  assertEquals(pluginsEnabledColumnCount(), 1);
  assertEquals(isApplied(TARGET), true);
  const row = db.queryFirst<{ plugins_enabled: number }>('SELECT plugins_enabled FROM general_settings WHERE id = 1');
  assertEquals(row?.plugins_enabled, 0);
});

tempDbTest('crash after column add but before version row: next boot re-runs cleanly', async () => {
  // Simulate the crash window: column committed, version row never written.
  await withPluginsEnabledEnv(undefined, async () => {
    await runMigrations(loadMigrations().filter((m) => m.version < TARGET));
    await addPluginsEnabledColumn();
  });
  assertEquals(pluginsEnabledColumnCount(), 1);
  assertEquals(isApplied(TARGET), false);

  // Next boot must not fail with "duplicate column name: plugins_enabled".
  await runMigrations();

  assertEquals(pluginsEnabledColumnCount(), 1);
  assertEquals(isApplied(TARGET), true);
});

tempDbTest('legacy PLUGINS_ENABLED seed still applies on the re-run path', async () => {
  await withPluginsEnabledEnv(undefined, async () => {
    await runMigrations(loadMigrations().filter((m) => m.version < TARGET));
    await addPluginsEnabledColumn();
  });
  const before = db.queryFirst<{ plugins_enabled: number }>(
    'SELECT plugins_enabled FROM general_settings WHERE id = 1'
  );
  assertEquals(before?.plugins_enabled, 0);

  await withPluginsEnabledEnv('true', () => runMigrations());

  const row = db.queryFirst<{ plugins_enabled: number }>('SELECT plugins_enabled FROM general_settings WHERE id = 1');
  assertEquals(row?.plugins_enabled, 1);
});
