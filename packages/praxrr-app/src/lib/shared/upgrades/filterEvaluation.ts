/**
 * Filter evaluation: type guards and rule/group evaluation against items
 */

import { availabilityOrder } from './filterFields.ts';
import type { FilterGroup, FilterRule } from './filterTypes.ts';

/**
 * Check if a child is a rule
 */
export function isRule(child: FilterRule | FilterGroup): child is FilterRule {
  return child.type === 'rule';
}

/**
 * Check if a child is a group
 */
export function isGroup(child: FilterRule | FilterGroup): child is FilterGroup {
  return child.type === 'group';
}

/**
 * Evaluate a single filter rule against an item
 */
export function evaluateRule(item: Record<string, unknown>, rule: FilterRule): boolean {
  const fieldValue = item[rule.field];
  const ruleValue = rule.value;

  // Handle null/undefined field values
  if (fieldValue === null || fieldValue === undefined) {
    // For 'is_not' or negation operators, null means "not equal" so return true
    if (['is_not', 'neq', 'not_contains'].includes(rule.operator)) {
      return true;
    }
    return false;
  }

  switch (rule.operator) {
    // Boolean operators
    case 'is':
      return fieldValue === ruleValue;
    case 'is_not':
      return fieldValue !== ruleValue;

    // Number operators
    case 'eq':
      if (typeof fieldValue === 'string' && typeof ruleValue === 'string') {
        return fieldValue.toLowerCase() === ruleValue.toLowerCase();
      }
      return fieldValue === ruleValue;
    case 'neq':
      if (typeof fieldValue === 'string' && typeof ruleValue === 'string') {
        return fieldValue.toLowerCase() !== ruleValue.toLowerCase();
      }
      return fieldValue !== ruleValue;
    // Text operators (case-insensitive)
    case 'contains': {
      const strField = String(fieldValue).toLowerCase();
      const strRule = String(ruleValue).toLowerCase();
      return strField.includes(strRule);
    }
    case 'not_contains': {
      const strField = String(fieldValue).toLowerCase();
      const strRule = String(ruleValue).toLowerCase();
      return !strField.includes(strRule);
    }
    case 'starts_with': {
      const strField = String(fieldValue).toLowerCase();
      const strRule = String(ruleValue).toLowerCase();
      return strField.startsWith(strRule);
    }
    case 'ends_with': {
      const strField = String(fieldValue).toLowerCase();
      const strRule = String(ruleValue).toLowerCase();
      return strField.endsWith(strRule);
    }

    // Ordinal operators (for fields like minimum_availability)
    case 'gte': {
      // Check if this is an ordinal field
      if (rule.field === 'minimum_availability') {
        const fieldOrdinal = availabilityOrder[fieldValue as string] ?? -1;
        const ruleOrdinal = availabilityOrder[ruleValue as string] ?? -1;
        return fieldOrdinal >= ruleOrdinal;
      }
      // Fall through to number comparison
      return typeof fieldValue === 'number' && typeof ruleValue === 'number' && fieldValue >= ruleValue;
    }
    case 'lte': {
      if (rule.field === 'minimum_availability') {
        const fieldOrdinal = availabilityOrder[fieldValue as string] ?? -1;
        const ruleOrdinal = availabilityOrder[ruleValue as string] ?? -1;
        return fieldOrdinal <= ruleOrdinal;
      }
      return typeof fieldValue === 'number' && typeof ruleValue === 'number' && fieldValue <= ruleValue;
    }
    case 'gt': {
      if (rule.field === 'minimum_availability') {
        const fieldOrdinal = availabilityOrder[fieldValue as string] ?? -1;
        const ruleOrdinal = availabilityOrder[ruleValue as string] ?? -1;
        return fieldOrdinal > ruleOrdinal;
      }
      return typeof fieldValue === 'number' && typeof ruleValue === 'number' && fieldValue > ruleValue;
    }
    case 'lt': {
      if (rule.field === 'minimum_availability') {
        const fieldOrdinal = availabilityOrder[fieldValue as string] ?? -1;
        const ruleOrdinal = availabilityOrder[ruleValue as string] ?? -1;
        return fieldOrdinal < ruleOrdinal;
      }
      return typeof fieldValue === 'number' && typeof ruleValue === 'number' && fieldValue < ruleValue;
    }

    // Date operators
    case 'before': {
      const fieldDate = new Date(fieldValue as string);
      const ruleDate = new Date(ruleValue as string);
      return fieldDate < ruleDate;
    }
    case 'after': {
      const fieldDate = new Date(fieldValue as string);
      const ruleDate = new Date(ruleValue as string);
      return fieldDate > ruleDate;
    }
    case 'in_last': {
      // ruleValue is number of days/hours depending on context
      const fieldDate = new Date(fieldValue as string);
      const now = new Date();
      const diffMs = now.getTime() - fieldDate.getTime();
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      return diffDays <= (ruleValue as number);
    }
    case 'not_in_last': {
      const fieldDate = new Date(fieldValue as string);
      const now = new Date();
      const diffMs = now.getTime() - fieldDate.getTime();
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      return diffDays > (ruleValue as number);
    }

    default:
      return false;
  }
}

/**
 * Evaluate a filter group against an item
 * Supports nested groups with AND/OR logic
 */
export function evaluateGroup(item: Record<string, unknown>, group: FilterGroup): boolean {
  if (group.children.length === 0) {
    // Empty group matches everything
    return true;
  }

  if (group.match === 'all') {
    // AND logic: all children must match
    return group.children.every((child) => {
      if (isRule(child)) {
        return evaluateRule(item, child);
      } else {
        return evaluateGroup(item, child);
      }
    });
  } else {
    // OR logic: any child must match
    return group.children.some((child) => {
      if (isRule(child)) {
        return evaluateRule(item, child);
      } else {
        return evaluateGroup(item, child);
      }
    });
  }
}
