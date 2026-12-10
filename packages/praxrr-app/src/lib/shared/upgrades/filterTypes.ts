/**
 * Shared filter type definitions for upgrade filtering
 */

export interface FilterOperator {
  id: string;
  label: string;
  description?: string;
}

export type FilterValueType = string | number | boolean | null;

export interface FilterValue {
  value: FilterValueType;
  label: string;
}

export interface FilterField {
  id: string;
  label: string;
  description: string;
  operators: FilterOperator[];
  valueType: 'boolean' | 'select' | 'text' | 'number' | 'date';
  values?: FilterValue[];
}

export interface FilterRule {
  type: 'rule';
  field: string;
  operator: string;
  value: FilterValueType;
}

export interface FilterGroup {
  type: 'group';
  match: 'all' | 'any';
  children: (FilterRule | FilterGroup)[];
}

export interface FilterConfig {
  id: string;
  name: string;
  enabled: boolean;
  group: FilterGroup;
  selector: string;
  count: number;
  cutoff: number;
  // Cooldown is handled via filter-level tags (praxrr-{filterId})
  // Future: cooldownMode?: 'basic' | 'advanced' for adaptive backoff
}

export type FilterMode = 'round_robin' | 'random';

export interface UpgradeConfig {
  id?: number;
  arrInstanceId: number;
  enabled: boolean;
  dryRun: boolean;
  schedule: number; // minutes
  filterMode: FilterMode;
  filters: FilterConfig[];
  currentFilterIndex: number;
  lastRunAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}
