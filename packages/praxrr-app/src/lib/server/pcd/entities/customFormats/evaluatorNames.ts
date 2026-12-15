/**
 * Custom format evaluator value normalization and canonical name mappings
 */

import {
  Language,
  QualityModifier,
  QualitySource,
  ReleaseType,
  Resolution,
} from '#lib/server/utils/arr/parser/types.ts';

/**
 * Normalize a value for comparison by removing hyphens, spaces, underscores, and lowercasing
 */
export function normalize(value: string): string {
  return value.toLowerCase().replace(/[-_\s]/g, '');
}

function normalizeConditionToken(
  value: string,
  options: { stripLeadingNot?: boolean; stripLanguageSuffix?: boolean } = {}
): string {
  let normalized = value.trim().toLowerCase();
  if (options.stripLeadingNot) {
    normalized = normalized.replace(/^not\s+/i, '');
  }
  if (options.stripLanguageSuffix) {
    normalized = normalized.replace(/\s+language$/i, '');
  }
  return normalized.replace(/[^a-z0-9]/g, '');
}

export function normalizeConditionValue(value: string): string {
  return normalizeConditionToken(value, { stripLeadingNot: true });
}

/**
 * Sonarr's raw sources have no parser source of their own: the parser reports Raw-HD as the
 * RawHD modifier, and Bluray remuxes and full discs as source Bluray plus Remux or BRDisk.
 */
const RAW_SOURCE_MATCHERS: Readonly<Record<string, (source: string, modifier: string) => boolean>> = {
  televisionraw: (_source, modifier) => modifier === 'rawhd',
  blurayraw: (source, modifier) => source === 'bluray' && (modifier === 'remux' || modifier === 'brdisk'),
};

export function sourceMatchesExpected(expected: string, actual: string, actualModifier = 'none'): boolean {
  const expectedNormalized = normalizeConditionValue(expected);
  const actualNormalized = normalize(actual);
  const rawSourceMatcher = RAW_SOURCE_MATCHERS[expectedNormalized];
  if (rawSourceMatcher) {
    return rawSourceMatcher(actualNormalized, normalize(actualModifier));
  }
  if (expectedNormalized === 'web') {
    return actualNormalized === 'webdl' || actualNormalized === 'webrip';
  }
  return expectedNormalized === actualNormalized;
}

// Canonical value mappings (matches packages/praxrr-app/src/lib/shared/conditions.ts)
export const sourceNames: Record<QualitySource, string> = {
  [QualitySource.Unknown]: 'unknown',
  [QualitySource.Cam]: 'cam',
  [QualitySource.Telesync]: 'telesync',
  [QualitySource.Telecine]: 'telecine',
  [QualitySource.Workprint]: 'workprint',
  [QualitySource.DVD]: 'dvd',
  [QualitySource.TV]: 'television',
  [QualitySource.WebDL]: 'webdl',
  [QualitySource.WebRip]: 'webrip',
  [QualitySource.Bluray]: 'bluray',
};

export const resolutionNames: Record<Resolution, string> = {
  [Resolution.Unknown]: 'unknown',
  [Resolution.R360p]: '360p',
  [Resolution.R480p]: '480p',
  [Resolution.R540p]: '540p',
  [Resolution.R576p]: '576p',
  [Resolution.R720p]: '720p',
  [Resolution.R1080p]: '1080p',
  [Resolution.R2160p]: '2160p',
};

export const modifierNames: Record<QualityModifier, string> = {
  [QualityModifier.None]: 'none',
  [QualityModifier.Regional]: 'regional',
  [QualityModifier.Screener]: 'screener',
  [QualityModifier.RawHD]: 'rawhd',
  [QualityModifier.BRDisk]: 'brdisk',
  [QualityModifier.Remux]: 'remux',
};

export const releaseTypeNames: Record<ReleaseType, string> = {
  [ReleaseType.Unknown]: 'unknown',
  [ReleaseType.SingleEpisode]: 'single_episode',
  [ReleaseType.MultiEpisode]: 'multi_episode',
  [ReleaseType.SeasonPack]: 'season_pack',
};

