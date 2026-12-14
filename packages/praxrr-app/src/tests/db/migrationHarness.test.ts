import { assert, assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, type Migration } from '#db/migrations.ts';

/**
 * Migration harness (YAN-564): runs every registered migration from zero, on an empty database
 * and on a database seeded part-way through the history, then checks schema invariants.
 *
 * Catches the failure classes behind YAN-480 (a table rebuild cascade-deleting child rows),
 * YAN-486 (two files sharing a version) and YAN-488 (non-atomic afterUp): any migration that
 * leaves dangling foreign keys, temp tables, broken views or unrecorded versions fails here.
 */

const MIGRATIONS_DIR = new URL('../../lib/server/db/migrations/', import.meta.url);
/** Seed after pcd_ops/pcd_op_history and the database_instances columns exist (043/044). */
const SEED_AT_VERSION = 44;

function harnessTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/migration-harness-${crypto.randomUUID()}`;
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

interface SchemaObject {
  type: string;
  name: string;
  tbl_name: string;
}

function schemaObjects(): SchemaObject[] {
  return db.query<SchemaObject>(
    "SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
  );
}

function tableNames(): string[] {
  return schemaObjects()
    .filter((o) => o.type === 'table')
    .map((o) => o.name);
}

/** Schema invariants every fully migrated database must satisfy. */
function assertSchemaInvariants(migrations: Migration[]): void {
  assertEquals(db.queryFirst<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check, 'ok');
  assertEquals(db.query('PRAGMA foreign_key_check'), [], 'no dangling foreign keys');
  assertEquals(db.queryFirst<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys, 1);

  // Every migration is recorded exactly once, under its own name, and nothing else is.
  const applied = migrationRunner.getAppliedMigrations().map(({ version, name }) => ({ version, name }));
  const expected = [...migrations]
    .sort((a, b) => a.version - b.version)
    .map(({ version, name }) => ({ version, name }));
  assertEquals(applied, expected);

  const tables = new Set(tableNames());

  // No rebuild leftovers (`*_new`, `*_old`, `*_backup`, ...).
  const leftovers = [...tables].filter((name) => /(_new|_old|_backup|_tmp|_temp)$|_migration_backup/.test(name));
  assertEquals(leftovers, [], 'temporary rebuild tables must be dropped');

  // Every foreign key targets an existing table and column.
  for (const table of tables) {
    const fks = db.query<{ table: string; to: string | null }>(`PRAGMA foreign_key_list("${table}")`);
    for (const fk of fks) {
      assert(tables.has(fk.table), `${table} references missing table ${fk.table}`);
      if (fk.to) {
        const columns = db.query<{ name: string }>(`PRAGMA table_info("${fk.table}")`).map((c) => c.name);
        assert(columns.includes(fk.to), `${table} references missing column ${fk.table}.${fk.to}`);
      }
    }
  }

  // Indexes and triggers hang off existing tables; views still compile.
  for (const object of schemaObjects()) {
    if (object.type === 'index' || object.type === 'trigger') {
      assert(tables.has(object.tbl_name), `${object.type} ${object.name} is attached to missing ${object.tbl_name}`);
    }
    if (object.type === 'view') {
      db.query(`SELECT * FROM "${object.name}" LIMIT 0`);
    }
  }
}

Deno.test('every migration file is registered under the version in its filename', async () => {
  const registered = new Map(loadMigrations().map((m) => [m.version, m.name]));
  const fileVersions: number[] = [];

  for await (const entry of Deno.readDir(MIGRATIONS_DIR)) {
    if (!entry.isFile || !entry.name.endsWith('.ts') || entry.name.startsWith('_')) continue;
    const module = (await import(new URL(entry.name, MIGRATIONS_DIR).href)) as { migration?: Migration };
    assert(module.migration, `${entry.name} must export \`migration\``);

    const prefix = Number(entry.name.split('_')[0]);
    assertEquals(module.migration.version, prefix, `${entry.name} version must match its filename prefix`);
    assertEquals(registered.get(prefix), module.migration.name, `${entry.name} must be registered in loadMigrations()`);
    fileVersions.push(prefix);
  }

  assertEquals(
    fileVersions.sort((a, b) => a - b),
    [...registered.keys()].sort((a, b) => a - b)
  );
});

harnessTest('all migrations apply from zero on an empty database and satisfy schema invariants', async () => {
  const migrations = loadMigrations();
  await migrationRunner.up(migrations);
  assertSchemaInvariants(migrations);

  // Re-running is a no-op that leaves the schema untouched.
  const schemaBefore = db.query('SELECT type, name, sql FROM sqlite_master ORDER BY type, name');
  await migrationRunner.up(migrations);
  assertEquals(db.query('SELECT type, name, sql FROM sqlite_master ORDER BY type, name'), schemaBefore);
  assertSchemaInvariants(migrations);
});

harnessTest('all migrations apply over a seeded database without losing core rows', async () => {
  const migrations = loadMigrations();
  await migrationRunner.up(migrations.filter((m) => m.version <= SEED_AT_VERSION));

  db.execute(
    `INSERT INTO arr_instances (id, name, type, url, api_key)
		VALUES (1, 'radarr', 'radarr', 'http://localhost:7878', 'radarr-key'),
		       (2, 'sonarr', 'sonarr', 'http://localhost:8989', 'sonarr-key')`
  );
  db.execute(
    `INSERT INTO database_instances (id, uuid, name, repository_url, local_path, git_user_name, conflict_strategy)
		VALUES (1, 'uuid-1', 'db-one', 'https://example.com/db.git', '/tmp/db-one', 'Dev', 'ask')`
  );
  db.execute(
    `INSERT INTO pcd_ops (id, database_id, origin, state, source, sequence, sql, metadata)
		VALUES
			(10, 1, 'base', 'published', 'repo', 1, 'SELECT 1', '{"entity":"custom_format"}'),
			(11, 1, 'user', 'superseded', 'local', 2, 'SELECT 2', NULL)`
  );
  db.execute(`UPDATE pcd_ops SET superseded_by_op_id = 10 WHERE id = 11`);
  db.execute(
    `INSERT INTO pcd_op_history (id, op_id, database_id, batch_id, status, rowcount)
		VALUES (100, 10, 1, 'batch-a', 'applied', 1), (101, 11, 1, 'batch-a', 'conflicted', 0)`
  );

  await migrationRunner.up(migrations);
  assertSchemaInvariants(migrations);

  assertEquals(
    db.query<{ id: number; name: string; type: string }>('SELECT id, name, type FROM arr_instances ORDER BY id'),
    [
      { id: 1, name: 'radarr', type: 'radarr' },
      { id: 2, name: 'sonarr', type: 'sonarr' },
    ]
  );
  assertEquals(db.query<{ id: number; uuid: string; name: string }>('SELECT id, uuid, name FROM database_instances'), [
    { id: 1, uuid: 'uuid-1', name: 'db-one' },
  ]);
  assertEquals(
    db.query<{ id: number; database_id: number; superseded_by_op_id: number | null }>(
      'SELECT id, database_id, superseded_by_op_id FROM pcd_ops WHERE id IN (10, 11) ORDER BY id'
    ),
    [
      { id: 10, database_id: 1, superseded_by_op_id: null },
      { id: 11, database_id: 1, superseded_by_op_id: 10 },
    ]
  );
  assertEquals(
    db.query<{ id: number; op_id: number; status: string }>('SELECT id, op_id, status FROM pcd_op_history ORDER BY id'),
    [
      { id: 100, op_id: 10, status: 'applied' },
      { id: 101, op_id: 11, status: 'conflicted' },
    ]
  );
});
