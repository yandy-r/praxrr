/** Bounds for the `db.maintenance` retention window; mirrored by the settings table CHECK. */
export const DB_MAINTENANCE_RETENTION_DAYS = { min: 1, max: 365 } as const;

/**
 * - `disabled`: VACUUM is turned off in settings
 * - `not_needed`: too little free space in the file to be worth rewriting it
 * - `completed`: the file was rewritten
 */
export type DbVacuumOutcome = 'disabled' | 'not_needed' | 'completed';

/** Stored outcome of the last `db.maintenance` run. Counts cover work committed before a failure. */
export interface DbMaintenanceRunResult {
  readonly status: 'success' | 'failure';
  readonly finishedAt: string;
  readonly durationMs: number;
  readonly historyRowsDeleted: number;
  readonly opsDeleted: number;
  /** Stale parser parse and pattern-match cache rows evicted; absent on runs recorded before this field existed. */
  readonly parserCacheRowsDeleted?: number;
  /** Null when the run failed before it got to VACUUM. */
  readonly vacuum: DbVacuumOutcome | null;
  /** Database file plus write-ahead log. */
  readonly sizeBytesBefore: number;
  readonly sizeBytesAfter: number;
}

export interface DbStorageStats {
  readonly databaseBytes: number;
  /** Free pages inside the database file. SQLite reuses them; only VACUUM returns them to disk. */
  readonly freeBytes: number;
  readonly walBytes: number;
  readonly tables: readonly { readonly name: string; readonly rows: number }[];
}
