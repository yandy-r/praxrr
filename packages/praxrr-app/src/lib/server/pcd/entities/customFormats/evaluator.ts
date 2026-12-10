/**
 * Custom format condition evaluator
 * Evaluates conditions against parsed release titles
 */

import type { ParseResult } from '#lib/server/utils/arr/parser/types.ts';
import type {
  ConditionData,
  ConditionResult,
  CustomFormatWithConditions,
  EvaluationResult,
  ParsedInfo,
} from '#shared/pcd/display.ts';
import { evaluateCondition } from './conditionEvaluators.ts';
import { languageNames, modifierNames, releaseTypeNames, resolutionNames, sourceNames } from './evaluatorNames.ts';

/**
 * Extract all unique regex patterns from custom format conditions
 * These are patterns that need to be matched against release titles
 */
export function extractAllPatterns(customFormats: CustomFormatWithConditions[]): string[] {
  const patterns = new Set<string>();

  for (const cf of customFormats) {
    for (const condition of cf.conditions) {
      // Pattern-based conditions: release_title, edition, release_group
      if (condition.patterns) {
        for (const p of condition.patterns) {
          if (p.pattern) {
            patterns.add(p.pattern);
          }
        }
      }
    }
  }

  return Array.from(patterns);
}

/**
 * Get serializable parsed info for frontend display
 */
export function getParsedInfo(parsed: ParseResult): ParsedInfo {
  return {
    source: sourceNames[parsed.source] || 'Unknown',
    resolution: resolutionNames[parsed.resolution] || 'Unknown',
    modifier: modifierNames[parsed.modifier] || 'None',
    languages: parsed.languages.map((l) => languageNames[l] || 'Unknown'),
    releaseGroup: parsed.releaseGroup,
    year: parsed.year,
    edition: parsed.edition,
    releaseType: parsed.episode ? releaseTypeNames[parsed.episode.releaseType] || 'Unknown' : null,
  };
}

export function evaluateCustomFormatWithoutParse(
  conditions: ConditionData[],
  title: string,
  patternMatches?: Map<string, boolean>
): EvaluationResult {
  return evaluateCustomFormatInternal(conditions, null, title, patternMatches);
}

/**
 * Evaluate all conditions for a custom format against a parsed release
 *
 * Custom format matching logic (matches Radarr/Sonarr behavior):
 * - Conditions are grouped by type (release_title, resolution, source, etc.)
 * - Between types → AND: every type must pass
 * - Within a type → OR: any condition can satisfy it
 * - Required modifier: turns that type's logic from OR to AND
 *   (if any condition in a type is required, ALL required conditions must pass)
 *
 * @param conditions - The conditions to evaluate
 * @param parsed - The parsed release result
 * @param title - The release title
 * @param patternMatches - Pre-computed pattern matches from .NET regex (optional)
 */
export function evaluateCustomFormat(
  conditions: ConditionData[],
  parsed: ParseResult,
  title: string,
  patternMatches?: Map<string, boolean>
): EvaluationResult {
  return evaluateCustomFormatInternal(conditions, parsed, title, patternMatches);
}

function evaluateCustomFormatInternal(
  conditions: ConditionData[],
  parsed: ParseResult | null,
  title: string,
  patternMatches?: Map<string, boolean>
): EvaluationResult {
  const results: ConditionResult[] = [];

  for (const condition of conditions) {
    const evalResult = evaluateCondition(condition, parsed, title, patternMatches);
    const passes = condition.negate ? !evalResult.matched : evalResult.matched;

    results.push({
      conditionName: condition.name,
      conditionType: condition.type,
      matched: evalResult.matched,
      required: condition.required,
      negate: condition.negate,
      passes,
      expected: evalResult.expected,
      actual: evalResult.actual,
    });
  }

  // Group results by condition type
  const typeGroups = new Map<string, ConditionResult[]>();
  for (const result of results) {
    if (!typeGroups.has(result.conditionType)) {
      typeGroups.set(result.conditionType, []);
    }
    typeGroups.get(result.conditionType)!.push(result);
  }

  // Evaluate each type group
  // Between types → AND: every type must pass
  // Within a type:
  //   - If any condition is required: ALL required must pass (AND), optional ignored
  //   - If no conditions are required: at least ONE must pass (OR)
  let allTypesPass = true;

  for (const [, groupResults] of typeGroups) {
    const requiredInGroup = groupResults.filter((r) => r.required);

    let typeGroupPasses: boolean;
    if (requiredInGroup.length > 0) {
      // AND logic: all required conditions must pass
      typeGroupPasses = requiredInGroup.every((r) => r.passes);
    } else {
      // OR logic: at least one condition must pass
      typeGroupPasses = groupResults.some((r) => r.passes);
    }

    if (!typeGroupPasses) {
      allTypesPass = false;
      break;
    }
  }

  return {
    matches: allTypesPass,
    conditions: results,
  };
}
