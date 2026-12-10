import { PLATFORMS, fail, type Options, type Platform } from './options.ts';

export function basename(path: string): string {
  return path.replaceAll('\\', '/').split('/').at(-1) ?? '';
}

export function join(directory: string, name: string): string {
  const separator = directory.includes('\\') && !directory.includes('/') ? '\\' : '/';
  return `${directory.replace(/[\\/]$/, '')}${separator}${name}`;
}

export async function sha256(path: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await Deno.readFile(path));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function expectedChecksum(path: string, archiveName: string): Promise<string> {
  for (const line of (await Deno.readTextFile(path)).split(/\r?\n/)) {
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match && match[2] === archiveName) return match[1].toLowerCase();
  }
  return fail(`checksum file does not contain an exact entry for ${archiveName}`);
}

export async function validateMagic(path: string, kind: (typeof PLATFORMS)[Platform]['magic']): Promise<void> {
  const file = await Deno.open(path, { read: true });
  try {
    const bytes = new Uint8Array(4);
    if ((await file.read(bytes)) !== bytes.length) {
      fail(`${path} is too short to be an executable`);
    }
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (kind === 'elf' && hex !== '7f454c46') {
      fail(`${path} is not an ELF executable`);
    }
    if (kind === 'pe' && !hex.startsWith('4d5a')) {
      fail(`${path} is not a PE executable`);
    }
    if (kind === 'macho' && !['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca'].includes(hex)) {
      fail(`${path} is not a Mach-O executable`);
    }
  } finally {
    file.close();
  }
}

export async function validateLayout(options: Options): Promise<{ app: string; parser: string; digest: string }> {
  const archiveName = basename(options.archive);
  const expectedExtension = options.platform === 'windows-x64' ? '.zip' : '.tar.gz';
  if (!archiveName.endsWith(`-${options.platform}${expectedExtension}`)) {
    fail(`archive name does not end in -${options.platform}${expectedExtension}: ${archiveName}`);
  }
  const digest = await sha256(options.archive);
  const expected = await expectedChecksum(options.checksumFile, archiveName);
  if (digest !== expected) {
    fail(`archive SHA-256 mismatch: got ${digest}, expected ${expected}`);
  }

  const expectedFiles = PLATFORMS[options.platform];
  const directory = await Deno.realPath(options.directory);
  const app = join(directory, expectedFiles.app);
  const parser = join(directory, expectedFiles.parser);
  // The adapter-node build embeds its client assets in the app binary.
  for (const path of [app, parser]) {
    const info = await Deno.stat(path);
    if (!info.isFile) fail(`${path} must be a regular file`);
  }
  await validateMagic(app, expectedFiles.magic);
  await validateMagic(parser, expectedFiles.magic);
  return { app, parser, digest };
}
