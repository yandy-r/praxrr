/**
 * Custom Format Transformer types
 * Shared PCD and arr API shapes for the custom format transformer
 */

export interface ArrCustomFormatSpecification {
  name: string;
  implementation: string;
  negate: boolean;
  required: boolean;
  fields: { name: string; value: unknown }[];
}

export interface ArrCustomFormat {
  id?: number;
  name: string;
  includeCustomFormatWhenRenaming?: boolean;
  specifications: ArrCustomFormatSpecification[];
}

export interface SkippedCustomFormatCondition {
  name: string;
  type: string;
  reason: string;
}

export interface CustomFormatTransformResult {
  format: ArrCustomFormat;
  skippedConditions: SkippedCustomFormatCondition[];
}

export interface PcdCustomFormat {
  id: number;
  name: string;
  includeInRename: boolean;
  conditions: PcdCondition[];
}

export interface PcdCondition {
  name: string;
  type: string;
  arrType: string; // 'radarr', 'sonarr', 'all'
  negate: boolean;
  required: boolean;
  // Type-specific data
  patterns?: { name: string; pattern: string }[];
  languages?: { name: string; except: boolean }[];
  sources?: string[];
  resolutions?: string[];
  qualityModifiers?: string[];
  releaseTypes?: string[];
  indexerFlags?: string[];
  size?: { minBytes: number | null; maxBytes: number | null };
  years?: { minYear: number | null; maxYear: number | null };
}

export interface ConditionTransformResult {
  specification: ArrCustomFormatSpecification | null;
  skipReason: string | null;
}
