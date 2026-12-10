/**
 * Naming Token Definitions, Sample Data, Resolver & Validation
 *
 * Shared between frontend (preview, token reference) and backend (validation).
 * No Svelte/DOM dependencies — pure TypeScript.
 */

import { getRadarrTokenCategories } from './radarrNamingTokens.ts';
import { getSonarrTokenCategories } from './sonarrNamingTokens.ts';

export type { TokenCategory } from './namingTokenTypes.ts';
export { getRadarrTokenCategories } from './radarrNamingTokens.ts';
export { getSonarrTokenCategories } from './sonarrNamingTokens.ts';

interface NamingValidationResult {
  valid: boolean;
  errors: string[];
}

const RADARR_SAMPLE_VALUES: Record<string, string> = {
  'Movie Title': 'The Movie Title',
  'Movie CleanTitle': 'The Movie Title',
  'Movie TitleThe': 'Movie Title, The',
  'Movie CleanTitleThe': 'Movie Title, The',
  'Movie OriginalTitle': 'Le Titre du Film',
  'Movie CleanOriginalTitle': 'Le Titre du Film',
  'Movie TitleFirstCharacter': 'T',
  'Movie Collection': 'The Movie Collection',
  'Movie Certification': 'R',
  'Release Year': '2010',
  ImdbId: 'tt0066921',
  TmdbId: '345691',
  'Quality Full': 'Bluray-1080p Proper',
  'Quality Title': 'Bluray-1080p',
  'Quality Proper': 'Proper',
  'Quality Real': '',
  'MediaInfo Simple': 'x264 DTS',
  'MediaInfo Full': 'x264 DTS [EN+DE]',
  'MediaInfo VideoCodec': 'x264',
  'MediaInfo VideoBitDepth': '10',
  'MediaInfo VideoDynamicRange': 'HDR',
  'MediaInfo VideoDynamicRangeType': 'DV HDR10',
  'MediaInfo 3D': '',
  'MediaInfo AudioCodec': 'DTS',
  'MediaInfo AudioChannels': '5.1',
  'MediaInfo AudioLanguages': '[EN+DE]',
  'MediaInfo AudioLanguagesAll': '[EN+DE]',
  'MediaInfo SubtitleLanguages': '[DE]',
  'MediaInfo SubtitleLanguagesAll': '[EN+DE]',
  'Release Group': 'EVOLVE',
  'Edition Tags': 'IMAX',
  'Custom Formats': 'Surround Sound x264',
  'Original Title': 'The.Movie.Title.2010.1080p.BluRay.DTS.x264-EVOLVE',
  'Original Filename': 'The.Movie.Title.2010.1080p.BluRay.DTS.x264-EVOLVE',
};

const SONARR_SAMPLE_VALUES: Record<string, string> = {
  'Series Title': 'The Series Title',
  'Series CleanTitle': 'The Series Title',
  'Series TitleYear': 'The Series Title (2022)',
  'Series CleanTitleYear': 'The Series Title 2022',
  'Series TitleThe': 'Series Title, The',
  'Series CleanTitleThe': 'Series Title, The',
  'Series TitleFirstCharacter': 'S',
  'Series Year': '2022',
  ImdbId: 'tt12345',
  TvdbId: '12345',
  TvMazeId: '54321',
  TmdbId: '11223',
  'season:0': '1',
  'season:00': '01',
  'episode:0': '1',
  'episode:00': '01',
  'Air-Date': '2022-03-20',
  'Air Date': '2022 03 20',
  'absolute:0': '1',
  'absolute:00': '01',
  'absolute:000': '001',
  'Episode Title': 'Pilot Episode',
  'Episode CleanTitle': 'Pilot Episode',
  'Quality Full': 'WEBDL-1080p',
  'Quality Title': 'WEBDL-1080p',
  'Quality Proper': '',
  'Quality Real': '',
  'MediaInfo Simple': 'x265 AAC',
  'MediaInfo Full': 'x265 AAC [EN]',
  'MediaInfo VideoCodec': 'x265',
  'MediaInfo VideoBitDepth': '10',
  'MediaInfo VideoDynamicRange': 'HDR',
  'MediaInfo VideoDynamicRangeType': 'DV HDR10',
  'MediaInfo AudioCodec': 'AAC',
  'MediaInfo AudioChannels': '2.0',
  'MediaInfo AudioLanguages': '[EN]',
  'MediaInfo AudioLanguagesAll': '[EN]',
  'MediaInfo SubtitleLanguages': '[DE]',
  'MediaInfo SubtitleLanguagesAll': '[EN+DE]',
  'Release Group': 'NTb',
  'Custom Formats': 'WEBDL-1080p',
  'Original Title': 'The.Series.Title.S01E01.Pilot.Episode.1080p.WEBDL.AAC2.0.x265-NTb',
  'Original Filename': 'The.Series.Title.S01E01.Pilot.Episode.1080p.WEBDL.AAC2.0.x265-NTb',
};

