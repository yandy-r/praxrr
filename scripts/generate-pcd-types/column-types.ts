/**
 * Column type mapping and per-table interface rendering for the PCD type generator.
 */

import { COLUMN_TYPE_OVERRIDES } from './config.ts';
import type { CheckConstraint, ColumnInfo, TableInfo } from './introspect.ts';

/**
 * Check if a column name matches boolean naming patterns
 */
export function isBooleanColumn(columnName: string, columnType: string): boolean {
  // Must be INTEGER type
  if (!columnType.toUpperCase().includes('INT')) {
    return false;
  }

  const name = columnName.toLowerCase();

  // Prefix patterns
  const booleanPrefixes = ['is_', 'has_', 'bypass_', 'enable_', 'include_', 'except_', 'replace_'];
  if (booleanPrefixes.some((prefix) => name.startsWith(prefix))) {
    return true;
  }

  // Suffix patterns
  const booleanSuffixes = ['_allowed', '_enabled'];
  if (booleanSuffixes.some((suffix) => name.endsWith(suffix))) {
    return true;
  }

  // Exact matches
  const booleanExactNames = ['negate', 'required', 'enabled', 'allowed', 'rename', 'should_match', 'upgrades_allowed'];
  if (booleanExactNames.includes(name)) {
    return true;
  }

  return false;
}

/**
 * Map SQLite types to TypeScript types
 */
export function sqliteTypeToTs(sqliteType: string, nullable: boolean): string {
  const type = sqliteType.toUpperCase();

  let tsType: string;

  if (type.includes('INT')) {
    tsType = 'number';
  } else if (type.includes('CHAR') || type.includes('TEXT') || type.includes('CLOB')) {
    tsType = 'string';
  } else if (type.includes('REAL') || type.includes('FLOA') || type.includes('DOUB')) {
    tsType = 'number';
  } else if (type.includes('BLOB')) {
    tsType = 'Uint8Array';
  } else if (type === '' || type === 'NUMERIC') {
    // SQLite allows untyped columns
    tsType = 'unknown';
  } else {
    // Default to string for VARCHAR, etc.
    tsType = 'string';
  }

  return nullable ? `${tsType} | null` : tsType;
}

/**
 * Get the semantic TypeScript type for a column
 * Priority: 1) Manual overrides, 2) CHECK constraints, 3) Boolean patterns, 4) SQLite type
 */
export function getSemanticType(
  tableName: string,
  column: ColumnInfo,
  checkConstraints: CheckConstraint[],
  nullable: boolean
): string {
  // 1. Check for manual type override (for columns that store numbers but need string types)
  const overrideKey = `${tableName}.${column.name}`;
  const override = COLUMN_TYPE_OVERRIDES[overrideKey];
  if (override) {
    return nullable ? `(${override}) | null` : override;
  }

  // 2. Check if this column has a CHECK IN constraint (union type)
  const constraint = checkConstraints.find((c) => c.column === column.name);
  if (constraint && constraint.values.length > 0) {
    const unionType = constraint.values.map((v) => `'${v}'`).join(' | ');
    return nullable ? `(${unionType}) | null` : unionType;
  }

  // 3. Check if this is a boolean column based on naming patterns
  if (isBooleanColumn(column.name, column.type)) {
    return nullable ? 'boolean | null' : 'boolean';
  }

  // 4. Fall back to standard SQLite type mapping
  return sqliteTypeToTs(column.type, nullable);
}

/**
 * Convert snake_case to PascalCase
 */
export function toPascalCase(str: string): string {
  return str
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('');
}

/**
 * Check if a column has a default value or is auto-generated
 */
export function isGenerated(column: ColumnInfo): boolean {
  // Primary key with INTEGER (autoincrement in SQLite)
  if (column.pk === 1 && column.type.toUpperCase().includes('INTEGER')) {
    return true;
  }

  // Has a default value
  if (column.dflt_value !== null) {
    return true;
  }

  return false;
}

/**
 * Check if a column is actually nullable
 * Primary key INTEGER columns are never nullable in practice
 */
export function isNullable(column: ColumnInfo): boolean {
  // Primary key INTEGER columns are autoincrement and never null
  if (column.pk === 1 && column.type.toUpperCase().includes('INTEGER')) {
    return false;
  }

  return column.notnull === 0;
}

/**
 * Generate TypeScript interface for a table
 */
export function generateTableInterface(table: TableInfo): string {
  const interfaceName = `${toPascalCase(table.name)}Table`;
  const lines: string[] = [];

  lines.push(`export interface ${interfaceName} {`);

  for (const column of table.columns) {
    const nullable = isNullable(column);
    const tsType = sqliteTypeToTs(column.type, nullable);
    const generated = isGenerated(column);

    if (generated) {
      // Wrap in Generated<T> for auto-generated columns
      const baseType = nullable ? tsType.replace(' | null', '') : tsType;
      lines.push(`  ${column.name}: Generated<${baseType}>${nullable ? ' | null' : ''};`);
    } else {
      lines.push(`  ${column.name}: ${tsType};`);
    }
  }

  lines.push('}');

  return lines.join('\n');
}

/**
 * Generate the database interface that maps table names to interfaces
 */
export function generateDatabaseInterface(tables: TableInfo[]): string {
  const lines: string[] = [];

  lines.push('export interface PCDDatabase {');

  for (const table of tables) {
    const interfaceName = `${toPascalCase(table.name)}Table`;
    lines.push(`  ${table.name}: ${interfaceName};`);
  }

  lines.push('}');

  return lines.join('\n');
}

/**
 * Generate row types (non-Generated versions for query results)
 * Uses semantic types: booleans as boolean, CHECK IN as union types
 */
export function generateRowType(table: TableInfo): string {
  const rowTypeName = `${toPascalCase(table.name)}Row`;
  const lines: string[] = [];

  lines.push(`export interface ${rowTypeName} {`);

  for (const column of table.columns) {
    const nullable = isNullable(column);
    const tsType = getSemanticType(table.name, column, table.checkConstraints, nullable);
    lines.push(`  ${column.name}: ${tsType};`);
  }

  lines.push('}');

  return lines.join('\n');
}
