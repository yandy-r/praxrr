import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner } from '#db/migrations.ts';

/**
 * Regression test (YAN-1620): the down() scripts of migrations 043 and 044 used to rebuild
 * database_instances with DROP TABLE + RENAME. The runner executes down() inside a transaction,
 * where `PRAGMA foreign_keys = OFF` is a no-op, so the DROP cascaded through every child table
 * (pcd_ops, pcd_op_history, arr_sync_quality_profiles) and nulled SET NULL references.
 *
 * Applies migrations up to 044, seeds child rows, then rolls back 044 and 043 through the real
 * transactional runner path.
 */
const CONFLICT_STRATEGY_VERSION = 44;
const GIT_IDENTITY_VERSION = 43;

function rollbackTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/database-instances-down-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        const migrations = loadMigrations();
        await migrationRunner.up(migrations.filter((m) => m.version <= CONFLICT_STRATEGY_VERSION));
        seed();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function seed(): void {
  db.execute(
    `INSERT INTO arr_instances (id, name, type, url, api_key)
		VALUES (1, 'radarr', 'radarr', 'http://localhost:7878', 'key')`
  );
  db.execute(
    `INSERT INTO database_instances
			(id, uuid, name, repository_url, local_path, git_user_name, git_user_email, conflict_strategy)
		VALUES (1, 'uuid-1', 'db-one', 'https://example.com/db.git', '/tmp/db-one', 'Dev', 'dev@example.com', 'ask')`
  );
  db.execute(
    `INSERT INTO pcd_ops (id, database_id, origin, state, source, sequence, sql)
		VALUES
			(10, 1, 'base', 'published', 'repo', 1, 'SELECT 1'),
			(11, 1, 'user', 'superseded', 'local', 2, 'SELECT 2')`
  );
  db.execute(
    `INSERT INTO pcd_op_history (id, op_id, database_id, batch_id, status, rowcount)
		VALUES (100, 10, 1, 'batch-a', 'applied', 1), (101, 11, 1, 'batch-a', 'conflicted', 0)`
  );
  db.execute(`INSERT INTO arr_sync_quality_profiles (instance_id, database_id, profile_id) VALUES (1, 1, 5)`);
  db.execute(`INSERT INTO arr_sync_delay_profiles_config (instance_id, database_id, profile_id) VALUES (1, 1, 7)`);
}

function snapshot(): Record<string, unknown[]> {
  return {
    database_instances: db.query('SELECT id, uuid, name, repository_url, local_path FROM database_instances'),
    pcd_ops: db.query('SELECT id, database_id, state FROM pcd_ops ORDER BY id'),
    pcd_op_history: db.query('SELECT id, op_id, database_id, status FROM pcd_op_history ORDER BY id'),
    arr_sync_quality_profiles: db.query('SELECT * FROM arr_sync_quality_profiles'),
    arr_sync_delay_profiles_config: db.query(
      'SELECT instance_id, database_id, profile_id FROM arr_sync_delay_profiles_config'
    ),
  };
}

function columns(): string[] {
  return db.query<{ name: string }>('PRAGMA table_info(database_instances)').map((c) => c.name);
}

function assertChildrenIntact(before: Record<string, unknown[]>): void {
  assertEquals(snapshot(), before);
  assertEquals(db.query('PRAGMA foreign_key_check'), []);
  assertEquals(db.queryFirst<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys, 1);
}

rollbackTest('migration 044 down preserves child rows of database_instances', async () => {
  const before = snapshot();
  assertEquals(before.pcd_op_history.length, 2);

  await migrationRunner.down(loadMigrations(), CONFLICT_STRATEGY_VERSION - 1);

  assertEquals(migrationRunner.isApplied(CONFLICT_STRATEGY_VERSION), false);
  assertEquals(columns().includes('conflict_strategy'), false);
  assertEquals(columns().includes('git_user_name'), true);
  assertChildrenIntact(before);
});

rollbackTest('migrations 044 and 043 down preserve child rows of database_instances', async () => {
  const before = snapshot();

  await migrationRunner.down(loadMigrations(), GIT_IDENTITY_VERSION - 1);

  assertEquals(migrationRunner.isApplied(CONFLICT_STRATEGY_VERSION), false);
  assertEquals(migrationRunner.isApplied(GIT_IDENTITY_VERSION), false);
  const remaining = columns();
  for (const dropped of ['conflict_strategy', 'git_user_name', 'git_user_email']) {
    assertEquals(remaining.includes(dropped), false, `${dropped} should be dropped`);
  }
  assertChildrenIntact(before);

  // Re-applying both migrations still works after the rollback.
  await migrationRunner.up(loadMigrations().filter((m) => m.version <= CONFLICT_STRATEGY_VERSION));
  assertEquals(columns().includes('conflict_strategy'), true);
  assertChildrenIntact(before);
});
