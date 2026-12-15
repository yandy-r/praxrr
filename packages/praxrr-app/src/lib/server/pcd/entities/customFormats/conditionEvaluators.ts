/**
 * Per-condition-type evaluators for custom format conditions
 */

import type { ParseResult } from '#lib/server/utils/arr/parser/types.ts';
import type { ConditionData } from '#shared/pcd/display.ts';
import {
  languageNames,
  modifierNames,
  normalize,
  normalizeConditionValue,
  releaseTypeNames,
  resolutionNames,
  resolveLanguageEnum,
  sourceMatchesExpected,
  sourceNames,
} from './evaluatorNames.ts';

const warnedRegexPatterns = new Set<string>();

export interface ConditionEvalResult {
  matched: boolean;
  expected: string;
  actual: string;
}

/**
 * Evaluate a single condition against parsed result
 */
export function evaluateCondition(
  condition: ConditionData,
  parsed: ParseResult | null,
  title: string,
  patternMatches?: Map<string, boolean>
): ConditionEvalResult {
  switch (condition.type) {
    case 'release_title':
      return evaluatePattern(condition, title, patternMatches);

    case 'language':
      return evaluateLanguage(condition, parsed);

    case 'source':
      return evaluateSource(condition, parsed);

    case 'resolution':
      return evaluateResolution(condition, parsed);

    case 'quality_modifier':
      return evaluateQualityModifier(condition, parsed);

    case 'release_type':
      return evaluateReleaseType(condition, parsed);

    case 'year':
      return evaluateYear(condition, parsed);

    case 'edition':
      return evaluateEdition(condition, parsed, title, patternMatches);

    case 'release_group':
      return evaluateReleaseGroup(condition, parsed, title, patternMatches);

    // These require additional data we don't have
    case 'indexer_flag':
      return {
        matched: false,
        expected: 'Indexer flags',
        actual: 'N/A (no indexer data)',
      };
    case 'size':
      return {
        matched: false,
        expected: 'File size range',
        actual: 'N/A (no file data)',
      };

    default:
      return { matched: false, expected: 'Unknown', actual: 'Unknown' };
  }
}

/**
 * Evaluate regex pattern against title using pre-computed pattern matches
 */
function evaluatePattern(
  condition: ConditionData,
  title: string,
  patternMatches?: Map<string, boolean>
): ConditionEvalResult {
  if (!condition.patterns || condition.patterns.length === 0) {
    return { matched: false, expected: 'No patterns defined', actual: title };
  }

  const patternStrs = condition.patterns.map((p) => p.pattern);
  const expected = patternStrs.join(' OR ');

  for (const pattern of condition.patterns) {
    // Use pre-computed pattern matches if available
    if (patternMatches) {
      const matched = patternMatches.get(pattern.pattern);
      if (matched === true) {
        return {
          matched: true,
          expected,
          actual: `Matched: ${pattern.pattern}`,
        };
      }
      if (matched === false) {
        continue;
      }
    }

    // Fallback to JS regex (may not work for .NET-specific patterns)
    try {
      const regex = new RegExp(pattern.pattern, 'i');
      if (regex.test(title)) {
        return {
          matched: true,
          expected,
          actual: `Matched: ${pattern.pattern}`,
        };
      }
    } catch {
      if (!warnedRegexPatterns.has(pattern.pattern)) {
        warnedRegexPatterns.add(pattern.pattern);
        console.warn(`[Evaluator] Invalid JS regex skipped: ${pattern.pattern}`);
      }
    }
  }
  return { matched: false, expected, actual: 'No match' };
}

/**
 * Evaluate language condition
 */
