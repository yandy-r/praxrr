export const DEFAULT_VERSION = '2.0.0-go.1';
export const DEFAULT_TIMEOUT_MS = 30_000;

export const PLATFORMS = {
  'linux-x64': { app: 'praxrr', parser: 'praxrr-parser', magic: 'elf' },
  'linux-arm64': { app: 'praxrr', parser: 'praxrr-parser', magic: 'elf' },
  'macos-x64': { app: 'praxrr', parser: 'praxrr-parser', magic: 'macho' },
  'macos-arm64': { app: 'praxrr', parser: 'praxrr-parser', magic: 'macho' },
  'windows-x64': {
    app: 'praxrr.exe',
    parser: 'praxrr-parser.exe',
    magic: 'pe',
  },
} as const;

export type Platform = keyof typeof PLATFORMS;

export interface Options {
  directory: string;
  archive: string;
  checksumFile: string;
  platform: Platform;
  expectedVersion: string;
  native: boolean;
  adjacent: boolean;
  timeoutMs: number;
}

export const USAGE = `Validate and smoke a Praxrr standalone release archive.

Usage:
  deno run -A scripts/smoke-parser-release.ts --directory DIR --archive FILE \\
    --checksum-file FILE --platform PLATFORM [options]

Options:
  --directory DIR          Extracted archive root (required)
  --archive FILE           Original .tar.gz or .zip archive (required)
  --checksum-file FILE     sha256sum-compatible checksum sidecar (required)
  --platform VALUE         linux-x64, linux-arm64, macos-x64, macos-arm64, windows-x64
  --expected-version VALUE Parser behavior version (default: ${DEFAULT_VERSION})
  --native VALUE           Run binaries on this host: true or false (default: true)
  --adjacent VALUE         Run the adjacent app lifecycle and HTTP smoke: true or false (default: true)
  --timeout-ms VALUE       Per-phase deadline (default: ${DEFAULT_TIMEOUT_MS})
  --help                   Show this help
`;

export function fail(message: string): never {
  throw new Error(message);
}

export function optionValue(args: readonly string[], index: number, name: string): [string, number] {
  const equals = args[index].indexOf('=');
  if (equals >= 0) return [args[index].slice(equals + 1), index];
  const value = args[index + 1];
  if (!value || value.startsWith('--')) fail(`${name} requires a value`);
  return [value, index + 1];
}

export function parseBoolean(value: string, name: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fail(`${name} must be true or false`);
}

export function isPlatform(value: string): value is Platform {
  return Object.hasOwn(PLATFORMS, value);
}

export function parseOptions(args: readonly string[]): Options {
  let directory = '';
  let archive = '';
  let checksumFile = '';
  let platform: Platform | undefined;
  let expectedVersion = Deno.env.get('PARSER_BEHAVIOR_VERSION') ?? DEFAULT_VERSION;
  let native = true;
  let adjacent = true;
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--help') {
      console.log(USAGE);
      Deno.exit(0);
    }
    const name = argument.split('=', 1)[0];
    if (
      ![
        '--directory',
        '--archive',
        '--checksum-file',
        '--platform',
        '--expected-version',
        '--native',
        '--adjacent',
        '--timeout-ms',
      ].includes(name)
    ) {
      fail(`unknown argument: ${argument}`);
    }
    const [value, nextIndex] = optionValue(args, index, name);
    index = nextIndex;
    if (name === '--directory') directory = value;
    if (name === '--archive') archive = value;
    if (name === '--checksum-file') checksumFile = value;
    if (name === '--platform') {
      if (!isPlatform(value)) fail(`unsupported platform: ${value}`);
      platform = value;
    }
    if (name === '--expected-version') expectedVersion = value;
    if (name === '--native') native = parseBoolean(value, name);
    if (name === '--adjacent') adjacent = parseBoolean(value, name);
    if (name === '--timeout-ms') {
      timeoutMs = Number(value);
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 120_000) {
        fail('--timeout-ms must be an integer from 1000 through 120000');
      }
    }
  }
  if (!directory) fail('--directory is required');
  if (!archive) fail('--archive is required');
  if (!checksumFile) fail('--checksum-file is required');
  if (!platform) fail('--platform is required');
  if (!expectedVersion.trim()) fail('--expected-version cannot be empty');
  return {
    directory,
    archive,
    checksumFile,
    platform,
    expectedVersion,
    native,
    adjacent,
    timeoutMs,
  };
}
