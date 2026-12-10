/**
 * Entity Deserialization: reference pre-checks and skipped-reference helpers shared by the
 * custom format and quality profile deserializers.
 */

import type { PCDCache } from '#pcd/index.ts';
import { getCache, ValidationError } from '#pcd/index.ts';
import type { ConditionData } from '#shared/pcd/display.ts';

interface ReferenceSet {
  /** Human label used in the error message, e.g. "custom format". */
  label: string;
  table: 'custom_formats' | 'regular_expressions' | 'qualities' | 'languages';
  names: string[];
}

export function requireFreshCache(databaseId: number): PCDCache {
  const freshCache = getCache(databaseId);
  if (!freshCache) throw new Error('Database cache not available');
  return freshCache;
}

/** Condition types whose regex the condition writer stores in `condition_patterns`. */
const PATTERN_CONDITION_TYPES: Record<string, true> = { release_title: true, release_group: true, edition: true };

/** Regex names the condition writer stores: pattern condition types only. */
export function conditionRegexNames(condition: ConditionData): string[] {
  if (PATTERN_CONDITION_TYPES[condition.type] !== true) return [];
  return (condition.patterns ?? []).map((pattern) => pattern.name);
}

/** Language names the condition writer stores in `condition_languages`: `language` type only. */
export function conditionLanguageNames(condition: ConditionData): string[] {
  if (condition.type !== 'language') return [];
  return (condition.languages ?? []).map((language) => language.name);
}

/**
 * Repo base import only: the subset of `names` the import skipped because a user entity already
 * holds the name (`skipped`, exact names). A base-layer reference to a skipped entity can never be
 * written, so the caller drops just those references, logged, instead of failing the whole
 * link/sync. Matching is exact, so any other missing name, including a case typo, still reaches
 * the reference pre-check and fails the same way on link and on sync.
 */
export function skippedReferences(skipped: ReadonlySet<string> | undefined, names: string[]): Set<string> {
  return new Set(skipped ? names.filter((name) => skipped.has(name)) : []);
}

/**
 * Throw a {@link ValidationError} naming every referenced entity absent from `cache`.
 *
 * Matching is exact (case-sensitive), the same semantics as the name-based foreign keys the later
 * write steps insert into. Callers pass the cache current at the time of the entity write, so a
 * dependency created earlier in the same bundle resolves.
 */
export async function assertReferencesExist(
  cache: PCDCache,
  entityLabel: string,
  entityName: string,
  references: ReferenceSet[]
): Promise<void> {
  const missing: string[] = [];
  for (const { label, table, names } of references) {
    const wanted = [...new Set(names)];
    if (wanted.length === 0) continue;
    const rows = await cache.kb.selectFrom(table).select('name').where('name', 'in', wanted).execute();
    const found = new Set(rows.map((row) => row.name));
    for (const name of wanted) {
      if (!found.has(name)) missing.push(`${label} "${name}"`);
    }
  }
  if (missing.length > 0) {
    throw new ValidationError(`Cannot import ${entityLabel} "${entityName}": missing ${missing.join(', ')}`);
  }
}
