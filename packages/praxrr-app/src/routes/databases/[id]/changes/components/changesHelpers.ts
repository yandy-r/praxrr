/**
 * Pure selection, formatting and date helpers for the database changes page.
 */

import { parseUTC } from '$shared/utils/dates';
import type { components } from '$api/v1.d.ts';
import type { DraftEntityChange } from './types';

type IncomingPreview = components['schemas']['IncomingPreview'];
export function buildSelectionKey(opIds: number[]): string {
  return [...opIds].sort((a, b) => a - b).join(',');
}

export function buildGroupMap(changes: DraftEntityChange[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const change of changes) {
    if (!change.groupId) continue;
    const list = map.get(change.groupId) ?? [];
    list.push(change.key);
    map.set(change.groupId, list);
  }
  return map;
}

export function getGroupKeys(change: DraftEntityChange, map: Map<string, string[]>): string[] {
  if (!change.groupId) return [change.key];
  return map.get(change.groupId) ?? [change.key];
}

export function buildDependencyMap(changes: DraftEntityChange[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const change of changes) {
    if (!change.requires || change.requires.length === 0) continue;
    map.set(
      change.key,
      change.requires.map((requirement) => requirement.key)
    );
  }
  return map;
}

export function buildAutoSelectedKeys(currentSelected: Set<string>, primaryKeys: Set<string>): Set<string> {
  const autoSelected = new Set<string>();
  for (const key of currentSelected) {
    if (!primaryKeys.has(key)) {
      autoSelected.add(key);
    }
  }
  return autoSelected;
}

export function getConflictOutcome(conflict: IncomingPreview['predictedConflicts'][number]): {
  label: string;
  variant: 'warning' | 'danger' | 'info';
} {
  if (conflict.kind === 'aligned') {
    return { label: 'Will auto-align (local change dropped)', variant: 'info' };
  }
  if (conflict.autoResolvable) {
    return { label: 'Will conflict — auto-overridden on pull', variant: 'warning' };
  }
  return { label: 'Will conflict — needs your decision', variant: 'danger' };
}

export function formatTitle(value: string): string {
  const trimmed = value.replace(/[_-]+/g, ' ').trim();
  return trimmed.replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatOperation(op: string | null): string {
  if (!op) return '-';
  return formatTitle(op);
}

export function getOperationClass(op: string | null): string {
  switch (op) {
    case 'create':
      return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
    case 'update':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200';
    case 'delete':
      return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
    default:
      return 'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200';
  }
}

export function formatEntity(entity: string | null): string {
  if (!entity) return '-';
  return formatTitle(entity);
}

export function parseDate(dateStr: string): Date | null {
  const parsed = parseUTC(dateStr) ?? new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function getDateSortValue(dateStr: string): number {
  const parsed = parseDate(dateStr);
  return parsed ? parsed.getTime() : Number.NEGATIVE_INFINITY;
}

export function formatDate(dateStr: string): string {
  const date = parseDate(dateStr);
  if (!date) return '-';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMs < 0) return date.toLocaleDateString();
  if (diffDays === 0) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours === 0) {
      const diffMins = Math.floor(diffMs / (1000 * 60));
      return `${diffMins}m ago`;
    }
    return `${diffHours}h ago`;
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString();
}

export function formatExportedAt(value: string | null | undefined): string {
  if (!value) return '-';
  const parsed = parseUTC(value);
  const date = parsed ?? new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
