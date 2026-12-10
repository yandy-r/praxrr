import { TrashGuideFetcherError } from './types.ts';

export function normalizeMetadataPath(path: string): string {
  const normalized = path.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+/g, '/');

  if (!normalized) {
    throw new TrashGuideFetcherError('metadata_invalid', 'TRaSH metadata contains an empty path', false);
  }

  if (path.includes('\0')) {
    throw new TrashGuideFetcherError('metadata_invalid', `TRaSH metadata path contains a NUL byte: ${path}`, false);
  }

  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.')) {
    throw new TrashGuideFetcherError(
      'metadata_invalid',
      `TRaSH metadata path must stay inside repository root: ${path}`,
      false
    );
  }

  return segments.join('/');
}

export function toAbsolutePath(rootPath: string, relativePath: string): string {
  return `${rootPath.replace(/\/+$/, '')}/${relativePath.replace(/^\/+/, '')}`;
}
