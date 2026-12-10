/**
 * Update Radarr naming config operations
 */

import type { PCDCache } from '#pcd/index.ts';
import { writeOperation, type OperationLayer } from '#pcd/index.ts';
import { findNameConflict } from '#pcd/entities/nameUniqueness.ts';
import type { RadarrNamingRow } from '#shared/pcd/display.ts';
import { RADARR_NAMING_TABLE } from './constants.ts';

interface UpdateRadarrNamingInput {
  name: string;
  rename: boolean;
  movieFormat: string;
  movieFolderFormat: string;
  replaceIllegalCharacters: boolean;
  colonReplacementFormat: RadarrNamingRow['colon_replacement_format'];
}

interface UpdateRadarrNamingOptions {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  current: RadarrNamingRow;
  input: UpdateRadarrNamingInput;
}

export async function updateRadarrNaming(options: UpdateRadarrNamingOptions) {
  const { databaseId, cache, layer, current, input } = options;
  const db = cache.kb;

  // If renaming, check if new name already exists
  if (input.name !== current.name) {
    const existing = await findNameConflict(cache, RADARR_NAMING_TABLE, input.name, current.name);

    if (existing) {
      throw new Error(`A radarr naming config with name "${input.name}" already exists`);
    }
  }

  const setValues: Record<string, unknown> = {};
  if (current.name !== input.name) setValues.name = input.name;
  if (current.rename !== input.rename) setValues.rename = input.rename ? 1 : 0;
  if (current.movie_format !== input.movieFormat) setValues.movie_format = input.movieFormat;
  if (current.movie_folder_format !== input.movieFolderFormat) {
    setValues.movie_folder_format = input.movieFolderFormat;
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    setValues.replace_illegal_characters = input.replaceIllegalCharacters ? 1 : 0;
  }
  if (current.colon_replacement_format !== input.colonReplacementFormat) {
    setValues.colon_replacement_format = input.colonReplacementFormat;
  }

  let updateQuery = db.updateTable(RADARR_NAMING_TABLE).set(setValues).where('name', '=', current.name);

  if (current.rename !== input.rename) {
    updateQuery = updateQuery.where('rename', '=', current.rename ? 1 : 0);
  }
  if (current.movie_format !== input.movieFormat) {
    updateQuery = updateQuery.where('movie_format', '=', current.movie_format);
  }
  if (current.movie_folder_format !== input.movieFolderFormat) {
    updateQuery = updateQuery.where('movie_folder_format', '=', current.movie_folder_format);
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    updateQuery = updateQuery.where('replace_illegal_characters', '=', current.replace_illegal_characters ? 1 : 0);
  }
  if (current.colon_replacement_format !== input.colonReplacementFormat) {
    updateQuery = updateQuery.where('colon_replacement_format', '=', current.colon_replacement_format);
  }

  if (Object.keys(setValues).length === 0) {
    return { success: true };
  }

  const updateQueryCompiled = updateQuery.compile();

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (current.name !== input.name) changes.name = { from: current.name, to: input.name };
  if (current.rename !== input.rename) changes.rename = { from: current.rename, to: input.rename };
  if (current.movie_format !== input.movieFormat) {
    changes.movieFormat = { from: current.movie_format, to: input.movieFormat };
  }
  if (current.movie_folder_format !== input.movieFolderFormat) {
    changes.movieFolderFormat = {
      from: current.movie_folder_format,
      to: input.movieFolderFormat,
    };
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    changes.replaceIllegalCharacters = {
      from: current.replace_illegal_characters,
      to: input.replaceIllegalCharacters,
    };
  }
  if (current.colon_replacement_format !== input.colonReplacementFormat) {
    changes.colonReplacementFormat = {
      from: current.colon_replacement_format,
      to: input.colonReplacementFormat,
    };
  }

  const changedFields = Object.keys(changes);
  const desiredState: Record<string, unknown> = {};
  if (changes.name) desiredState.name = { from: current.name, to: input.name };
  if (changes.rename) desiredState.rename = { from: current.rename, to: input.rename };
  if (changes.movieFormat) {
    desiredState.movie_format = { from: current.movie_format, to: input.movieFormat };
  }
  if (changes.movieFolderFormat) {
    desiredState.movie_folder_format = {
      from: current.movie_folder_format,
      to: input.movieFolderFormat,
    };
  }
  if (changes.replaceIllegalCharacters) {
    desiredState.replace_illegal_characters = {
      from: current.replace_illegal_characters,
      to: input.replaceIllegalCharacters,
    };
  }
  if (changes.colonReplacementFormat) {
    desiredState.colon_replacement_format = {
      from: current.colon_replacement_format,
      to: input.colonReplacementFormat,
    };
  }

  return writeOperation({
    databaseId,
    layer,
    description: `update-radarr-naming-${input.name}`,
    queries: [updateQueryCompiled],
    desiredState,
    metadata: {
      operation: 'update',
      entity: 'radarr_naming',
      name: input.name,
      ...(current.name !== input.name && { previousName: current.name }),
      stableKey: { key: 'radarr_naming_name', value: current.name },
      changedFields,
      summary: 'Update Radarr naming config',
      title: `Update Radarr naming "${input.name}"`,
    },
  });
}
