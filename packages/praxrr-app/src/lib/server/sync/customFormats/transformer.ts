/**
 * Custom Format Transformer
 * Transforms PCD custom format data to arr API format
 */

import type { SyncArrType } from '../mappings.ts';
import { sortConditions } from '#shared/pcd/conditions.ts';
import { transformCondition } from './transformerConditions.ts';
import type {
  ArrCustomFormat,
  ArrCustomFormatSpecification,
  CustomFormatTransformResult,
  PcdCustomFormat,
  SkippedCustomFormatCondition,
} from './transformerTypes.ts';

export type { ArrCustomFormat, PcdCondition, PcdCustomFormat } from './transformerTypes.ts';
export { normalizeCustomFormatForPreview } from './transformerPreview.ts';
export { fetchCustomFormatFromPcd } from './transformerFetch.ts';

/**
 * Transform a PCD custom format and report deterministic skipped conditions.
 */
export function transformCustomFormatWithDiagnostics(
  format: PcdCustomFormat,
  arrType: SyncArrType
): CustomFormatTransformResult {
  const specifications: ArrCustomFormatSpecification[] = [];
  const skippedConditions: SkippedCustomFormatCondition[] = [];

  for (const condition of sortConditions(format.conditions)) {
    const transformed = transformCondition(condition, arrType);
    if (transformed.specification) {
      specifications.push(transformed.specification);
    } else if (transformed.skipReason) {
      skippedConditions.push({
        name: condition.name,
        type: condition.type,
        reason: transformed.skipReason,
      });
    }
  }

  const result: ArrCustomFormat = {
    name: format.name,
    specifications,
  };

  if (format.includeInRename) {
    result.includeCustomFormatWhenRenaming = true;
  }

  return {
    format: result,
    skippedConditions,
  };
}
