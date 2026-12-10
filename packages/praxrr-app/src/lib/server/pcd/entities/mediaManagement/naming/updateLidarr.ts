/**
 * Update Lidarr naming config operations
 */

import type { PCDCache } from '#pcd/index.ts';
import { writeOperation, type OperationLayer } from '#pcd/index.ts';
import { findNameConflict } from '#pcd/entities/nameUniqueness.ts';
import type { LidarrNamingRow } from '#shared/pcd/display.ts';
import type { PCDDatabase } from '#shared/pcd/types.ts';
import { colonReplacementToDb } from '#shared/pcd/mediaManagement.ts';
import { LIDARR_NAMING_TABLE } from './constants.ts';

interface UpdateLidarrNamingInput {
  name: string;
  rename: boolean;
  standardTrackFormat: string;
  artistName: string;
  multiDiscTrackFormat: string;
  artistFolderFormat: string;
  replaceIllegalCharacters: boolean;
  colonReplacementFormat: LidarrNamingRow['colon_replacement_format'];
  customColonReplacementFormat: string | null;
}

interface UpdateLidarrNamingOptions {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  current: LidarrNamingRow;
  input: UpdateLidarrNamingInput;
}

export async function updateLidarrNaming(options: UpdateLidarrNamingOptions) {
  const { databaseId, cache, layer, current, input } = options;
  const db = cache.kb;
  const tableName = LIDARR_NAMING_TABLE as keyof PCDDatabase;

  if (input.name !== current.name) {
    const existing = await findNameConflict(cache, LIDARR_NAMING_TABLE, input.name, current.name);

    if (existing) {
      throw new Error(`A lidarr naming config with name "${input.name}" already exists`);
    }
  }

  const currentColonReplacement = colonReplacementToDb(current.colon_replacement_format);
  const nextColonReplacement = colonReplacementToDb(input.colonReplacementFormat);

  const setValues: Record<string, unknown> = {};
  if (current.name !== input.name) setValues.name = input.name;
  if (current.rename !== input.rename) setValues.rename = input.rename ? 1 : 0;
  if (current.standard_track_format !== input.standardTrackFormat) {
    setValues.standard_track_format = input.standardTrackFormat;
  }
  if (current.artist_name !== input.artistName) {
    setValues.artist_name = input.artistName;
  }
  if (current.multi_disc_track_format !== input.multiDiscTrackFormat) {
    setValues.multi_disc_track_format = input.multiDiscTrackFormat;
  }
  if (current.artist_folder_format !== input.artistFolderFormat) {
    setValues.artist_folder_format = input.artistFolderFormat;
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    setValues.replace_illegal_characters = input.replaceIllegalCharacters ? 1 : 0;
  }
  if (currentColonReplacement !== nextColonReplacement) {
    setValues.colon_replacement_format = nextColonReplacement;
  }
  if (current.custom_colon_replacement_format !== input.customColonReplacementFormat) {
    setValues.custom_colon_replacement_format = input.customColonReplacementFormat;
  }

  if (Object.keys(setValues).length === 0) {
    return { success: true };
  }

  let updateQuery = db.updateTable(tableName).set(setValues).where('name', '=', current.name);

  if (current.rename !== input.rename) {
    updateQuery = updateQuery.where('rename', '=', current.rename ? 1 : 0);
  }
  if (current.standard_track_format !== input.standardTrackFormat) {
    updateQuery = updateQuery.where('standard_track_format', '=', current.standard_track_format);
  }
  if (current.artist_name !== input.artistName) {
    updateQuery = updateQuery.where('artist_name', '=', current.artist_name);
  }
  if (current.multi_disc_track_format !== input.multiDiscTrackFormat) {
    updateQuery = updateQuery.where('multi_disc_track_format', '=', current.multi_disc_track_format);
  }
  if (current.artist_folder_format !== input.artistFolderFormat) {
    updateQuery = updateQuery.where('artist_folder_format', '=', current.artist_folder_format);
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    updateQuery = updateQuery.where('replace_illegal_characters', '=', current.replace_illegal_characters ? 1 : 0);
  }
  if (currentColonReplacement !== nextColonReplacement) {
    updateQuery = updateQuery.where('colon_replacement_format', '=', currentColonReplacement);
  }
  if (current.custom_colon_replacement_format !== input.customColonReplacementFormat) {
    if (current.custom_colon_replacement_format === null) {
      updateQuery = updateQuery.where('custom_colon_replacement_format', 'is', null);
    } else {
      updateQuery = updateQuery.where('custom_colon_replacement_format', '=', current.custom_colon_replacement_format);
    }
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (current.name !== input.name) changes.name = { from: current.name, to: input.name };
  if (current.rename !== input.rename) changes.rename = { from: current.rename, to: input.rename };
  if (current.standard_track_format !== input.standardTrackFormat) {
    changes.standardTrackFormat = {
      from: current.standard_track_format,
      to: input.standardTrackFormat,
    };
  }
  if (current.artist_name !== input.artistName) {
    changes.artistName = { from: current.artist_name, to: input.artistName };
  }
  if (current.multi_disc_track_format !== input.multiDiscTrackFormat) {
    changes.multiDiscTrackFormat = {
      from: current.multi_disc_track_format,
      to: input.multiDiscTrackFormat,
    };
  }
  if (current.artist_folder_format !== input.artistFolderFormat) {
    changes.artistFolderFormat = {
      from: current.artist_folder_format,
      to: input.artistFolderFormat,
    };
  }
  if (current.replace_illegal_characters !== input.replaceIllegalCharacters) {
    changes.replaceIllegalCharacters = {
      from: current.replace_illegal_characters,
      to: input.replaceIllegalCharacters,
    };
  }
  if (currentColonReplacement !== nextColonReplacement) {
    changes.colonReplacementFormat = {
      from: current.colon_replacement_format,
      to: input.colonReplacementFormat,
    };
  }
  if (current.custom_colon_replacement_format !== input.customColonReplacementFormat) {
    changes.customColonReplacementFormat = {
      from: current.custom_colon_replacement_format,
      to: input.customColonReplacementFormat,
    };
  }

  const changedFields = Object.keys(changes);
  const desiredState: Record<string, unknown> = {};
  if (changes.name) desiredState.name = { from: current.name, to: input.name };
  if (changes.rename) desiredState.rename = { from: current.rename, to: input.rename };
  if (changes.standardTrackFormat) {
    desiredState.standard_track_format = {
      from: current.standard_track_format,
      to: input.standardTrackFormat,
    };
  }
  if (changes.artistName) {
    desiredState.artist_name = {
      from: current.artist_name,
      to: input.artistName,
    };
  }
  if (changes.multiDiscTrackFormat) {
    desiredState.multi_disc_track_format = {
      from: current.multi_disc_track_format,
      to: input.multiDiscTrackFormat,
    };
  }
  if (changes.artistFolderFormat) {
    desiredState.artist_folder_format = {
      from: current.artist_folder_format,
      to: input.artistFolderFormat,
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
  if (changes.customColonReplacementFormat) {
    desiredState.custom_colon_replacement_format = {
      from: current.custom_colon_replacement_format,
      to: input.customColonReplacementFormat,
    };
  }

  return writeOperation({
    databaseId,
    layer,
    description: `update-lidarr-naming-${input.name}`,
    queries: [updateQuery.compile()],
    desiredState,
    metadata: {
      operation: 'update',
      entity: 'lidarr_naming',
      name: input.name,
      ...(current.name !== input.name && { previousName: current.name }),
      stableKey: { key: 'lidarr_naming_name', value: current.name },
      changedFields,
      summary: 'Update Lidarr naming config',
      title: `Update Lidarr naming "${input.name}"`,
    },
  });
}
