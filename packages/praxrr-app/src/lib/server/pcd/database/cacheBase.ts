/**
 * PCD Cache base - in-memory SQLite lifecycle, SQL helper functions and query/validation API.
 * Extended by `PCDCache` in `./cache.ts`, which adds the `build()` / `buildReadOnly()` replay paths.
 */

import { Database, type Statement } from '@jsr/db__sqlite';
import { Kysely } from 'kysely';
import { DenoSqlite3Dialect } from '@soapbox/kysely-deno-sqlite';
import type { PCDDatabase } from '#shared/pcd/types.ts';
import type { ValidationResult } from '../core/types.ts';

/** Tables whose rows Arr sync selections reference by name. */
export const SELECTABLE_PROFILE_TABLES = [
  'quality_profiles',
  'delay_profiles',
  'lidarr_metadata_profiles',
  'radarr_naming',
  'sonarr_naming',
  'lidarr_naming',
  'radarr_media_settings',
  'sonarr_media_settings',
  'lidarr_media_settings',
  'radarr_quality_definitions',
  'sonarr_quality_definitions',
  'lidarr_quality_definitions',
] as const;

export type SelectableProfileTable = (typeof SELECTABLE_PROFILE_TABLES)[number];

/** Temp table the origin triggers write each inserted or deleted row of a selectable table to. */
const ORIGIN_EVENTS_TABLE = 'praxrr_profile_origin_events';

interface OriginEvent {
  tbl: SelectableProfileTable;
  rid: number;
  name: string;
  kind: 'insert' | 'delete';
}

/**
 * PCDCacheBase - Manages the in-memory compiled database lifecycle for a single PCD
 */
export abstract class PCDCacheBase {
  protected db: Database | null = null;
  protected kysely: Kysely<PCDDatabase> | null = null;
  protected pcdPath: string;
  protected databaseInstanceId: number;
  protected built = false;
  /** Per table: the op that created each row, by rowid (rows without a known origin are absent). */
  private profileOrigins = new Map<SelectableProfileTable, Map<number, number>>();
  /** Tables whose origin triggers are not installed yet (the schema op has not created them). */
  private untrackedTables = new Set<SelectableProfileTable>();
  private originEvents: Statement | null = null;

  constructor(pcdPath: string, databaseInstanceId: number) {
    this.pcdPath = pcdPath;
    this.databaseInstanceId = databaseInstanceId;
  }

  /**
   * Create the in-memory SQLite database + Kysely query builder and register the SQL helper
   * functions. Shared bootstrap for `build()` and `buildReadOnly()` — purely setup, no writes,
   * no guard/history logic. Enables int64 mode to properly handle large integers (e.g., file
   * sizes in bytes) and foreign key enforcement.
   */
  protected bootstrap(): void {
    this.db = new Database(':memory:', { int64: true });
    this.db.exec('PRAGMA foreign_keys = ON');
    this.kysely = new Kysely<PCDDatabase>({
      dialect: new DenoSqlite3Dialect({
        database: this.db,
      }),
    });
    this.registerHelperFunctions();
    this.profileOrigins = new Map(SELECTABLE_PROFILE_TABLES.map((table) => [table, new Map()]));
    this.untrackedTables = new Set(SELECTABLE_PROFILE_TABLES);
    this.originEvents = null;
    this.db.exec(
      `CREATE TEMP TABLE ${ORIGIN_EVENTS_TABLE} (tbl TEXT NOT NULL, rid INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL)`
    );
  }

  /**
   * Register SQL helper functions (qp, cf, dp, mp, tag)
   * Kept for backward compatibility with existing PCD SQL rows that still rely on them.
   */
  private registerHelperFunctions(): void {
    if (!this.db) return;

    // qp(name) - Quality profile lookup by name
    this.db.function('qp', (name: string) => {
      const result = this.db!.prepare('SELECT id FROM quality_profiles WHERE name = ?').get(name) as
        { id: number } | undefined;
      if (!result) {
        throw new Error(`Quality profile not found: ${name}`);
      }
      return result.id;
    });

    // cf(name) - Custom format lookup by name
    this.db.function('cf', (name: string) => {
      const result = this.db!.prepare('SELECT id FROM custom_formats WHERE name = ?').get(name) as
        { id: number } | undefined;
      if (!result) {
        throw new Error(`Custom format not found: ${name}`);
      }
      return result.id;
    });

    // dp(name) - Delay profile lookup by name
    this.db.function('dp', (name: string) => {
      const result = this.db!.prepare('SELECT id FROM delay_profiles WHERE name = ?').get(name) as
        { id: number } | undefined;
      if (!result) {
        throw new Error(`Delay profile not found: ${name}`);
      }
      return result.id;
    });

    // mp(name) - Lidarr metadata profile lookup by name
    this.db.function('mp', (name: string) => {
      const result = this.db!.prepare('SELECT id FROM lidarr_metadata_profiles WHERE name = ?').get(name) as
        { id: number } | undefined;
      if (!result) {
        throw new Error(`Lidarr metadata profile not found: ${name}`);
      }
      return result.id;
    });

    // tag(name) - Tag lookup by name (throws if not found)
    this.db.function('tag', (name: string) => {
      const result = this.db!.prepare('SELECT id FROM tags WHERE name = ?').get(name) as { id: number } | undefined;
      if (!result) {
        throw new Error(`Tag not found: ${name}`);
      }
      return result.id;
    });
  }

