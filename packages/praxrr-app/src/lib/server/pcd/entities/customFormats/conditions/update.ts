/**
 * Update custom format conditions
 *
 * This mutation handles:
 * - Deleting removed conditions
 * - Inserting new conditions (from drafts with negative IDs)
 * - Updating existing conditions
 */

import type { PCDCache } from '#pcd/index.ts';
import { writeOperation, type OperationLayer, type WriteResult } from '#pcd/index.ts';
import type { ConditionData } from '#shared/pcd/display.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { logger } from '#logger/logger.ts';
import { deepEquals } from '#shared/utils/deepEquals.ts';
import { esc, generateConditionValueDeleteSql, generateConditionValueSql } from './conditionSql.ts';
import {
  baseSnapshot,
  getConditionFingerprint,
  getConditionValues,
  getRegexDependencies,
  normalizeArrType,
} from './conditionSnapshot.ts';

interface UpdateConditionsOptions {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  /** The custom format name */
  formatName: string;
  /** Current conditions from the database (for comparison) */
  originalConditions: ConditionData[];
  /** The new/modified conditions from the client */
  conditions: ConditionData[];
}

/**
 * Update conditions for a custom format
 *
 * Strategy:
 * 1. Find conditions to delete (in original but not in new)
 * 2. Find conditions to add (new conditions not in original)
 * 3. Find conditions to update (names that exist in both)
 */