function evaluateLanguage(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.languages || condition.languages.length === 0) {
    return { matched: false, expected: 'No languages defined', actual: 'N/A' };
  }

  if (!parsed) {
    const expected = condition.languages.map((lang) => (lang.except ? `NOT ${lang.name}` : lang.name)).join(' OR ');
    return { matched: false, expected, actual: 'N/A (parse unavailable)' };
  }

  const parsedLangNames = parsed.languages.map((l) => languageNames[l] || 'Unknown');
  const actual = parsedLangNames.length > 0 ? parsedLangNames.join(', ') : 'None detected';

  const expectedParts: string[] = [];
  for (const lang of condition.languages) {
    if (lang.except) {
      expectedParts.push(`NOT ${lang.name}`);
    } else {
      expectedParts.push(lang.name);
    }
  }
  const expected = expectedParts.join(' OR ');

  for (const lang of condition.languages) {
    const langEnum = resolveLanguageEnum(lang.name);
    if (langEnum === null) continue;

    const hasLanguage = parsed.languages.includes(langEnum);

    if (lang.except) {
      if (hasLanguage) return { matched: false, expected, actual };
    } else {
      if (hasLanguage) return { matched: true, expected, actual };
    }
  }

  const onlyExcepts = condition.languages.every((l) => l.except);
  if (onlyExcepts) return { matched: true, expected, actual };

  return { matched: false, expected, actual };
}

/**
 * Evaluate source condition (Bluray, WebDL, etc.)
 */
function evaluateSource(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.sources || condition.sources.length === 0) {
    return { matched: false, expected: 'No sources defined', actual: 'N/A' };
  }

  if (!parsed) {
    return {
      matched: false,
      expected: condition.sources.join(' OR '),
      actual: 'N/A (parse unavailable)',
    };
  }

  const actual = sourceNames[parsed.source] || 'unknown';
  const modifier = modifierNames[parsed.modifier] || 'none';
  const expected = condition.sources.join(' OR ');
  const matched = condition.sources.some((s) => sourceMatchesExpected(s, actual, modifier));

  return { matched, expected, actual };
}

/**
 * Evaluate resolution condition
 */
function evaluateResolution(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.resolutions || condition.resolutions.length === 0) {
    return {
      matched: false,
      expected: 'No resolutions defined',
      actual: 'N/A',
    };
  }

  if (!parsed) {
    return {
      matched: false,
      expected: condition.resolutions.join(' OR '),
      actual: 'N/A (parse unavailable)',
    };
  }

  const actual = resolutionNames[parsed.resolution] || 'unknown';
  const expected = condition.resolutions.join(' OR ');
  const matched = condition.resolutions.some((r) => normalizeConditionValue(r) === normalize(actual));

  return { matched, expected, actual };
}

/**
 * Evaluate quality modifier condition (Remux, etc.)
 */
function evaluateQualityModifier(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.qualityModifiers || condition.qualityModifiers.length === 0) {
    return { matched: false, expected: 'No modifiers defined', actual: 'N/A' };
  }

  if (!parsed) {
    return {
      matched: false,
      expected: condition.qualityModifiers.join(' OR '),
      actual: 'N/A (parse unavailable)',
    };
  }

  const actual = modifierNames[parsed.modifier] || 'none';
  const expected = condition.qualityModifiers.join(' OR ');
  const matched = condition.qualityModifiers.some((m) => normalizeConditionValue(m) === normalize(actual));

  return { matched, expected, actual };
}

/**
 * Evaluate release type condition (single_episode, season_pack, etc.)
 */
function evaluateReleaseType(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.releaseTypes || condition.releaseTypes.length === 0) {
    return {
      matched: false,
      expected: 'No release types defined',
      actual: 'N/A',
    };
  }

  const expected = condition.releaseTypes.join(' OR ');

  if (!parsed?.episode) {
    return { matched: false, expected, actual: 'N/A (not a series)' };
  }

  const actual = releaseTypeNames[parsed.episode.releaseType] || 'unknown';
  const matched = condition.releaseTypes.some((t) => normalizeConditionValue(t) === normalize(actual));

  return { matched, expected, actual };
}

/**
 * Evaluate year condition
 */