  /**
   * Attribute the profile rows the op that just ran inserted (`opId`, `null` for file ops) to the op
   * that created their profile. The creating op outlives renames, so it identifies a profile across
   * rebuilds. A row inserted for a profile that already has rows (a quality definitions entry), or
   * one re-inserted under a name the same op deleted (an update that rewrites its rows), keeps that
   * profile's origin. So does a single profile inserted by an op that removed a single profile
   * entirely: an update that renames by rewriting its rows (quality definitions). Otherwise the op
   * is the origin, unless it created several profiles: those cannot be told apart, so they get no
   * origin.
   */
  protected recordProfileOrigins(opId: number | null): void {
    this.installOriginTriggers();
    if (!this.originEvents) return;
    const events = (this.originEvents.all() as unknown as OriginEvent[]).map((event) => ({
      ...event,
      rid: Number(event.rid),
    }));
    if (events.length === 0) return;
    this.db!.exec(`DELETE FROM ${ORIGIN_EVENTS_TABLE}`);

    for (const table of new Set(events.map((event) => event.tbl))) {
      const origins = this.profileOrigins.get(table)!;
      const tableEvents = events.filter((event) => event.tbl === table);

      const deletedOrigins = new Map<string, number>();
      for (const { rid, name, kind } of tableEvents) {
        if (kind !== 'delete') continue;
        const origin = origins.get(rid);
        if (origin !== undefined && !deletedOrigins.has(name)) deletedOrigins.set(name, origin);
        origins.delete(rid);
      }

      const inserted = new Map<string, number[]>();
      for (const { rid, name, kind } of tableEvents) {
        if (kind === 'insert') inserted.set(name, [...(inserted.get(name) ?? []), rid]);
      }
      const removed = [...deletedOrigins].filter(
        ([name]) => !inserted.has(name) && this.rowIdsOf(table, name).length === 0
      );
      const renamedFrom = inserted.size === 1 && removed.length === 1 ? removed[0][1] : undefined;
      for (const [name, rowIds] of inserted) {
        const newRowIds = new Set(rowIds);
        const existing = this.rowIdsOf(table, name).find((id) => !newRowIds.has(id));
        const origin =
          existing !== undefined
            ? origins.get(existing)
            : (deletedOrigins.get(name) ?? renamedFrom ?? (opId !== null && inserted.size === 1 ? opId : undefined));
        for (const rowId of rowIds) {
          if (origin === undefined) origins.delete(rowId);
          else origins.set(rowId, origin);
        }
      }
    }
  }

  private rowIdsOf(table: SelectableProfileTable, name: string): number[] {
    const rows = this.db!.prepare(`SELECT rowid AS id FROM ${table} WHERE name = ? ORDER BY rowid`).all(name) as {
      id: number | bigint;
    }[];
    return rows.map((row) => Number(row.id));
  }

  /** Install the insert and delete triggers of every selectable table the schema has created by now. */
  private installOriginTriggers(): void {
    if (this.untrackedTables.size === 0) return;
    for (const table of [...this.untrackedTables]) {
      if (!this.hasTable(table)) continue;
      // TEMP triggers live only on this connection; the compiled schema itself stays untouched.
      this.db!.exec(`
        CREATE TEMP TRIGGER ${table}_origin_insert AFTER INSERT ON main.${table} BEGIN
          INSERT INTO ${ORIGIN_EVENTS_TABLE} (tbl, rid, name, kind) VALUES ('${table}', NEW.rowid, NEW.name, 'insert');
        END;
        CREATE TEMP TRIGGER ${table}_origin_delete AFTER DELETE ON main.${table} BEGIN
          INSERT INTO ${ORIGIN_EVENTS_TABLE} (tbl, rid, name, kind) VALUES ('${table}', OLD.rowid, OLD.name, 'delete');
        END;
      `);
      this.untrackedTables.delete(table);
      // Rows the op inserted before the trigger existed (the op that created the table) are read directly.
      this.db!.exec(
        `INSERT INTO ${ORIGIN_EVENTS_TABLE} (tbl, rid, name, kind) SELECT '${table}', rowid, name, 'insert' FROM main.${table}`
      );
    }
    this.originEvents ??= this.db!.prepare(`SELECT tbl, rid, name, kind FROM ${ORIGIN_EVENTS_TABLE} ORDER BY rowid`);
  }

