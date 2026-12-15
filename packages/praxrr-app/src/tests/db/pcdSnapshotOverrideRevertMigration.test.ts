import { assertEquals, assertThrows } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';

const VERSION = 20261218;
const PREVIOUS_VERSION = 20261217;

/** Runs the body against a database migrated to just before the migration under test. */
function migrationTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/snapshot-override-revert-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await migrationRunner.up(loadMigrations().filter((m) => m.version < VERSION));
        db.execute(
          `INSERT INTO database_instances (id, uuid, name, repository_url, local_path)
           VALUES (1, 'uuid-1', 'db-one', 'https://example.com/db.git', '/tmp/db-one')`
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

function insertSnapshot(id: number, trigger: string): void {
  db.execute(
    `INSERT INTO pcd_snapshots (
       id, database_id, type, "trigger", description, ops_sequence_max_id, ops_count_base, ops_count_user,
       cache_state_hash, published_op_ids, target_instance_ids, created_at
     ) VALUES (?, 1, 'auto', ?, ?, 42, 3, 2, 'hash', '[1,2,3]', '[7]', '2026-01-02 03:04:05')`,
    id,
    trigger,
    `snapshot ${id}`
  );
}

function insertNextSnapshot(trigger: string): number {
  db.execute(
    `INSERT INTO pcd_snapshots (database_id, type, "trigger", ops_sequence_max_id) VALUES (1, 'auto', ?, 1)`,
    trigger
  );
  return db.queryFirst<{ id: number }>('SELECT MAX(id) AS id FROM pcd_snapshots')!.id;
}

const allSnapshots = () => db.query<Record<string, unknown>>('SELECT * FROM pcd_snapshots ORDER BY id');
const allRollbacks = () => db.query<Record<string, unknown>>('SELECT * FROM pcd_rollbacks ORDER BY id');
const indexNames = () =>
  db
    .query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'pcd_snapshots' ORDER BY name`
    )
    .map((row) => row.name);

migrationTest('up preserves snapshots and rollback links, and allows override_revert', async () => {
  for (const [index, trigger] of ['pull', 'sync', 'manual', 'rollback'].entries()) insertSnapshot(index + 1, trigger);
  db.execute(
    `INSERT INTO pcd_rollbacks (id, database_id, snapshot_id, pre_rollback_snapshot_id, status)
     VALUES (1, 1, 1, 4, 'success'), (2, 1, NULL, 3, 'failed')`
  );
  const snapshots = allSnapshots();
  const rollbacks = allRollbacks();
  const indexes = indexNames();
  assertThrows(() => insertNextSnapshot('override_revert'));

  await runMigrations();

  assertEquals(allSnapshots(), snapshots);
  assertEquals(allRollbacks(), rollbacks);
  assertEquals(indexNames(), indexes);
  assertEquals(db.query('PRAGMA foreign_key_check'), []);

  assertEquals(insertNextSnapshot('override_revert'), 5);
  assertThrows(() => insertNextSnapshot('unknown'));

  // The foreign keys still act on the rebuilt table.
  db.execute('DELETE FROM pcd_snapshots WHERE id = 1');
  assertEquals(allRollbacks()[0].snapshot_id, null);
  db.execute('DELETE FROM database_instances WHERE id = 1');
  assertEquals(allSnapshots(), []);
});

migrationTest('up never reuses the id of a deleted snapshot', async () => {
  insertSnapshot(1, 'pull');
  insertSnapshot(9, 'pull');
  db.execute('DELETE FROM pcd_snapshots');

  await runMigrations();

  assertEquals(insertNextSnapshot('override_revert'), 10);
});

migrationTest('down keeps every snapshot and rollback link, mapping override_revert to rollback', async () => {
  await runMigrations();
  insertSnapshot(1, 'sync');
  insertSnapshot(2, 'override_revert');
  db.execute(
    `INSERT INTO pcd_rollbacks (id, database_id, snapshot_id, pre_rollback_snapshot_id, status)
     VALUES (1, 1, 2, 1, 'success')`
  );
  const snapshots = allSnapshots();
  const rollbacks = allRollbacks();

  await migrationRunner.down(loadMigrations(), PREVIOUS_VERSION);

  assertEquals(allSnapshots(), [snapshots[0], { ...snapshots[1], trigger: 'rollback' }]);
  assertEquals(allRollbacks(), rollbacks);
  assertThrows(() => insertNextSnapshot('override_revert'));
});
