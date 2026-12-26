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
  /** User-set backoff limits; absent means the defaults (see backoff.ts) */
  backoffSettings?: FilterBackoffSettings;
  /** Server-owned adaptive backoff state (see backoff.ts); absent until the filter first runs */
  backoff?: FilterBackoffState;
}

export interface FilterBackoffSettings {
  /** False runs every turn on the base schedule, however often it finds nothing */
  enabled: boolean;
  /** Empty runs in a row before the filter backs off */
  emptyRunThreshold: number;
  /** Cap on the base-schedule multiplier */
  maxMultiplier: number;
  /** Cap on the wait between runs, in minutes */
  maxDelayMinutes: number;
}

export interface FilterBackoffState {
  /** Items the filter matched on its last turn */
  lastMatchedCount: number;
  /** Consecutive empty runs */
  emptyRunCount: number;
  /** Current multiplier on the base schedule (1 = not backed off) */
  backoffMultiplier: number;
  /** True while the filter's turns are skipped */
  sleeping: boolean;
  /** ISO time the filter may run again when sleeping */
  nextRunAt: string | null;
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
