/**
 * PCD Type Generator
 *
 * Generates TypeScript types from the PCD schema SQL.
 * Uses SQLite introspection to ensure types match the actual schema.
 *
 * Usage:
 *   deno task generate:pcd-types                    # Uses local schema by default
 *   deno task generate:pcd-types --version=v2       # Uses specific schema ref for --remote
 *   deno task generate:pcd-types --local=/path/to/schema.sql  # Uses local file
 */

import { Database } from '@jsr/db__sqlite';
import { parseArgs, printHelp } from './generate-pcd-types/cli.ts';
import { DEFAULT_LOCAL_SCHEMA_PATH, OUTPUT_DIR, OUTPUT_PATH } from './generate-pcd-types/config.ts';
import { introspectDatabase } from './generate-pcd-types/introspect.ts';
import { fetchSchemaFromGitHub, loadSchemaFromFile } from './generate-pcd-types/schema-source.ts';
import { generateTypesFile } from './generate-pcd-types/types-file.ts';

async function main(): Promise<void> {
  const args = parseArgs();

  if (args.help) {
    printHelp();
    Deno.exit(0);
  }

  try {
    // Load schema
    let schemaSql: string;
    let sourceVersion = args.version;
    const localPath = args.localPath ?? DEFAULT_LOCAL_SCHEMA_PATH;

    const shouldFetchRemote = args.remote && args.localPath === undefined;

    if (shouldFetchRemote) {
      schemaSql = await fetchSchemaFromGitHub(args.version);
    } else {
      schemaSql = await loadSchemaFromFile(localPath);
      sourceVersion = 'local';
    }

    console.log(`Schema loaded (${schemaSql.length} bytes)`);

    // Create in-memory database and run schema
    console.log('Creating database and applying schema...');
    const db = new Database(':memory:');

    try {
      db.exec(schemaSql);
    } catch (error) {
      console.error('Failed to execute schema SQL:', error);
      Deno.exit(1);
    }

    // Introspect database
    console.log('Introspecting database structure...');
    const tables = introspectDatabase(db);
    console.log(`Found ${tables.length} tables`);

    // Generate types
    console.log('Generating TypeScript types...');
    const typesContent = generateTypesFile(tables, sourceVersion);

    // Ensure output directory exists
    await Deno.mkdir(OUTPUT_DIR, { recursive: true });

    // Write output
    await Deno.writeTextFile(OUTPUT_PATH, typesContent);
    console.log(`\nTypes written to: ${OUTPUT_PATH}`);

    // Summary
    console.log('\nGenerated types for:');
    for (const table of tables) {
      console.log(`  - ${table.name} (${table.columns.length} columns)`);
    }

    db.close();
  } catch (error) {
    console.error('Error:', error);
    Deno.exit(1);
  }
}

main();
