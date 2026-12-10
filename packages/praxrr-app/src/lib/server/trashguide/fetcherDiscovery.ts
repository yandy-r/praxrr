import {
  TrashGuideFetcherError,
  type TrashGuideMetadataEntityPathKey,
  type TrashGuideSourceFile,
  type TrashGuideSupportedArrType,
} from './types.ts';
import { toAbsolutePath } from './fetcherPaths.ts';

export async function collectJsonFilesFromMetadataPath(params: {
  readonly repository_root: string;
  readonly repo_relative_path: string;
  readonly entity_type: TrashGuideSourceFile['entity_type'];
  readonly metadata_key: TrashGuideMetadataEntityPathKey;
  readonly arr_type: TrashGuideSupportedArrType;
}): Promise<readonly TrashGuideSourceFile[]> {
  const absolutePath = toAbsolutePath(params.repository_root, params.repo_relative_path);
  const stat = await Deno.stat(absolutePath).catch((error) => {
    if (error instanceof Deno.errors.NotFound) {
      return null;
    }
    throw error;
  });

  if (!stat) {
    throw new TrashGuideFetcherError(
      'metadata_path_missing',
      `Configured metadata path not found: ${params.repo_relative_path}`,
      false,
      {
        operation: 'discover',
        local_path: params.repository_root,
        arr_type: params.arr_type,
        metadata_key: params.metadata_key,
        metadata_path: params.repo_relative_path,
      }
    );
  }

  if (stat.isFile) {
    if (!params.repo_relative_path.endsWith('.json')) {
      return [];
    }
    return [
      {
        entity_type: params.entity_type,
        relative_path: params.repo_relative_path,
        absolute_path: absolutePath,
      },
    ];
  }

  if (!stat.isDirectory) {
    throw new TrashGuideFetcherError(
      'metadata_path_missing',
      `Configured metadata path is not a file or directory: ${params.repo_relative_path}`,
      false,
      {
        operation: 'discover',
        local_path: params.repository_root,
        arr_type: params.arr_type,
        metadata_key: params.metadata_key,
        metadata_path: params.repo_relative_path,
      }
    );
  }

  const files: TrashGuideSourceFile[] = [];
  await walkDirectoryForJson(params.repository_root, params.entity_type, params.repo_relative_path, files);
  return files.sort((a, b) => a.relative_path.localeCompare(b.relative_path));
}

export async function walkDirectoryForJson(
  repositoryRoot: string,
  entityType: TrashGuideSourceFile['entity_type'],
  repoRelativePath: string,
  collector: TrashGuideSourceFile[]
): Promise<void> {
  const absolutePath = toAbsolutePath(repositoryRoot, repoRelativePath);
  const entries: Deno.DirEntry[] = [];
  try {
    for await (const entry of Deno.readDir(absolutePath)) {
      entries.push(entry);
    }
  } catch (error) {
    throw new TrashGuideFetcherError(
      'metadata_invalid',
      `Unable to read TRaSH metadata directory: ${repoRelativePath}`,
      false,
      {
        operation: 'discover',
        local_path: repositoryRoot,
        metadata_path: repoRelativePath,
      },
      { cause: error }
    );
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const childRelativePath = `${repoRelativePath}/${entry.name}`;
    if (entry.isDirectory) {
      await walkDirectoryForJson(repositoryRoot, entityType, childRelativePath, collector);
      continue;
    }
    if (entry.isFile && entry.name.endsWith('.json')) {
      collector.push({
        entity_type: entityType,
        relative_path: childRelativePath,
        absolute_path: toAbsolutePath(repositoryRoot, childRelativePath),
      });
    }
  }
}