function evaluateYear(condition: ConditionData, parsed: ParseResult | null): ConditionEvalResult {
  if (!condition.years) {
    return { matched: false, expected: 'No year range defined', actual: 'N/A' };
  }

  if (!parsed) {
    const { minYear, maxYear } = condition.years;
    const expectedParts: string[] = [];
    if (minYear !== null) expectedParts.push(`>= ${minYear}`);
    if (maxYear !== null) expectedParts.push(`<= ${maxYear}`);
    return {
      matched: false,
      expected: expectedParts.join(' AND ') || 'Any year',
      actual: 'N/A (parse unavailable)',
    };
  }

  const { minYear, maxYear } = condition.years;
  const expectedParts: string[] = [];
  if (minYear !== null) expectedParts.push(`>= ${minYear}`);
  if (maxYear !== null) expectedParts.push(`<= ${maxYear}`);
  const expected = expectedParts.join(' AND ') || 'Any year';

  const year = parsed.year;
  if (!year || year === 0) {
    return { matched: false, expected, actual: 'No year detected' };
  }

  const actual = String(year);

  if (minYear !== null && year < minYear) {
    return { matched: false, expected, actual };
  }
  if (maxYear !== null && year > maxYear) {
    return { matched: false, expected, actual };
  }

  return { matched: true, expected, actual };
}

/**
 * Evaluate edition condition
 * Matches patterns against the PARSED edition only (not full title)
 */
function evaluateEdition(
  condition: ConditionData,
  parsed: ParseResult | null,
  title: string,
  patternMatches?: Map<string, boolean>
): ConditionEvalResult {
  if (!condition.patterns || condition.patterns.length === 0) {
    return { matched: false, expected: 'No patterns defined', actual: 'N/A' };
  }

  const actual = parsed?.edition || 'None detected';
  const patternStrs = condition.patterns.map((p) => p.pattern);
  const expected = patternStrs.join(' OR ');

  // Primary behavior: parsed edition check
  if (parsed?.edition) {
    for (const pattern of condition.patterns) {
      try {
        const regex = new RegExp(pattern.pattern, 'i');
        if (regex.test(parsed.edition)) {
          return { matched: true, expected, actual };
        }
      } catch {
        if (!warnedRegexPatterns.has(pattern.pattern)) {
          warnedRegexPatterns.add(pattern.pattern);
          console.warn(`[Evaluator] Invalid JS regex skipped: ${pattern.pattern}`);
        }
      }
    }
  }

  // Fallback: when edition is unavailable, attempt title pattern matching.
  const fallback = evaluatePattern(condition, title, patternMatches);
  if (fallback.matched) {
    return {
      matched: true,
      expected,
      actual: `Fallback title match (${fallback.actual})`,
    };
  }

  if (!parsed) {
    return {
      matched: false,
      expected,
      actual: 'N/A (parse unavailable)',
    };
  }

  return { matched: false, expected, actual };
}

function evaluateReleaseGroup(
  condition: ConditionData,
  parsed: ParseResult | null,
  title: string,
  patternMatches?: Map<string, boolean>
): ConditionEvalResult {
  if (!condition.patterns || condition.patterns.length === 0) {
    return { matched: false, expected: 'No patterns defined', actual: 'N/A' };
  }

  const actual = parsed?.releaseGroup || 'None detected';
  const patternStrs = condition.patterns.map((p) => p.pattern);
  const expected = patternStrs.join(' OR ');

  // Primary behavior: parsed release-group check
  if (parsed?.releaseGroup) {
    for (const pattern of condition.patterns) {
      try {
        const regex = new RegExp(pattern.pattern, 'i');
        if (regex.test(parsed.releaseGroup)) {
          return { matched: true, expected, actual };
        }
      } catch {
        if (!warnedRegexPatterns.has(pattern.pattern)) {
          warnedRegexPatterns.add(pattern.pattern);
          console.warn(`[Evaluator] Invalid JS regex skipped: ${pattern.pattern}`);
        }
      }
    }
  }

  // Fallback: when release-group is unavailable, attempt title pattern matching.
  const fallback = evaluatePattern(condition, title, patternMatches);
  if (fallback.matched) {
    return {
      matched: true,
      expected,
      actual: `Fallback title match (${fallback.actual})`,
    };
  }

  if (!parsed) {
    return {
      matched: false,
      expected,
      actual: 'N/A (parse unavailable)',
    };
  }

  return { matched: false, expected, actual };
}
