/**
 * Shared filter types for both backend and frontend
 * Defines all available filter fields for upgrade filtering
 */

import { uuid } from '../utils/uuid.ts';
import { filterFields } from './filterFields.ts';
import type { FilterConfig, FilterGroup, FilterMode, FilterRule } from './filterTypes.ts';

export type {
  FilterBackoffSettings,
  FilterBackoffState,
  FilterConfig,
  FilterGroup,
  FilterMode,
  FilterRule,
  UpgradeConfig,
} from './filterTypes.ts';
export { filterFields, getFilterField } from './filterFields.ts';
export { evaluateGroup, evaluateRule, isGroup, isRule } from './filterEvaluation.ts';

export const filterModes: { id: FilterMode; label: string; description: string }[] = [
  {
    id: 'round_robin',
    label: 'Round Robin',
    description: 'Cycle through filters in order, one per run',
  },
  {
    id: 'random',
    label: 'Random Shuffle',
    description: 'Shuffle filters, cycle through all before repeating',
  },
];

/**
 * Create an empty filter group
 */
export function createEmptyGroup(): FilterGroup {
  return {
    type: 'group',
    match: 'all',
    children: [],
  };
}

/**
 * Create a default filter group with upgradinatorr-style rules:
 * - monitored is true
 * - minimum_availability has reached released
 */
function createDefaultGroup(): FilterGroup {
  return {
    type: 'group',
    match: 'all',
    children: [
      {
        type: 'rule',
        field: 'monitored',
        operator: 'is',
        value: true,
      },
      {
        type: 'rule',
        field: 'minimum_availability',
        operator: 'gte',
        value: 'released',
      },
    ],
  };
}

/**
 * Create a filter config with sensible defaults (upgradinatorr-style)
 */
export function createEmptyFilterConfig(name: string = 'New Filter'): FilterConfig {
  return {
    id: uuid(),
    name,
    enabled: true,
    group: createDefaultGroup(),
    selector: 'random',
    count: 2,
    cutoff: 100,
  };
}

/**
 * Create an empty filter rule with defaults
 */
export function createEmptyRule(): FilterRule {
  const firstField = filterFields[0];
  return {
    type: 'rule',
    field: firstField.id,
    operator: firstField.operators[0].id,
    value: firstField.values?.[0]?.value ?? null,
  };
}
