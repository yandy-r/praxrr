import { config } from '#config';
import { db } from './db.ts';
import type { DbStorageStats } from '#shared/maintenance/types.ts';

/** Tables the settings panel counts: the ones maintenance prunes. */
const REPORTED_TABLES = ['pcd_op_history', 'pcd_ops'] as const;

/** Skip VACUUM while less than this share of the file is free; a full rewrite would gain little. */
const VACUUM_MIN_FREE_RATIO = 0.1;

function pragmaNumber(name: 'page_count' | 'page_size' | 'freelist_count'): number {
  return Number(db.queryFirst<Record<string, number>>(`PRAGMA ${name}`)?.[name] ?? 0);
}

function walSizeBytes(): number {
  try {
    return Deno.statSync(`${config.paths.database}-wal`).size;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return 0;
    throw error;
  }
}

/** Database file plus write-ahead log. */
export function getTotalSizeBytes(): number {
  return pragmaNumber('page_count') * pragmaNumber('page_size') + walSizeBytes();
}

/** Current app database sizes. Row counts stand in for per-table bytes: our SQLite has no `dbstat`. */
export function getStorageStats(): DbStorageStats {
  const pageSize = pragmaNumber('page_size');
  return {
    databaseBytes: pragmaNumber('page_count') * pageSize,
    freeBytes: pragmaNumber('freelist_count') * pageSize,
    walBytes: walSizeBytes(),
    tables: REPORTED_TABLES.map((name) => ({
      name,
      rows: db.queryFirst<{ count: number }>(`SELECT COUNT(*) AS count FROM ${name}`)?.count ?? 0,
    })),
  };
}

/** Refresh planner statistics, then fold the write-ahead log into the database file and empty it. */
export function optimizeAndCheckpoint(): void {
  db.exec('PRAGMA optimize');
  checkpoint();
}

/** A busy checkpoint (another process is reading) is not an error; the next run catches up. */
function checkpoint(): void {
  db.query('PRAGMA wal_checkpoint(TRUNCATE)');
}

/**
 * Rewrite the database file to return free pages to disk. Blocks this process while it runs and
 * needs free disk space of up to twice the file size. Returns false when there is too little to gain.
 */
export function vacuumIfWorthwhile(): boolean {
  if (pragmaNumber('freelist_count') < pragmaNumber('page_count') * VACUUM_MIN_FREE_RATIO) return false;
  db.exec('VACUUM');
  // VACUUM writes the whole new file through the WAL, so empty it again.
  checkpoint();
  return true;
}
