/**
 * Arr API language mappings.
 * Per-Arr tables are intentionally kept separate; do not merge sibling Arr mappings.
 */

import { type MappedSyncArrType, requireMappedSyncArrType, type SyncArrType } from './mappingArrType.ts';

interface LanguageDefinition {
  id: number;
  name: string;
}

const LANGUAGES: Record<MappedSyncArrType, Record<string, LanguageDefinition>> = {
  radarr: {
    any: { id: -1, name: 'Any' },
    original: { id: -2, name: 'Original' },
    unknown: { id: 0, name: 'Unknown' },
    english: { id: 1, name: 'English' },
    french: { id: 2, name: 'French' },
    spanish: { id: 3, name: 'Spanish' },
    german: { id: 4, name: 'German' },
    italian: { id: 5, name: 'Italian' },
    danish: { id: 6, name: 'Danish' },
    dutch: { id: 7, name: 'Dutch' },
    japanese: { id: 8, name: 'Japanese' },
    icelandic: { id: 9, name: 'Icelandic' },
    chinese: { id: 10, name: 'Chinese' },
    russian: { id: 11, name: 'Russian' },
    polish: { id: 12, name: 'Polish' },
    vietnamese: { id: 13, name: 'Vietnamese' },
    swedish: { id: 14, name: 'Swedish' },
    norwegian: { id: 15, name: 'Norwegian' },
    finnish: { id: 16, name: 'Finnish' },
    turkish: { id: 17, name: 'Turkish' },
    portuguese: { id: 18, name: 'Portuguese' },
    flemish: { id: 19, name: 'Flemish' },
    greek: { id: 20, name: 'Greek' },
    korean: { id: 21, name: 'Korean' },
    hungarian: { id: 22, name: 'Hungarian' },
    hebrew: { id: 23, name: 'Hebrew' },
    lithuanian: { id: 24, name: 'Lithuanian' },
    czech: { id: 25, name: 'Czech' },
    hindi: { id: 26, name: 'Hindi' },
    romanian: { id: 27, name: 'Romanian' },
    thai: { id: 28, name: 'Thai' },
    bulgarian: { id: 29, name: 'Bulgarian' },
    'portuguese (brazil)': { id: 30, name: 'Portuguese (Brazil)' },
    arabic: { id: 31, name: 'Arabic' },
    ukrainian: { id: 32, name: 'Ukrainian' },
    persian: { id: 33, name: 'Persian' },
    bengali: { id: 34, name: 'Bengali' },
    slovak: { id: 35, name: 'Slovak' },
    latvian: { id: 36, name: 'Latvian' },
    'spanish (latino)': { id: 37, name: 'Spanish (Latino)' },
    catalan: { id: 38, name: 'Catalan' },
    croatian: { id: 39, name: 'Croatian' },
    serbian: { id: 40, name: 'Serbian' },
    bosnian: { id: 41, name: 'Bosnian' },
    estonian: { id: 42, name: 'Estonian' },
    tamil: { id: 43, name: 'Tamil' },
    indonesian: { id: 44, name: 'Indonesian' },
    telugu: { id: 45, name: 'Telugu' },
    macedonian: { id: 46, name: 'Macedonian' },
    slovenian: { id: 47, name: 'Slovenian' },
    malayalam: { id: 48, name: 'Malayalam' },
    kannada: { id: 49, name: 'Kannada' },
    albanian: { id: 50, name: 'Albanian' },
    afrikaans: { id: 51, name: 'Afrikaans' },
    marathi: { id: 52, name: 'Marathi' },
    tagalog: { id: 53, name: 'Tagalog' },
    urdu: { id: 54, name: 'Urdu' },
    romansh: { id: 55, name: 'Romansh' },
    mongolian: { id: 56, name: 'Mongolian' },
    georgian: { id: 57, name: 'Georgian' },
  },
  sonarr: {
    unknown: { id: 0, name: 'Unknown' },
    english: { id: 1, name: 'English' },
    french: { id: 2, name: 'French' },
    spanish: { id: 3, name: 'Spanish' },
    german: { id: 4, name: 'German' },
    italian: { id: 5, name: 'Italian' },
    danish: { id: 6, name: 'Danish' },
    dutch: { id: 7, name: 'Dutch' },
    japanese: { id: 8, name: 'Japanese' },
    icelandic: { id: 9, name: 'Icelandic' },
    chinese: { id: 10, name: 'Chinese' },
    russian: { id: 11, name: 'Russian' },
    polish: { id: 12, name: 'Polish' },
    vietnamese: { id: 13, name: 'Vietnamese' },
    swedish: { id: 14, name: 'Swedish' },
    norwegian: { id: 15, name: 'Norwegian' },
    finnish: { id: 16, name: 'Finnish' },
    turkish: { id: 17, name: 'Turkish' },
    portuguese: { id: 18, name: 'Portuguese' },
    flemish: { id: 19, name: 'Flemish' },
    greek: { id: 20, name: 'Greek' },
    korean: { id: 21, name: 'Korean' },
    hungarian: { id: 22, name: 'Hungarian' },
    hebrew: { id: 23, name: 'Hebrew' },
    lithuanian: { id: 24, name: 'Lithuanian' },
    czech: { id: 25, name: 'Czech' },
    arabic: { id: 26, name: 'Arabic' },
    hindi: { id: 27, name: 'Hindi' },
    bulgarian: { id: 28, name: 'Bulgarian' },
    malayalam: { id: 29, name: 'Malayalam' },
    ukrainian: { id: 30, name: 'Ukrainian' },
    slovak: { id: 31, name: 'Slovak' },
    thai: { id: 32, name: 'Thai' },
    'portuguese (brazil)': { id: 33, name: 'Portuguese (Brazil)' },
    'spanish (latino)': { id: 34, name: 'Spanish (Latino)' },
    romanian: { id: 35, name: 'Romanian' },
    latvian: { id: 36, name: 'Latvian' },
    persian: { id: 37, name: 'Persian' },
    catalan: { id: 38, name: 'Catalan' },
    croatian: { id: 39, name: 'Croatian' },
    serbian: { id: 40, name: 'Serbian' },
    bosnian: { id: 41, name: 'Bosnian' },
    estonian: { id: 42, name: 'Estonian' },
    tamil: { id: 43, name: 'Tamil' },
    indonesian: { id: 44, name: 'Indonesian' },
    macedonian: { id: 45, name: 'Macedonian' },
    slovenian: { id: 46, name: 'Slovenian' },
    original: { id: -2, name: 'Original' },
  },
  lidarr: {
    unknown: { id: 0, name: 'Unknown' },
    english: { id: 1, name: 'English' },
    french: { id: 2, name: 'French' },
    spanish: { id: 3, name: 'Spanish' },
    german: { id: 4, name: 'German' },
    italian: { id: 5, name: 'Italian' },
    danish: { id: 6, name: 'Danish' },
    dutch: { id: 7, name: 'Dutch' },
    japanese: { id: 8, name: 'Japanese' },
    icelandic: { id: 9, name: 'Icelandic' },
    chinese: { id: 10, name: 'Chinese' },
    russian: { id: 11, name: 'Russian' },
    polish: { id: 12, name: 'Polish' },
    vietnamese: { id: 13, name: 'Vietnamese' },
    swedish: { id: 14, name: 'Swedish' },
    norwegian: { id: 15, name: 'Norwegian' },
    finnish: { id: 16, name: 'Finnish' },
    turkish: { id: 17, name: 'Turkish' },
    portuguese: { id: 18, name: 'Portuguese' },
    flemish: { id: 19, name: 'Flemish' },
    greek: { id: 20, name: 'Greek' },
    korean: { id: 21, name: 'Korean' },
    hungarian: { id: 22, name: 'Hungarian' },
    hebrew: { id: 23, name: 'Hebrew' },
    lithuanian: { id: 24, name: 'Lithuanian' },
    czech: { id: 25, name: 'Czech' },
    hindi: { id: 26, name: 'Hindi' },
    romanian: { id: 27, name: 'Romanian' },
    thai: { id: 28, name: 'Thai' },
    bulgarian: { id: 29, name: 'Bulgarian' },
    'portuguese (brazil)': { id: 30, name: 'Portuguese (Brazil)' },
    arabic: { id: 31, name: 'Arabic' },
    any: { id: -1, name: 'Any' },
    original: { id: -2, name: 'Original' },
  },
};

