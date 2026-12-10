/**
 * CLI argument parsing and help output for the PCD type generator.
 */

import { DEFAULT_VERSION, OUTPUT_PATH } from './config.ts';

export interface CliArgs {
  version: string;
  localPath?: string;
  remote: boolean;
  help: boolean;
}

export function parseArgs(): CliArgs {
  const args: CliArgs = {
    version: DEFAULT_VERSION,
    remote: false,
    help: false,
  };

  for (const arg of Deno.args) {
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg.startsWith('--version=')) {
      args.version = arg.slice('--version='.length);
    } else if (arg.startsWith('--local=')) {
      args.localPath = arg.slice('--local='.length);
    } else if (arg === '--remote') {
      args.remote = true;
    } else if (arg === '--remote=true') {
      args.remote = true;
    } else if (arg === '--remote=false') {
      args.remote = false;
    }
  }

  return args;
}

export function printHelp(): void {
  console.log(`
PCD Type Generator

Generates TypeScript types from the PCD schema SQL.

USAGE:
  deno task generate:pcd-types [OPTIONS]

OPTIONS:
  --version=<ref>    Use specific schema tag/branch (default: ${DEFAULT_VERSION})
  --local=<path>     Use local schema file instead of fetching from GitHub
  --remote           Force remote GitHub fetch (default: local-first)
  --help, -h         Show this help message

EXAMPLES:
  deno task generate:pcd-types                      # Use local schema (packages/praxrr-schema/ops/0.schema.sql)
  deno task generate:pcd-types --version=dev        # Use local schema (ref is used only for --remote)
  deno task generate:pcd-types --local=./schema.sql # Use explicit local file
  deno task generate:pcd-types --remote             # Fetch version ${DEFAULT_VERSION}
  deno task generate:pcd-types --remote --version=v2 # Fetch version v2

OUTPUT:
  ${OUTPUT_PATH}

AUTHENTICATION:
  For private schema repositories, set one of:
  PRAXRR_SCHEMA_TOKEN, GITHUB_TOKEN, or GH_TOKEN
  Optional ref override:
  PRAXRR_SCHEMA_REF (used as default for --remote when --version is not provided)
`);
}
