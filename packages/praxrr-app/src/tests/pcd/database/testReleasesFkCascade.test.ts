/**
 * YAN-3968: `test_releases` FK must cascade on UPDATE of `test_entities.tmdb_id`.
 *
 * Every other FK in `0.schema.sql` declares `ON DELETE CASCADE ON UPDATE CASCADE`;
 * `test_releases` declared only `ON DELETE CASCADE`, so updating a test entity's
 * `tmdb_id` failed with `FOREIGN KEY constraint failed` whenever releases existed.
 * The PCD cache is an in-memory SQLite DB rebuilt by replaying schema ops with
 * `PRAGMA foreign_keys = ON` (see `cacheBase.ts`), so the fixed DDL applies on the
 * next cache build with no persisted rows to migrate.
 */

import { assert, assertEquals, assertThrows } from '@std/assert';
import { Database } from '@jsr/db__sqlite';

const SCHEMA_SQL = Deno.readTextFileSync(new URL('../../../../../praxrr-schema/ops/0.schema.sql', import.meta.url));

const SEED_SQL = `
INSERT INTO test_entities (type, tmdb_id, title, year) VALUES ('movie', 100, 'Cascade Movie', 2024);
INSERT INTO test_entities (type, tmdb_id, title, year) VALUES ('series', 300, 'Other Series', 2020);
INSERT INTO test_releases (entity_type, entity_tmdb_id, title, size_bytes, languages)
VALUES ('movie', 100, 'Cascade.Movie.2024.1080p', 123456789, '["en"]');
INSERT INTO test_releases (entity_type, entity_tmdb_id, title, size_bytes, languages)
VALUES ('movie', 100, 'Cascade.Movie.2024.2160p', 987654321, '["en","fr"]');
INSERT INTO test_releases (entity_type, entity_tmdb_id, title, size_bytes, languages)
VALUES ('series', 300, 'Other.Series.S01E01', 555, '[]');
`;

function withSchemaDb(fn: (db: Database) => void): void {
  const db = new Database(':memory:', { int64: true });
  try {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(SCHEMA_SQL);
    db.exec(SEED_SQL);
    fn(db);
  } finally {
    db.close();
  }
}

interface ReleaseRow {
  entity_type: string;
  entity_tmdb_id: number;
  title: string;
  size_bytes: number;
  languages: string;
}

function releasesOf(db: Database, type: string, tmdbId: number): ReleaseRow[] {
  return db
    .prepare(
      'SELECT entity_type, entity_tmdb_id, title, size_bytes, languages FROM test_releases WHERE entity_type = ? AND entity_tmdb_id = ? ORDER BY title'
    )
    .all(type, tmdbId) as unknown as ReleaseRow[];
}

Deno.test('updating test_entities.tmdb_id cascades to test_releases and preserves rows', () => {
  withSchemaDb((db) => {
    const before = releasesOf(db, 'movie', 100);
    assertEquals(before.length, 2);

    db.exec("UPDATE test_entities SET tmdb_id = 200 WHERE type = 'movie' AND tmdb_id = 100");

    assertEquals(releasesOf(db, 'movie', 100), []);
    const after = releasesOf(db, 'movie', 200);
    // Same rows, only the FK value moved: nothing dropped or rewritten.
    assertEquals(
      after.map((r) => ({ ...r, entity_tmdb_id: 100 })),
      before
    );
    // Unrelated entity and its release are untouched.
    assertEquals(releasesOf(db, 'series', 300).length, 1);
    const entity = db.prepare("SELECT tmdb_id, title FROM test_entities WHERE type = 'movie'").get() as {
      tmdb_id: number;
      title: string;
    };
    assertEquals(entity, { tmdb_id: 200, title: 'Cascade Movie' });
  });
});

Deno.test('deleting a test entity still cascades to its releases only', () => {
  withSchemaDb((db) => {
    db.exec("DELETE FROM test_entities WHERE type = 'movie' AND tmdb_id = 100");
    assertEquals(releasesOf(db, 'movie', 100), []);
    assertEquals(releasesOf(db, 'series', 300).length, 1);
  });
});

Deno.test('foreign key and uniqueness are still enforced after the cascade change', () => {
  withSchemaDb((db) => {
    assertThrows(
      () =>
        db.exec(
          "INSERT INTO test_releases (entity_type, entity_tmdb_id, title) VALUES ('movie', 999, 'Orphan.Release')"
        ),
      Error,
      'FOREIGN KEY constraint failed'
    );
    // Updating onto an existing (type, tmdb_id) pair still violates UNIQUE(type, tmdb_id):
    // seed a second movie, then try to move the first onto its id.
    db.exec("INSERT INTO test_entities (type, tmdb_id, title) VALUES ('movie', 200, 'Second Movie')");
    assertThrows(
      () => db.exec("UPDATE test_entities SET tmdb_id = 200 WHERE type = 'movie' AND tmdb_id = 100"),
      Error,
      'UNIQUE constraint failed'
    );
    assert(releasesOf(db, 'movie', 100).length === 2);
  });
});