/**
 * Normalize language name for lookup
 */
function normalizeLanguageName(name: string): string {
  if (!name) return name;
  return name.toLowerCase().replace(/-/g, ' ').replace(/_/g, ' ');
}

/**
 * Get language definition
 */
export function getLanguage(name: string, arrType: SyncArrType): LanguageDefinition {
  const mappedArrType = requireMappedSyncArrType(arrType);
  const normalized = normalizeLanguageName(name);
  const languages = LANGUAGES[mappedArrType];
  return languages[normalized] ?? languages['unknown'];
}

/**
 * Get the language name for an Arr language id, or null when that Arr does not define the id.
 * Ids differ between Arr apps (for example 26 is Hindi in Radarr and Arabic in Sonarr).
 */
export function getLanguageNameById(id: number, arrType: SyncArrType): string | null {
  const mappedArrType = requireMappedSyncArrType(arrType);
  const match = Object.values(LANGUAGES[mappedArrType]).find((language) => language.id === id);
  return match?.name ?? null;
}

/**
 * Get language for profile (Sonarr/Lidarr always use Original)
 */
export function getLanguageForProfile(name: string, arrType: SyncArrType): LanguageDefinition {
  const mappedArrType = requireMappedSyncArrType(arrType);

  // Sonarr/Lidarr profiles don't use language settings
  if (mappedArrType === 'sonarr' || mappedArrType === 'lidarr') {
    return { id: -2, name: 'Original' };
  }

  if (name === 'any' || !name) {
    return LANGUAGES.radarr['any'];
  }

  return getLanguage(name, mappedArrType);
}

