/**
 * Radarr naming token definitions.
 *
 * Shared between frontend (preview, token reference) and backend (validation).
 * No Svelte/DOM dependencies — pure TypeScript.
 */

import type { NamingToken, TokenCategory } from './namingTokenTypes.ts';

const RADARR_MOVIE_TOKENS: NamingToken[] = [
  {
    token: '{Movie Title}',
    description: 'Full movie title as stored in your library',
    example: 'The Movie Title',
  },
  {
    token: '{Movie CleanTitle}',
    description: 'Title with special characters and diacritics removed',
    example: 'The Movie Title',
  },
  {
    token: '{Movie TitleThe}',
    description: 'Title with leading "The/A/An" moved to the end',
    example: 'Movie Title, The',
  },
  {
    token: '{Movie CleanTitleThe}',
    description: 'Clean title with leading article moved to the end',
    example: 'Movie Title, The',
  },
  {
    token: '{Movie OriginalTitle}',
    description: 'Original title from metadata (may differ from English title)',
    example: 'Le Titre du Film',
  },
  {
    token: '{Movie CleanOriginalTitle}',
    description: 'Original title with special characters removed',
    example: 'Le Titre du Film',
  },
  {
    token: '{Movie TitleFirstCharacter}',
    description: 'First letter of the title (useful for folder sorting)',
    example: 'T',
  },
  {
    token: '{Movie Collection}',
    description: 'Collection the movie belongs to (e.g. "Marvel Cinematic Universe")',
    example: 'The Movie Collection',
  },
  {
    token: '{Movie Certification}',
    description: 'Content rating (e.g. R, PG-13, TV-MA)',
    example: 'R',
  },
];

const RADARR_YEAR_TOKENS: NamingToken[] = [
  {
    token: '{Release Year}',
    description: 'Year the movie was released',
    example: '2010',
  },
];

const RADARR_ID_TOKENS: NamingToken[] = [
  {
    token: '{ImdbId}',
    description: 'IMDb identifier',
    example: 'tt0066921',
  },
  {
    token: '{TmdbId}',
    description: 'The Movie Database identifier',
    example: '345691',
  },
];

const RADARR_QUALITY_TOKENS: NamingToken[] = [
  {
    token: '{Quality Full}',
    description: 'Full quality string including revision (e.g. "Proper")',
    example: 'Bluray-1080p Proper',
  },
  {
    token: '{Quality Title}',
    description: 'Quality name without revision info',
    example: 'Bluray-1080p',
  },
];

const RADARR_MEDIAINFO_TOKENS: NamingToken[] = [
  {
    token: '{MediaInfo Simple}',
    description: 'Video and audio codec in short form',
    example: 'x264 DTS',
  },
  {
    token: '{MediaInfo Full}',
    description: 'Video codec, audio codec, and audio languages',
    example: 'x264 DTS [EN+DE]',
  },
  {
    token: '{MediaInfo VideoCodec}',
    description: 'Video codec name',
    example: 'x264',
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
    token: '{MediaInfo 3D}',
    description: '"3D" if the movie is 3D, empty otherwise',
    example: '3D',
  },
  {
    token: '{MediaInfo AudioCodec}',
    description: 'Audio codec name',
    example: 'DTS',
  },
  {
    token: '{MediaInfo AudioChannels}',
    description: 'Audio channel layout',
    example: '5.1',
  },
  {
    token: '{MediaInfo AudioLanguages}',
    description: 'Audio languages (English excluded when it is the only language)',
    example: '[EN+DE]',
  },
  {
    token: '{MediaInfo AudioLanguagesAll}',
    description: 'All audio languages including English',
    example: '[EN+DE]',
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

const RADARR_RELEASE_TOKENS: NamingToken[] = [
  {
    token: '{Release Group}',
    description: 'Release/scene group name (defaults to "Radarr")',
    example: 'EVOLVE',
  },
  {
    token: '{Edition Tags}',
    description: "Edition information (e.g. IMAX, Director's Cut)",
    example: 'IMAX',
  },
];

const RADARR_CF_TOKENS: NamingToken[] = [
  {
    token: '{Custom Formats}',
    description: 'All applied custom formats that have "Include When Renaming" enabled',
    example: 'Surround Sound x264',
  },
];

const RADARR_ORIGINAL_TOKENS: NamingToken[] = [
  {
    token: '{Original Title}',
    description: 'Original release title as downloaded',
    example: 'The.Movie.Title.2010.1080p.BluRay.DTS.x264-EVOLVE',
  },
  {
    token: '{Original Filename}',
    description: 'Original filename without extension',
    example: 'The.Movie.Title.2010.1080p.BluRay.DTS.x264-EVOLVE',
  },
];

/**
 * Build token categories for Radarr naming formats.
 *
 * @returns Ordered token categories used by Radarr naming forms/validators.
 */
export function getRadarrTokenCategories(): TokenCategory[] {
  return [
    { name: 'Movie', tokens: RADARR_MOVIE_TOKENS },
    { name: 'Year', tokens: RADARR_YEAR_TOKENS },
    { name: 'IDs', tokens: RADARR_ID_TOKENS },
    { name: 'Quality', tokens: RADARR_QUALITY_TOKENS },
    { name: 'Media Info', tokens: RADARR_MEDIAINFO_TOKENS },
    { name: 'Release', tokens: RADARR_RELEASE_TOKENS },
    { name: 'Custom Formats', tokens: RADARR_CF_TOKENS },
    { name: 'Original', tokens: RADARR_ORIGINAL_TOKENS },
  ];
}
