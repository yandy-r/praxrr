/**
 * Sonarr naming token definitions.
 *
 * Shared between frontend (preview, token reference) and backend (validation).
 * No Svelte/DOM dependencies — pure TypeScript.
 */

import type { NamingToken, TokenCategory } from './namingTokenTypes.ts';

const SONARR_SERIES_TOKENS: NamingToken[] = [
  {
    token: '{Series Title}',
    description: 'Full series title as stored in your library',
    example: 'The Series Title',
  },
  {
    token: '{Series CleanTitle}',
    description: 'Title with special characters and diacritics removed',
    example: 'The Series Title',
  },
  {
    token: '{Series TitleYear}',
    description: 'Title with year appended in parentheses',
    example: 'The Series Title (2022)',
  },
  {
    token: '{Series CleanTitleYear}',
    description: 'Clean title with year appended',
    example: 'The Series Title 2022',
  },
  {
    token: '{Series TitleThe}',
    description: 'Title with leading "The/A/An" moved to the end',
    example: 'Series Title, The',
  },
  {
    token: '{Series CleanTitleThe}',
    description: 'Clean title with leading article moved to the end',
    example: 'Series Title, The',
  },
  {
    token: '{Series TitleFirstCharacter}',
    description: 'First letter of the title (useful for folder sorting)',
    example: 'S',
  },
  {
    token: '{Series Year}',
    description: 'Year the series first aired',
    example: '2022',
  },
];

const SONARR_ID_TOKENS: NamingToken[] = [
  {
    token: '{ImdbId}',
    description: 'IMDb identifier',
    example: 'tt12345',
  },
  {
    token: '{TvdbId}',
    description: 'TheTVDB identifier',
    example: '12345',
  },
  {
    token: '{TvMazeId}',
    description: 'TVMaze identifier',
    example: '54321',
  },
  {
    token: '{TmdbId}',
    description: 'The Movie Database identifier',
    example: '11223',
  },
];

const SONARR_SEASON_EPISODE_TOKENS: NamingToken[] = [
  {
    token: '{season:0}',
    description: 'Season number without zero-padding',
    example: '1',
  },
  {
    token: '{season:00}',
    description: 'Season number with zero-padding',
    example: '01',
  },
  {
    token: '{episode:0}',
    description: 'Episode number without zero-padding',
    example: '1',
  },
  {
    token: '{episode:00}',
    description: 'Episode number with zero-padding',
    example: '01',
  },
];

const SONARR_AIR_DATE_TOKENS: NamingToken[] = [
  {
    token: '{Air-Date}',
    description: 'Air date with dashes (for daily shows)',
    example: '2022-03-20',
  },
  {
    token: '{Air Date}',
    description: 'Air date with spaces (for daily shows)',
    example: '2022 03 20',
  },
];

const SONARR_ABSOLUTE_TOKENS: NamingToken[] = [
  {
    token: '{absolute:0}',
    description: 'Absolute episode number without padding (anime)',
    example: '1',
  },
  {
    token: '{absolute:00}',
    description: 'Absolute episode number with 2-digit padding (anime)',
    example: '01',
  },
  {
    token: '{absolute:000}',
    description: 'Absolute episode number with 3-digit padding (anime)',
    example: '001',
  },
];

const SONARR_EPISODE_TITLE_TOKENS: NamingToken[] = [
  {
    token: '{Episode Title}',
    description: 'Episode title as stored in metadata',
    example: 'Pilot Episode',
  },
  {
    token: '{Episode CleanTitle}',
    description: 'Episode title with special characters removed',
    example: 'Pilot Episode',
  },
];

const SONARR_QUALITY_TOKENS: NamingToken[] = [
  {
    token: '{Quality Full}',
    description: 'Full quality string including revision (e.g. "Proper")',
    example: 'WEBDL-1080p',
  },
  {
    token: '{Quality Title}',
    description: 'Quality name without revision info',
    example: 'WEBDL-1080p',
  },
];