export async function updateConditions(options: UpdateConditionsOptions) {
  const { databaseId, layer, formatName, originalConditions, conditions } = options;

  // Validate unique condition names (case-insensitive)
  const normalizedNames = conditions.map((c) => c.name.trim().toLowerCase());
  const uniqueNames = new Set(normalizedNames);
  if (uniqueNames.size !== normalizedNames.length) {
    throw new Error('Condition names must be unique');
  }

  const typeFieldMap: Record<string, { field: keyof ConditionData; label: string } | null> = {
    release_title: { field: 'patterns', label: 'pattern' },
    release_group: { field: 'patterns', label: 'pattern' },
    edition: { field: 'patterns', label: 'pattern' },
    language: { field: 'languages', label: 'language' },
    source: { field: 'sources', label: 'source' },
    resolution: { field: 'resolutions', label: 'resolution' },
    quality_modifier: { field: 'qualityModifiers', label: 'quality modifier' },
    release_type: { field: 'releaseTypes', label: 'release type' },
    indexer_flag: { field: 'indexerFlags', label: 'indexer flag' },
    size: null,
    year: null,
  };

  for (const condition of conditions) {
    const mapping = typeFieldMap[condition.type] ?? null;
    if (!mapping) continue;
    const values = condition[mapping.field] as unknown[] | undefined;
    if (Array.isArray(values) && values.length > 1) {
      throw new Error(`Condition "${condition.name}" must have a single ${mapping.label}`);
    }
  }

  // Get names of conditions to keep
  const newConditionNames = new Set(conditions.map((c) => c.name));
  const originalConditionNames = new Set(originalConditions.map((c) => c.name));

  const conditionOps: Array<{
    description: string;
    queries: Array<{ sql: string; parameters: unknown[]; query: never }>;
    desiredState: Record<string, unknown>;
    summary: string;
    title: string;
    changedFields: string[];
    groupId?: string;
    dependsOn?: Array<{ entity: string; key: string; value: string }>;
  }> = [];

  // 1. Delete removed conditions (cascade will handle type-specific tables)
  const conditionsToDelete = originalConditions.filter((c) => !newConditionNames.has(c.name));
  const newConditions = conditions.filter((c) => !originalConditionNames.has(c.name));

  // Renames are emitted as delete+add. Group matching pairs so align drops both together.
  const groupedDeleteByName = new Map<string, string>();
  const groupedAddByName = new Map<string, string>();
  const newConditionsByFingerprint = new Map<string, ConditionData[]>();

  for (const condition of newConditions) {
    const fingerprint = getConditionFingerprint(condition);
    const existing = newConditionsByFingerprint.get(fingerprint) ?? [];
    existing.push(condition);
    newConditionsByFingerprint.set(fingerprint, existing);
  }

  for (const condition of conditionsToDelete) {
    const fingerprint = getConditionFingerprint(condition);
    const candidates = newConditionsByFingerprint.get(fingerprint);
    if (!candidates || candidates.length === 0) continue;

    const match = candidates.shift();
    if (!match) continue;

    const groupId = uuid();
    groupedDeleteByName.set(condition.name, groupId);
    groupedAddByName.set(match.name, groupId);
  }

  for (const condition of conditionsToDelete) {
    const deleteQueries = [
      {
        sql: `DELETE FROM custom_format_conditions
	WHERE custom_format_name = '${esc(formatName)}'
	  AND name = '${esc(condition.name)}'
	  AND type = '${esc(condition.type)}'
	  AND arr_type = '${esc(condition.arrType ?? 'all')}'
	  AND negate = ${condition.negate ? 1 : 0}
	  AND required = ${condition.required ? 1 : 0}`,
        parameters: [],
        query: {} as never,
      },
    ];

    conditionOps.push({
      description: `delete-condition-${formatName}-${condition.name}`,
      queries: deleteQueries,
      desiredState: {
        conditions: {
          removed: [
            {
              name: condition.name,
              base: baseSnapshot(condition),
              values: getConditionValues(condition),
            },
          ],
        },
      },
      summary: 'Remove custom format condition',
      title: `Remove condition "${condition.name}" from "${formatName}"`,
      changedFields: ['conditions', `condition:${condition.name}`],
      groupId: groupedDeleteByName.get(condition.name),
    });
  }

  // 2. Handle new conditions (names not in original)
  for (const condition of newConditions) {
    const insertQueries: Array<{ sql: string; parameters: unknown[]; query: never }> = [];

    // Insert the base condition
    insertQueries.push({
      sql: `INSERT INTO custom_format_conditions (custom_format_name, name, type, arr_type, negate, required)
VALUES ('${esc(formatName)}', '${esc(condition.name)}', '${esc(condition.type)}', '${esc(condition.arrType ?? 'all')}', ${condition.negate ? 1 : 0}, ${condition.required ? 1 : 0})`,
      parameters: [],
      query: {} as never,
    });

    // Insert type-specific data
    const valueSqls = generateConditionValueSql(formatName, condition.name, condition);
    for (const sql of valueSqls) {
      insertQueries.push({
        sql,
        parameters: [],
        query: {} as never,
      });
    }

    const regexDependencies = getRegexDependencies(condition);

    conditionOps.push({
      description: `add-condition-${formatName}-${condition.name}`,
      queries: insertQueries,
      desiredState: {
        conditions: {
          added: [
            {
              name: condition.name,
              base: baseSnapshot(condition),
              values: getConditionValues(condition),
            },
          ],
        },
      },
      summary: 'Add custom format condition',
      title: `Add condition "${condition.name}" to "${formatName}"`,
      changedFields: ['conditions', `condition:${condition.name}`],
      groupId: groupedAddByName.get(condition.name),
      dependsOn: regexDependencies.map((name) => ({
        entity: 'regular_expression',
        key: 'regular_expression_name',
        value: name,
      })),
    });
  }

  // 3. Handle updated conditions (names that exist in both)
  const existingConditions = conditions.filter((c) => originalConditionNames.has(c.name));
  const updatedConditions: ConditionData[] = [];
  for (const condition of existingConditions) {
    const original = originalConditions.find((c) => c.name === condition.name);
    if (!original) continue;

    const originalArrType = normalizeArrType(original);
    const nextArrType = normalizeArrType(condition);

    // Check if base condition changed
    const baseChanged =
      original.type !== condition.type ||
      originalArrType !== nextArrType ||
      original.negate !== condition.negate ||
      original.required !== condition.required;

    // For type-specific data, if type changed, delete old and insert new
    // If type same but values changed, also delete and insert
    const typeChanged = original.type !== condition.type;
    const valuesChanged = !deepEquals(getConditionValues(original), getConditionValues(condition));

    if (!baseChanged && !valuesChanged) {
      continue;
    }

    updatedConditions.push(condition);

    const updateQueries: Array<{ sql: string; parameters: unknown[]; query: never }> = [];

    if (baseChanged) {
      const setParts: string[] = [];
      if (original.type !== condition.type) {
        setParts.push(`type = '${esc(condition.type)}'`);
      }
      if (originalArrType !== nextArrType) {
        setParts.push(`arr_type = '${esc(nextArrType)}'`);
      }
      if (original.negate !== condition.negate) {
        setParts.push(`negate = ${condition.negate ? 1 : 0}`);
      }
      if (original.required !== condition.required) {
        setParts.push(`required = ${condition.required ? 1 : 0}`);
      }

      if (setParts.length > 0) {
        updateQueries.push({
          sql: `UPDATE custom_format_conditions
SET ${setParts.join(', ')}
WHERE custom_format_name = '${esc(formatName)}'
  AND name = '${esc(condition.name)}'
  AND type = '${esc(original.type)}'
  AND arr_type = '${esc(originalArrType)}'
  AND negate = ${original.negate ? 1 : 0}
  AND required = ${original.required ? 1 : 0}`,
          parameters: [],
          query: {} as never,
        });
      }
    }

    if (typeChanged || valuesChanged) {
      // Delete old type-specific data based on original values
      const deleteSqls = generateConditionValueDeleteSql(formatName, condition.name, original);
      for (const sql of deleteSqls) {
        updateQueries.push({
          sql,
          parameters: [],
          query: {} as never,
        });
      }

      // Insert new type-specific data
      const valueSqls = generateConditionValueSql(formatName, condition.name, condition);
      for (const sql of valueSqls) {
        updateQueries.push({
          sql,
          parameters: [],
          query: {} as never,
        });
      }
    }

    const regexDependencies = getRegexDependencies(condition);

    conditionOps.push({
      description: `update-condition-${formatName}-${condition.name}`,
      queries: updateQueries,
      desiredState: {
        conditions: {
          updated: [
            {
              name: condition.name,
              base: {
                from: baseSnapshot(original),
                to: baseSnapshot(condition),
              },
              values: {
                from: getConditionValues(original),
                to: getConditionValues(condition),
              },
            },
          ],
        },
      },
      summary: 'Update custom format condition',
      title: `Update condition "${condition.name}" on "${formatName}"`,
      changedFields: ['conditions', `condition:${condition.name}`],
      dependsOn: regexDependencies.map((name) => ({
        entity: 'regular_expression',
        key: 'regular_expression_name',
        value: name,
      })),
    });
  }

  // If no changes, return success without writing
  if (conditionOps.length === 0) {
    return { success: true };
  }

  // Log what's being changed
  await logger.info(`Save conditions for custom format "${formatName}"`, {
    source: 'CustomFormat',
    meta: {
      formatName,
      deleted: conditionsToDelete.length,
      added: newConditions.length,
      updated: updatedConditions.length,
    },
  });

  let lastResult: WriteResult | null = null;

  for (const op of conditionOps) {
    const result = await writeOperation({
      databaseId,
      layer,
      description: op.description,
      queries: op.queries,
      desiredState: op.desiredState,
      metadata: {
        operation: 'update',
        entity: 'custom_format',
        name: formatName,
        stableKey: { key: 'custom_format_name', value: formatName },
        changedFields: op.changedFields,
        summary: op.summary,
        title: op.title,
        ...(op.groupId ? { groupId: op.groupId } : {}),
        ...(op.dependsOn && op.dependsOn.length > 0 ? { dependsOn: op.dependsOn } : {}),
      },
    });

    if (!result.success) {
      return result;
    }

    lastResult = result;
  }

  return lastResult ?? { success: true };
}