export const languageNames: Record<Language, string> = {
  [Language.Unknown]: 'Unknown',
  [Language.English]: 'English',
  [Language.French]: 'French',
  [Language.Spanish]: 'Spanish',
  [Language.German]: 'German',
  [Language.Italian]: 'Italian',
  [Language.Danish]: 'Danish',
  [Language.Dutch]: 'Dutch',
  [Language.Japanese]: 'Japanese',
  [Language.Icelandic]: 'Icelandic',
  [Language.Chinese]: 'Chinese',
  [Language.Russian]: 'Russian',
  [Language.Polish]: 'Polish',
  [Language.Vietnamese]: 'Vietnamese',
  [Language.Swedish]: 'Swedish',
  [Language.Norwegian]: 'Norwegian',
  [Language.Finnish]: 'Finnish',
  [Language.Turkish]: 'Turkish',
  [Language.Portuguese]: 'Portuguese',
  [Language.Flemish]: 'Flemish',
  [Language.Greek]: 'Greek',
  [Language.Korean]: 'Korean',
  [Language.Hungarian]: 'Hungarian',
  [Language.Hebrew]: 'Hebrew',
  [Language.Lithuanian]: 'Lithuanian',
  [Language.Czech]: 'Czech',
  [Language.Hindi]: 'Hindi',
  [Language.Romanian]: 'Romanian',
  [Language.Thai]: 'Thai',
  [Language.Bulgarian]: 'Bulgarian',
  [Language.PortugueseBR]: 'Portuguese (BR)',
  [Language.Arabic]: 'Arabic',
  [Language.Ukrainian]: 'Ukrainian',
  [Language.Persian]: 'Persian',
  [Language.Bengali]: 'Bengali',
  [Language.Slovak]: 'Slovak',
  [Language.Latvian]: 'Latvian',
  [Language.SpanishLatino]: 'Spanish (Latino)',
  [Language.Catalan]: 'Catalan',
  [Language.Croatian]: 'Croatian',
  [Language.Serbian]: 'Serbian',
  [Language.Bosnian]: 'Bosnian',
  [Language.Estonian]: 'Estonian',
  [Language.Tamil]: 'Tamil',
  [Language.Indonesian]: 'Indonesian',
  [Language.Telugu]: 'Telugu',
  [Language.Macedonian]: 'Macedonian',
  [Language.Slovenian]: 'Slovenian',
  [Language.Malayalam]: 'Malayalam',
  [Language.Kannada]: 'Kannada',
  [Language.Albanian]: 'Albanian',
  [Language.Afrikaans]: 'Afrikaans',
  [Language.Marathi]: 'Marathi',
  [Language.Tagalog]: 'Tagalog',
  [Language.Urdu]: 'Urdu',
  [Language.Romansh]: 'Romansh',
  [Language.Mongolian]: 'Mongolian',
  [Language.Georgian]: 'Georgian',
  [Language.Original]: 'Original',
};

const languageByNormalizedName = (() => {
  const map = new Map<string, Language>();
  for (const [enumName, enumValue] of Object.entries(Language)) {
    if (typeof enumValue !== 'number') {
      continue;
    }

    const language = enumValue as Language;
    map.set(
      normalizeConditionToken(enumName, {
        stripLeadingNot: true,
        stripLanguageSuffix: true,
      }),
      language
    );
    map.set(
      normalizeConditionToken(languageNames[language], {
        stripLeadingNot: true,
        stripLanguageSuffix: true,
      }),
      language
    );
  }
  // Sync language tables and the conditions UI name this language "Portuguese (Brazil)".
  map.set(normalizeConditionToken('Portuguese (Brazil)'), Language.PortugueseBR);

  return map;
})();

export function resolveLanguageEnum(value: string): Language | null {
  const normalized = normalizeConditionToken(value, {
    stripLeadingNot: true,
    stripLanguageSuffix: true,
  });
  if (normalized.length === 0) {
    return null;
  }
  return languageByNormalizedName.get(normalized) ?? null;
}