  private hasTable(table: string): boolean {
    return (
      this.db!.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
      undefined
    );
  }

  /** Every profile name in `table`, mapped to the id of the op that created it (`null` if unknown). */
  getProfileOrigins(table: SelectableProfileTable): Map<string, number | null> {
    const origins = this.profileOrigins.get(table)!;
    const rows = this.query<{ id: number; name: string }>(`SELECT rowid AS id, name FROM ${table} ORDER BY rowid`);
    const result = new Map<string, number | null>();
    for (const row of rows) {
      if (!result.has(row.name)) result.set(row.name, origins.get(Number(row.id)) ?? null);
    }
    return result;
  }

  /**
   * Check if cache is built and ready
   */
  isBuilt(): boolean {
    return this.built && this.db !== null;
  }

  /**
   * Access the underlying SQLite database instance.
   * Prefer this over private field casts.
   */
  getRawDb(): Database | null {
    return this.db;
  }

  /**
   * Close the database connection
   */
  close(): void {
    if (this.kysely) {
      this.kysely.destroy();
      this.kysely = null;
    }
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.built = false;
  }

  /**
   * Get the Kysely query builder
   * Use this for type-safe queries
   */
  get kb(): Kysely<PCDDatabase> {
    if (!this.kysely) {
      throw new Error('Cache not built');
    }
    return this.kysely;
  }

  /**
   * Execute a raw SQL query and return all rows
   * Use this in your query functions in pcd/queries/*.ts
   */
  query<T = unknown>(sql: string, ...params: (string | number | null | boolean | Uint8Array)[]): T[] {
    if (!this.isBuilt()) {
      throw new Error('Cache not built');
    }

    return this.db!.prepare(sql).all(...params) as T[];
  }

  /**
   * Execute a raw SQL query and return a single row
   * Use this in your query functions in pcd/queries/*.ts
   */
  queryOne<T = unknown>(sql: string, ...params: (string | number | null | boolean | Uint8Array)[]): T | undefined {
    if (!this.isBuilt()) {
      throw new Error('Cache not built');
    }

    return this.db!.prepare(sql).get(...params) as T | undefined;
  }

  /**
   * Validate SQL statements by doing a dry-run in a transaction
   * Returns a ValidationResult with valid=true when all statements are safe,
   * otherwise valid=false with a normalized error message.
   *
   * This is a safety check before writing operations to files.
   * It catches FK violations, constraint errors, etc.
   */
  validateSql(sqlStatements: string[]): ValidationResult {
    if (!this.isBuilt()) {
      return { valid: false, error: 'Cache not built' };
    }

    try {
      // Start a savepoint (nested transaction)
      this.db!.exec('SAVEPOINT validation_check');

      try {
        // Try to execute each statement
        for (const sql of sqlStatements) {
          this.db!.exec(sql);
        }

        // All statements executed successfully
        return { valid: true };
      } finally {
        // Always rollback - this is just a validation check
        this.db!.exec('ROLLBACK TO SAVEPOINT validation_check');
        this.db!.exec('RELEASE SAVEPOINT validation_check');
      }
    } catch (error) {
      const errorStr = String(error);

      // Common SQLite constraint errors
      if (errorStr.includes('FOREIGN KEY constraint failed')) {
        return {
          valid: false,
          error: `Foreign key constraint failed - referenced entity does not exist. ${errorStr}`,
        };
      }
      if (errorStr.includes('UNIQUE constraint failed')) {
        return {
          valid: false,
          error: `Unique constraint failed - duplicate entry. ${errorStr}`,
        };
      }
      if (errorStr.includes('NOT NULL constraint failed')) {
        return {
          valid: false,
          error: `Required field is missing. ${errorStr}`,
        };
      }
      if (errorStr.includes('CHECK constraint failed')) {
        return {
          valid: false,
          error: `Value validation failed. ${errorStr}`,
        };
      }

      return {
        valid: false,
        error: `Database validation failed: ${errorStr}`,
      };
    }
  }
}
