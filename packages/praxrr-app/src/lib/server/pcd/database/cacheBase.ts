/**
 * PCD Cache base - in-memory SQLite lifecycle, SQL helper functions and query/validation API.
 * Extended by `PCDCache` in `./cache.ts`, which adds the `build()` / `buildReadOnly()` replay paths.
 */

import { Database, type Statement } from '@jsr/db__sqlite';
import { Kysely } from 'kysely';
import { DenoSqlite3Dialect } from '@soapbox/kysely-deno-sqlite';
import type { PCDDatabase } from '#shared/pcd/types.ts';
import type { ValidationResult } from '../core/types.ts';

/** Profile tables whose rows Arr sync selections reference by name. */
export type SelectableProfileTable = 'quality_profiles' | 'delay_profiles';

const SELECTABLE_PROFILE_TABLES: readonly SelectableProfileTable[] = ['quality_profiles', 'delay_profiles'];

interface ProfileOriginTracker {
  /** Prepared once the schema layer has created the table. */
  newRows: Statement | null;
  lastId: number;
  opIdByRowId: Map<number, number>;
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
  private readonly profileOrigins = new Map<SelectableProfileTable, ProfileOriginTracker>(
    SELECTABLE_PROFILE_TABLES.map((table) => [table, { newRows: null, lastId: 0, opIdByRowId: new Map() }])
  );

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
   * Attribute profile rows inserted since the last call to the op that just ran (`null` for file
   * ops). The creating op outlives renames, so it identifies a profile across rebuilds. An op that
   * inserts several profiles cannot tell them apart, so those rows get no origin.
   */
  protected recordProfileOrigins(opId: number | null): void {
    for (const [table, tracker] of this.profileOrigins) {
      if (!tracker.newRows) {
        if (!this.hasTable(table)) continue;
        tracker.newRows = this.db!.prepare(`SELECT id FROM ${table} WHERE id > ? ORDER BY id`);
      }
      const rows = tracker.newRows.all(tracker.lastId) as { id: number }[];
      if (rows.length === 0) continue;
      tracker.lastId = rows[rows.length - 1].id;
      if (opId !== null && rows.length === 1) tracker.opIdByRowId.set(rows[0].id, opId);
    }
  }

  private hasTable(table: string): boolean {
    return (
      this.db!.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
      undefined
    );
  }

  /** Every profile name in `table`, mapped to the id of the op that created it (`null` if unknown). */
  getProfileOrigins(table: SelectableProfileTable): Map<string, number | null> {
    const { opIdByRowId } = this.profileOrigins.get(table)!;
    const rows = this.query<{ id: number; name: string }>(`SELECT id, name FROM ${table}`);
    return new Map(rows.map((row) => [row.name, opIdByRowId.get(row.id) ?? null]));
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
