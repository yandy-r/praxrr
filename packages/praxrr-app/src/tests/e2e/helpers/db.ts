/**
 * Direct SQLite access to praxrr.db for verifying state in tests.
 * Uses better-sqlite3 (synchronous) so assertions are straightforward.
 */
import Database from 'better-sqlite3';
import { DB_PATH } from '../env';

interface DatabaseInstance {
  id: number;
  uuid: string;
  name: string;
  repository_url: string;
  conflict_strategy: string | null;
  enabled: number;
}

/** Open a read-only connection to the app database */
function openDb(): Database.Database {
  return new Database(DB_PATH, { readonly: true });
}

/** Find a database instance by name */
export function getDatabaseByName(name: string): DatabaseInstance | undefined {
  const db = openDb();
  try {
    return db.prepare('SELECT * FROM database_instances WHERE name = ?').get(name) as DatabaseInstance | undefined;
  } finally {
    db.close();
  }
}