const SONARR_MEDIAINFO_TOKENS: NamingToken[] = [
  {
    token: '{MediaInfo Simple}',
    description: 'Video and audio codec in short form',
    example: 'x265 AAC',
  },
  {
    token: '{MediaInfo Full}',
    description: 'Video codec, audio codec, and audio languages',
    example: 'x265 AAC [EN]',
  },
  {
    token: '{MediaInfo VideoCodec}',
    description: 'Video codec name',
    example: 'x265',
  },
  {
    token: '{MediaInfo VideoBitDepth}',
    description: 'Video bit depth (8, 10, or 12)',
    example: '10',
  },
  {
    token: '{MediaInfo VideoDynamicRange}',
    description: 'Dynamic range type (HDR or empty)',
    example: 'HDR',
  },
  {
    token: '{MediaInfo VideoDynamicRangeType}',
    description: 'Specific HDR format (e.g. DV, HDR10, HDR10+)',
    example: 'DV HDR10',
  },
  {
    token: '{MediaInfo AudioCodec}',
    description: 'Audio codec name',
    example: 'AAC',
  },
  {
    token: '{MediaInfo AudioChannels}',
    description: 'Audio channel layout',
    example: '2.0',
  },
  {
    token: '{MediaInfo AudioLanguages}',
    description: 'Audio languages (English excluded when it is the only language)',
    example: '[EN]',
  },
  {
    token: '{MediaInfo AudioLanguagesAll}',
    description: 'All audio languages including English',
    example: '[EN]',
  },
  {
    token: '{MediaInfo SubtitleLanguages}',
    description: 'Subtitle languages present in the file',
    example: '[DE]',
  },
  {
    token: '{MediaInfo SubtitleLanguagesAll}',
    description: 'All subtitle languages including English',
    example: '[EN+DE]',
  },
];

const SONARR_RELEASE_TOKENS: NamingToken[] = [
  {
    token: '{Release Group}',
    description: 'Release/scene group name (defaults to "Sonarr")',
    example: 'NTb',
  },
];

const SONARR_CF_TOKENS: NamingToken[] = [
  {
    token: '{Custom Formats}',
    description: 'All applied custom formats that have "Include When Renaming" enabled',
    example: 'WEBDL-1080p',
  },
];

const SONARR_ORIGINAL_TOKENS: NamingToken[] = [
  {
    token: '{Original Title}',
    description: 'Original release title as downloaded',
    example: 'The.Series.Title.S01E01.Pilot.Episode.1080p.WEBDL.AAC2.0.x265-NTb',
  },
  {
    token: '{Original Filename}',
    description: 'Original filename without extension',
    example: 'The.Series.Title.S01E01.Pilot.Episode.1080p.WEBDL.AAC2.0.x265-NTb',
  },
];

/**
 * Build token categories for Sonarr naming formats.
 *
 * @returns Ordered token categories used by Sonarr naming forms/validators.
 */
export function getSonarrTokenCategories(): TokenCategory[] {
  return [
    { name: 'Series', tokens: SONARR_SERIES_TOKENS },
    { name: 'IDs', tokens: SONARR_ID_TOKENS },
    { name: 'Season & Episode', tokens: SONARR_SEASON_EPISODE_TOKENS },
    { name: 'Air Date', tokens: SONARR_AIR_DATE_TOKENS },
    { name: 'Absolute Episode', tokens: SONARR_ABSOLUTE_TOKENS },
    { name: 'Episode Title', tokens: SONARR_EPISODE_TITLE_TOKENS },
    { name: 'Quality', tokens: SONARR_QUALITY_TOKENS },
    { name: 'Media Info', tokens: SONARR_MEDIAINFO_TOKENS },
    { name: 'Release', tokens: SONARR_RELEASE_TOKENS },
    { name: 'Custom Formats', tokens: SONARR_CF_TOKENS },
    { name: 'Original', tokens: SONARR_ORIGINAL_TOKENS },
  ];
}
