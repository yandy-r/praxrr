import type {
  updateLidarrNaming,
  updateRadarrNaming,
  updateSonarrNaming,
} from '#pcd/entities/mediaManagement/naming/index.ts';
import type { LidarrNamingRow, RadarrNamingRow, SonarrNamingRow } from '#shared/pcd/display.ts';
import { validateNamingFormat } from '#shared/pcd/namingTokens.ts';

/**
 * Per-Arr naming form parsing. The fields really differ between Radarr, Sonarr and Lidarr, so
 * each Arr keeps its own parser and validation. The config name is parsed by the route.
 */

type InputOf<F extends (options: never) => unknown> = Omit<Parameters<F>[0]['input'], 'name'>;

export type RadarrNamingFields = InputOf<typeof updateRadarrNaming>;
export type SonarrNamingFields = InputOf<typeof updateSonarrNaming>;
export type LidarrNamingFields = InputOf<typeof updateLidarrNaming>;

export type ParsedNamingForm<T> = { fields: T } | { error: string };

export function parseRadarrNamingForm(formData: FormData): ParsedNamingForm<RadarrNamingFields> {
  const rename = formData.get('rename') === 'true';
  const movieFormat = formData.get('movieFormat') as string;
  const movieFolderFormat = formData.get('movieFolderFormat') as string;
  const replaceIllegalCharacters = formData.get('replaceIllegalCharacters') === 'true';
  const colonReplacementFormat = formData.get('colonReplacementFormat') as RadarrNamingRow['colon_replacement_format'];

  const movieFormatValidation = validateNamingFormat(movieFormat || '', 'radarr');
  if (!movieFormatValidation.valid) {
    return { error: `Movie format: ${movieFormatValidation.errors.join(', ')}` };
  }
  const folderFormatValidation = validateNamingFormat(movieFolderFormat || '', 'radarr');
  if (!folderFormatValidation.valid) {
    return { error: `Folder format: ${folderFormatValidation.errors.join(', ')}` };
  }

  if (!colonReplacementFormat) {
    return { error: 'Colon replacement format is required' };
  }

  return {
    fields: {
      rename,
      movieFormat: movieFormat || '',
      movieFolderFormat: movieFolderFormat || '',
      replaceIllegalCharacters,
      colonReplacementFormat,
    },
  };
}

export function parseSonarrNamingForm(formData: FormData): ParsedNamingForm<SonarrNamingFields> {
  const rename = formData.get('rename') === 'true';
  const standardEpisodeFormat = formData.get('standardEpisodeFormat') as string;
  const dailyEpisodeFormat = formData.get('dailyEpisodeFormat') as string;
  const animeEpisodeFormat = formData.get('animeEpisodeFormat') as string;
  const seriesFolderFormat = formData.get('seriesFolderFormat') as string;
  const seasonFolderFormat = formData.get('seasonFolderFormat') as string;
  const replaceIllegalCharacters = formData.get('replaceIllegalCharacters') === 'true';
  const colonReplacementFormat = formData.get('colonReplacementFormat') as SonarrNamingRow['colon_replacement_format'];
  const customColonReplacementFormat = formData.get('customColonReplacementFormat') as string;
  const multiEpisodeStyle = formData.get('multiEpisodeStyle') as SonarrNamingRow['multi_episode_style'];

  const formatFields = [
    { name: 'Standard episode format', value: standardEpisodeFormat },
    { name: 'Daily episode format', value: dailyEpisodeFormat },
    { name: 'Anime episode format', value: animeEpisodeFormat },
    { name: 'Series folder format', value: seriesFolderFormat },
    { name: 'Season folder format', value: seasonFolderFormat },
  ];
  for (const field of formatFields) {
    const validation = validateNamingFormat(field.value || '', 'sonarr');
    if (!validation.valid) {
      return { error: `${field.name}: ${validation.errors.join(', ')}` };
    }
  }

  if (!colonReplacementFormat) {
    return { error: 'Colon replacement format is required' };
  }

  if (!multiEpisodeStyle) {
    return { error: 'Multi-episode style is required' };
  }

  return {
    fields: {
      rename,
      standardEpisodeFormat: standardEpisodeFormat || '',
      dailyEpisodeFormat: dailyEpisodeFormat || '',
      animeEpisodeFormat: animeEpisodeFormat || '',
      seriesFolderFormat: seriesFolderFormat || '',
      seasonFolderFormat: seasonFolderFormat || '',
      replaceIllegalCharacters,
      colonReplacementFormat,
      customColonReplacementFormat: customColonReplacementFormat || null,
      multiEpisodeStyle,
    },
  };
}

/** Lidarr keeps the stored artist name when the form leaves it blank. */
export function parseLidarrNamingForm(
  formData: FormData,
  current: LidarrNamingRow
): ParsedNamingForm<LidarrNamingFields> {
  const rename = formData.get('rename') === 'true';
  const standardTrackFormat = formData.get('standardTrackFormat') as string;
  const artistName = formData.get('artistName') as string;
  const multiDiscTrackFormat = formData.get('multiDiscTrackFormat') as string;
  const artistFolderFormat = formData.get('artistFolderFormat') as string;
  const replaceIllegalCharacters = formData.get('replaceIllegalCharacters') === 'true';
  const colonReplacementFormat = formData.get('colonReplacementFormat') as LidarrNamingRow['colon_replacement_format'];
  const customColonReplacementFormat = formData.get('customColonReplacementFormat') as string;

  const formatFields = [
    { name: 'Standard track format', value: standardTrackFormat },
    { name: 'Multi-disc track format', value: multiDiscTrackFormat },
    { name: 'Artist folder format', value: artistFolderFormat },
  ];
  for (const field of formatFields) {
    if (!field.value?.trim()) {
      return { error: `${field.name} is required` };
    }
  }

  if (!colonReplacementFormat) {
    return { error: 'Colon replacement format is required' };
  }

  return {
    fields: {
      rename,
      standardTrackFormat: standardTrackFormat.trim(),
      artistName: artistName?.trim() || current.artist_name,
      multiDiscTrackFormat: multiDiscTrackFormat.trim(),
      artistFolderFormat: artistFolderFormat.trim(),
      replaceIllegalCharacters,
      colonReplacementFormat,
      customColonReplacementFormat: customColonReplacementFormat || null,
    },
  };
}
