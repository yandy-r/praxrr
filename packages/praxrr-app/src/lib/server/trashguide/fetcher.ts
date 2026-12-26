import {
  TRASHGUIDE_ENTITY_TYPES,
  TRASHGUIDE_METADATA_ENTITY_PATH_KEYS,
  type TrashGuideDiscoveredFilesByEntity,
  type TrashGuideDiscoveryResult,
  TrashGuideFetcherError,
  type TrashGuideFetchOptions,
  type TrashGuideFetchResult,
  type TrashGuideMetadataArrPaths,
  type TrashGuideMetadataDocument,
  type TrashGuideMetadataEntityPathKey,
  type TrashGuideSourceFile,
  type TrashGuideSupportedArrType,
} from './types.ts';
import { isRecord } from '#shared/utils/isRecord.ts';
import { syncRepository } from './fetcherGit.ts';
import { collectJsonFilesFromMetadataPath } from './fetcherDiscovery.ts';
import { normalizeMetadataPath, toAbsolutePath } from './fetcherPaths.ts';

const DEFAULT_BRANCH = 'master';

const OPTIONAL_METADATA_KEYS: ReadonlySet<TrashGuideMetadataEntityPathKey> = new Set(['custom_format_groups']);

const REQUIRED_METADATA_KEYS = (
  Object.keys(TRASHGUIDE_METADATA_ENTITY_PATH_KEYS) as TrashGuideMetadataEntityPathKey[]
).filter((key) => !OPTIONAL_METADATA_KEYS.has(key));

const ALL_METADATA_KEYS = Object.keys(TRASHGUIDE_METADATA_ENTITY_PATH_KEYS) as TrashGuideMetadataEntityPathKey[];

export async function fetchTrashGuideSource(options: TrashGuideFetchOptions): Promise<TrashGuideFetchResult> {
  const arrType = options.arr_type;
  const branch = normalizeBranch(options.branch);
  const action = await syncRepository({
    repository_url: options.repository_url,
    local_path: options.local_path,
    personal_access_token: options.personal_access_token,
    branch,
  });
  const discovery = await discoverTrashGuideFiles({
    local_path: options.local_path,
    arr_type: arrType,
  });

  return {
    repository_url: options.repository_url,
    local_path: options.local_path,
    branch,
    arr_type: arrType,
    action,
    discovery,
  };
}

export async function discoverTrashGuideFiles(params: {
  readonly local_path: string;
  readonly arr_type: TrashGuideSupportedArrType;
}): Promise<TrashGuideDiscoveryResult> {
  const metadataPath = toAbsolutePath(params.local_path, 'metadata.json');
  const metadata = await readMetadata(metadataPath, params.local_path);
  const arrPaths = resolveArrPaths(metadata, params.arr_type, params.local_path);
  const discovered = createEmptyDiscoveredFilesByEntity();

  for (const metadataKey of ALL_METADATA_KEYS) {
    const entityType = TRASHGUIDE_METADATA_ENTITY_PATH_KEYS[metadataKey];
    const files = new Map<string, TrashGuideSourceFile>();
    const configuredPaths = arrPaths[metadataKey] ?? [];

    if (configuredPaths.length === 0 && OPTIONAL_METADATA_KEYS.has(metadataKey)) {
      discovered[entityType] = [];
      continue;
    }

    for (const configuredPath of configuredPaths) {
      const repoPath = normalizeMetadataPath(configuredPath);
      const collected = await collectJsonFilesFromMetadataPath({
        repository_root: params.local_path,
        repo_relative_path: repoPath,
        entity_type: entityType,
        metadata_key: metadataKey,
        arr_type: params.arr_type,
      });
      for (const file of collected) {
        files.set(file.relative_path, file);
      }
    }

    discovered[entityType] = [...files.values()].sort((a, b) => a.relative_path.localeCompare(b.relative_path));
  }

  const totalFiles = TRASHGUIDE_ENTITY_TYPES.reduce((total, entityType) => total + discovered[entityType].length, 0);

  return {
    arr_type: params.arr_type,
    metadata_path: metadataPath,
    files_by_entity: discovered,
    total_files: totalFiles,
  };
}

async function readMetadata(metadataPath: string, localPath: string): Promise<TrashGuideMetadataDocument> {
  let contents: string;
  try {
    contents = await Deno.readTextFile(metadataPath);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      throw new TrashGuideFetcherError('metadata_missing', `TRaSH metadata file not found: ${metadataPath}`, false, {
        operation: 'metadata',
        local_path: localPath,
        metadata_path: metadataPath,
      });
    }
    throw new TrashGuideFetcherError(
      'metadata_invalid',
      `Unable to read TRaSH metadata file: ${metadataPath}`,
      false,
      {
        operation: 'metadata',
        local_path: localPath,
        metadata_path: metadataPath,
      },
      { cause: error }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch (error) {
    throw new TrashGuideFetcherError(
      'metadata_invalid',
      `TRaSH metadata file is not valid JSON: ${metadataPath}`,
      false,
      {
        operation: 'metadata',
        local_path: localPath,
        metadata_path: metadataPath,
      },
      { cause: error }
    );
  }

  if (!isMetadataDocument(parsed)) {
    throw new TrashGuideFetcherError(
      'metadata_invalid',
      `TRaSH metadata file is missing required "json_paths": ${metadataPath}`,
      false,
      {
        operation: 'metadata',
        local_path: localPath,
        metadata_path: metadataPath,
      }
    );
  }

  return parsed;
}

function resolveArrPaths(
  metadata: TrashGuideMetadataDocument,
  arrType: TrashGuideSupportedArrType,
  localPath: string
): TrashGuideMetadataArrPaths {
  const arrPaths = metadata.json_paths[arrType];
  if (!arrPaths || !isRecord(arrPaths)) {
    throw new TrashGuideFetcherError(
      'arr_type_unsupported',
      `TRaSH metadata has no json_paths entry for "${arrType}"`,
      false,
      {
        operation: 'metadata',
        local_path: localPath,
        arr_type: arrType,
      }
    );
  }

  for (const key of REQUIRED_METADATA_KEYS) {
    const value = arrPaths[key];
    if (!Array.isArray(value) || value.length === 0 || value.some((path) => typeof path !== 'string' || !path.trim())) {
      throw new TrashGuideFetcherError(
        'metadata_path_missing',
        `TRaSH metadata missing required "${key}" path list for "${arrType}"`,
        false,
        {
          operation: 'metadata',
          local_path: localPath,
          arr_type: arrType,
          metadata_key: key,
        }
      );
    }
  }

  return arrPaths;
}

function createEmptyDiscoveredFilesByEntity(): {
  -readonly [K in keyof TrashGuideDiscoveredFilesByEntity]: TrashGuideSourceFile[];
} {
  return {
    custom_format: [],
    custom_format_group: [],
    quality_profile: [],
    quality_size: [],
    naming: [],
  };
}

function normalizeBranch(branch?: string): string {
  const value = branch?.trim();
  return value && value.length > 0 ? value : DEFAULT_BRANCH;
}

function isMetadataDocument(value: unknown): value is TrashGuideMetadataDocument {
  return isRecord(value) && isRecord(value.json_paths);
}
