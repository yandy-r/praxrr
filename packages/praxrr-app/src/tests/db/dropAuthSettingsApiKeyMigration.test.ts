import { assert, assertEquals, assertFalse } from '@std/assert';
import { createHash } from 'node:crypto';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';
import { migration as dropAuthSettingsApiKeyMigration } from '#db/migrations/20261205_drop_auth_settings_api_key.ts';
import { authSettingsQueries } from '#db/queries/authSettings.ts';
import { usersQueries } from '#db/queries/users.ts';
import { resolveApiToken } from '#auth/apiTokens.ts';

/**
 * Point the db singleton at a scratch SQLite file under a fresh temp base path, invoke the test
 * body, then tear the connection down. The body decides how much of the chain to run.
 */
function tempDbTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/drop-auth-settings-api-key-${crypto.randomUUID()}`;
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

function authSettingsColumns(): Map<string, { notnull: number; dflt_value: string | null }> {
  const rows = db.query<{ name: string; notnull: number; dflt_value: string | null }>(
    'PRAGMA table_info(auth_settings)'
  );
  return new Map(rows.map((row) => [row.name, row]));
}

Deno.test('migration 20261205 is registered directly after 20261103', () => {
  const migrations = loadMigrations();
  const previousIndex = migrations.findIndex((candidate) => candidate.version === 20261103);
  const dropIndex = migrations.findIndex((candidate) => candidate.version === 20261205);

  assert(previousIndex >= 0, 'migration 20261103 should be registered');
  assertEquals(dropIndex, previousIndex + 1);
  assertEquals(dropAuthSettingsApiKeyMigration.version, 20261205);
});

tempDbTest('fresh install: auth_settings has no api_key column and still reads', async () => {
  await runMigrations();

  const columns = authSettingsColumns();
  assertFalse(columns.has('api_key'));
  assertEquals([...columns.keys()].sort(), ['created_at', 'id', 'session_duration_hours', 'updated_at']);

  const settings = authSettingsQueries.get();
  assertEquals(settings.id, 1);
  assertEquals(settings.session_duration_hours, 168);
  assertFalse('api_key' in settings);
});

tempDbTest('upgrade from before 20261021: legacy key becomes a token before the column drops', async () => {
  const legacyKey = 'abcd0123456789abcdef0123456789ef';
  const preTokenMigrations = loadMigrations().filter((candidate) => candidate.version < 20261021);
  await runMigrations(preTokenMigrations);

  usersQueries.create('admin', 'hash');
  db.execute('UPDATE auth_settings SET api_key = ? WHERE id = 1', legacyKey);

  await runMigrations();

  assertFalse(authSettingsColumns().has('api_key'));
  const row = db.queryFirst<{ token_hash: string; is_legacy: number }>('SELECT token_hash, is_legacy FROM api_tokens');
  assertEquals(row?.token_hash, createHash('sha256').update(legacyKey).digest('hex'));
  assertEquals(row?.is_legacy, 1);
  assertEquals(resolveApiToken(legacyKey)?.isLegacy, true);
});

tempDbTest('down re-adds an empty nullable api_key column and up drops it again', async () => {
  await runMigrations();

  await migrationRunner.down([dropAuthSettingsApiKeyMigration], 20261204);
  const restored = authSettingsColumns().get('api_key');
  assert(restored, 'down should re-add api_key');
  assertEquals(restored.notnull, 0);
  assertEquals(restored.dflt_value, null);
  assertEquals(
    db.queryFirst<{ api_key: string | null }>('SELECT api_key FROM auth_settings WHERE id = 1')?.api_key,
    null
  );

  await runMigrations();
  assertFalse(authSettingsColumns().has('api_key'));
});