/**
 * Resolve a naming format string by substituting tokens with sample values.
 *
 * Supports:
 * - Basic tokens: {Movie Title} → "The Movie Title"
 * - Conditional prefix/suffix: {[Quality Full]} → "[Bluray-1080p Proper]" or "" if empty
 * - Conditional dash: {-Release Group} → "-EVOLVE" or "" if empty
 */
function resolveFormat(format: string, sampleValues: Record<string, string>): string {
  if (!format) return '';

  // Match tokens: {prefix token suffix} where prefix/suffix are optional [ ] - _ . space chars
  const tokenRegex = /\{(?<prefix>[-[( ._]*)(?<token>[A-Za-z][A-Za-z0-9 :+-]*)(?<suffix>[-\]) ._]*)\}/g;

  const resolved = format.replace(tokenRegex, (_match, prefix: string, token: string, suffix: string) => {
    const trimmedToken = token.trim();
    const value = sampleValues[trimmedToken];

    if (value === undefined) {
      // Unknown token — leave as-is
      return _match;
    }

    if (value === '') {
      // Empty value — strip the whole token including prefix/suffix
      return '';
    }

    return prefix + value + suffix;
  });

  // Clean up double spaces
  return resolved.replace(/  +/g, ' ').trim();
}

/**
 * Resolve a naming format against built-in Radarr sample values.
 *
 * @param format - Naming format string containing tokens.
 * @returns Formatted sample output for Radarr.
 */
export function resolveRadarrFormat(format: string): string {
  return resolveFormat(format, RADARR_SAMPLE_VALUES);
}

/**
 * Resolve a naming format against built-in Sonarr sample values.
 *
 * @param format - Naming format string containing tokens.
 * @returns Formatted sample output for Sonarr.
 */
export function resolveSonarrFormat(format: string): string {
  return resolveFormat(format, SONARR_SAMPLE_VALUES);
}

/** Build a Set of valid token names (without braces) for an arr type. */
function getValidTokenNames(arrType: 'radarr' | 'sonarr'): Set<string> {
  const categories = arrType === 'radarr' ? getRadarrTokenCategories() : getSonarrTokenCategories();
  const names = new Set<string>();
  for (const category of categories) {
    for (const t of category.tokens) {
      // Strip outer braces: "{Movie Title}" → "Movie Title"
      names.add(normalizeTokenName(t.token.slice(1, -1)));
    }
  }
  return names;
}

function normalizeTokenName(tokenName: string): string {
  return tokenName.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Validate a naming format string.
 *
 * Checks:
 * 1. Balanced braces — every { has a matching }
 * 2. Known tokens — extracted tokens must be in the valid set (case-insensitive)
 *
 * Empty format strings are allowed (the form handles "required" separately).
 */
export function validateNamingFormat(format: string, arrType: 'radarr' | 'sonarr'): NamingValidationResult {
  const errors: string[] = [];

  if (!format) {
    return { valid: true, errors };
  }

  // Check balanced braces
  let depth = 0;
  for (const ch of format) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth < 0) {
      errors.push('Unmatched closing brace "}"');
      break;
    }
  }
  if (depth > 0) {
    errors.push('Unmatched opening brace "{"');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Extract tokens and validate each one
  const validNames = getValidTokenNames(arrType);
  const tokenRegex = /\{[-[( ._]*([A-Za-z][A-Za-z0-9 :+-]*)[-\]) ._]*\}/g;
  let match;

  while ((match = tokenRegex.exec(format)) !== null) {
    const tokenName = match[1].trim();
    if (!validNames.has(normalizeTokenName(tokenName))) {
      errors.push(`Unknown token: {${tokenName}}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