/**
 * Get all Radarr languages as an array (for UI dropdowns)
 * Returns languages sorted by name, with Any and Original at the top
 */
export function getRadarrLanguages(): LanguageDefinition[] {
  const languages = Object.values(LANGUAGES.radarr);
  // Sort: Any first, Original second, then alphabetically
  return languages.sort((a, b) => {
    if (a.id === -1) return -1;
    if (b.id === -1) return 1;
    if (a.id === -2) return -1;
    if (b.id === -2) return 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Language with arr type support information (for conditions UI)
 */
interface LanguageWithSupport {
  name: string;
  radarr: boolean;
  sonarr: boolean;
  /**
   * Lidarr quality-profile parity is supported, but Lidarr custom-format language
   * specifications are still unsupported and are deterministically skipped.
   */
  lidarr: boolean;
}

/**
 * Get all languages with their arr type support (for conditions page)
 * Returns sorted array with Original first, then alphabetically
 */
export function getLanguagesWithSupport(): LanguageWithSupport[] {
  const radarrLangs = new Set(Object.values(LANGUAGES.radarr).map((l) => l.name));
  const sonarrLangs = new Set(Object.values(LANGUAGES.sonarr).map((l) => l.name));

  // Combine all language names
  const allNames = new Set([...radarrLangs, ...sonarrLangs]);

  // Build result with support flags
  const result: LanguageWithSupport[] = [];
  for (const name of allNames) {
    result.push({
      name,
      radarr: radarrLangs.has(name),
      sonarr: sonarrLangs.has(name),
      lidarr: false,
    });
  }

  // Sort: Any first, Original second, then alphabetically
  return result.sort((a, b) => {
    if (a.name === 'Any') return -1;
    if (b.name === 'Any') return 1;
    if (a.name === 'Original') return -1;
    if (b.name === 'Original') return 1;
    return a.name.localeCompare(b.name);
  });
}
