/**
 * SQLite schema introspection for the PCD type generator.
 */

import type { Database } from '@jsr/db__sqlite';

export interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

export interface ForeignKeyInfo {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
}

export interface CheckConstraint {
  column: string;
  values: string[];
}

export interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
  checkConstraints: CheckConstraint[];
  createSql: string;
}

/**
 * Parse CHECK constraints from CREATE TABLE SQL to extract enum values
 * Looks for patterns like: CHECK (column IN ('val1', 'val2', 'val3'))
 */
export function parseCheckConstraints(createSql: string): CheckConstraint[] {
  const constraints: CheckConstraint[] = [];

  // Match CHECK (column_name IN ('val1', 'val2', ...)) patterns
  // Handles both quoted strings and unquoted identifiers
  const checkPattern = /CHECK\s*\(\s*(\w+)\s+IN\s*\(\s*([^)]+)\s*\)\s*\)/gi;

  let match;
  while ((match = checkPattern.exec(createSql)) !== null) {
    const column = match[1];
    const valuesStr = match[2];

    // Extract individual values (handles 'quoted' and unquoted)
    const values: string[] = [];
    const valuePattern = /'([^']+)'/g;
    let valueMatch;
    while ((valueMatch = valuePattern.exec(valuesStr)) !== null) {
      values.push(valueMatch[1]);
    }

    if (values.length > 0) {
      constraints.push({ column, values });
    }
  }

  return constraints;
}

export function introspectDatabase(db: Database): TableInfo[] {
  // Get all table names and their CREATE statements
  const tables = db
    .prepare(
      `SELECT name, sql FROM sqlite_master
       WHERE type='table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    )
    .all() as { name: string; sql: string }[];

  const tableInfos: TableInfo[] = [];

  for (const { name, sql } of tables) {
    // Get column info
    const columns = db.prepare(`PRAGMA table_info('${name}')`).all() as ColumnInfo[];

    // Get foreign key info
    const foreignKeys = db.prepare(`PRAGMA foreign_key_list('${name}')`).all() as ForeignKeyInfo[];

    // Parse CHECK constraints from CREATE TABLE SQL
    const checkConstraints = parseCheckConstraints(sql || '');

    tableInfos.push({ name, columns, foreignKeys, checkConstraints, createSql: sql || '' });
  }

  return tableInfos;
}
