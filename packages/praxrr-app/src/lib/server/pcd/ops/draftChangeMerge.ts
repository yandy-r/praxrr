import type { OperationType } from '../core/types.ts';
import type { ConditionDiff, ConditionSnapshot, FieldAggregate, TestDiff, TestSnapshot } from './draftChangeTypes.ts';

const FIELD_LABELS: Record<string, string> = {
  quality_profile_name: 'Quality profile',
  custom_format_name: 'Custom format',
  delay_profile_name: 'Delay profile',
  regular_expression_name: 'Regular expression',
  regex101_id: 'Regex101 ID',
  ordered_items: 'Ordered items',
  conditions: 'Conditions',
  tests: 'Tests',
  tags: 'Tags',
  include_in_rename: 'Include in rename',
  preferred_protocol: 'Preferred protocol',
  usenet_delay: 'Usenet delay',
  torrent_delay: 'Torrent delay',
  bypass_if_highest_quality: 'Bypass if highest quality',
  bypass_if_above_custom_format_score: 'Bypass if above score',
  minimum_custom_format_score: 'Minimum score',
  upgrade_until_score: 'Upgrade until score',
  upgrade_score_increment: 'Upgrade score increment',
};

export const ENTITY_BY_STABLE_KEY: Record<string, string> = {
  custom_format_name: 'custom_format',
  quality_profile_name: 'quality_profile',
  regular_expression_name: 'regular_expression',
};

export function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function humanizeKey(value: string): string {
  const trimmed = value.replace(/[_-]+/g, ' ').trim();
  return trimmed.replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatFieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? humanizeKey(field);
}

export function buildSummary(operation: OperationType, fields: string[]): string {
  if (operation === 'create') return 'Created';
  if (operation === 'delete') return 'Deleted';
  if (fields.length === 0) return 'Updated';
  if (fields.length === 1) return `Updated ${formatFieldLabel(fields[0])}`;
  if (fields.length === 2) {
    return `Updated ${formatFieldLabel(fields[0])} + ${formatFieldLabel(fields[1])}`;
  }
  return `Updated ${fields.length} fields`;
}

export function ensureField(map: Map<string, FieldAggregate>, field: string): FieldAggregate {
  const existing = map.get(field);
  if (existing) return existing;
  const created: FieldAggregate = { field, label: formatFieldLabel(field) };
  map.set(field, created);
  return created;
}

export function mergeValues(target: FieldAggregate, value: unknown) {
  if (target.field === 'tags' && Array.isArray(value)) {
    target.add = Array.from(new Set(value.map((tag) => String(tag))));
    return;
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if ('from' in record || 'to' in record) {
      if (target.before === undefined && record.from !== undefined) {
        target.before = record.from;
      }
      if (record.to !== undefined) {
        target.after = record.to;
      }
      return;
    }
    if ('add' in record || 'remove' in record) {
      const addValues = Array.isArray(record.add) ? record.add : record.add ? [record.add] : [];
      const removeValues = Array.isArray(record.remove) ? record.remove : record.remove ? [record.remove] : [];
      target.add = Array.from(new Set([...(target.add ?? []), ...addValues]));
      target.remove = Array.from(new Set([...(target.remove ?? []), ...removeValues]));
      return;
    }
  }

  target.after = value;
  if (target.before === undefined) {
    target.before = undefined;
  }
}

export function mergeCustomFormatScores(target: FieldAggregate, value: unknown) {
  if (!Array.isArray(value)) return;
  const map = new Map<
    string,
    { custom_format_name: string; arr_type: string; before: number | null; after: number | null }
  >();
  if (Array.isArray(target.items)) {
    for (const item of target.items as Array<{
      custom_format_name: string;
      arr_type: string;
      before: number | null;
      after: number | null;
    }>) {
      map.set(`${item.custom_format_name}::${item.arr_type}`, { ...item });
    }
  }

  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (!record.custom_format_name || !record.arr_type) continue;
    const key = `${record.custom_format_name}::${record.arr_type}`;
    const current = map.get(key);
    const next = {
      custom_format_name: record.custom_format_name as string,
      arr_type: record.arr_type as string,
      before: (record.from ?? current?.before ?? null) as number | null,
      after: (record.to ?? current?.after ?? null) as number | null,
    };
    map.set(key, next);
  }

  target.items = Array.from(map.values());
}

export function mergeOrderedItems(target: FieldAggregate, value: unknown) {
  if (Array.isArray(value)) {
    target.afterItems = value as Array<{
      type: string;
      name: string;
      position: number;
      enabled: boolean;
      upgradeUntil: boolean;
      members?: Array<{ name: string }>;
    }>;
    return;
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.from)) {
      target.beforeItems = record.from as Array<{
        type: string;
        name: string;
        position: number;
        enabled: boolean;
        upgradeUntil: boolean;
        members?: Array<{ name: string }>;
      }>;
    }
    if (Array.isArray(record.to)) {
      target.afterItems = record.to as Array<{
        type: string;
        name: string;
        position: number;
        enabled: boolean;
        upgradeUntil: boolean;
        members?: Array<{ name: string }>;
      }>;
    }
  }
}

export function isTestPayload(desiredState: Record<string, unknown>): boolean {
  return (
    'test_title' in desiredState ||
    'test_type' in desiredState ||
    'test_should_match' in desiredState ||
    'test_description' in desiredState
  );
}

function extractChangeValue<T>(value: unknown, mode: 'added' | 'removed' | 'updated'): { before?: T; after?: T } {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if ('from' in record || 'to' in record) {
      return {
        before: record.from as T | undefined,
        after: record.to as T | undefined,
      };
    }
  }

  if (value === undefined) return {};

  if (mode === 'removed') {
    return { before: value as T };
  }
  return { after: value as T };
}

export function mergeTests(target: FieldAggregate, value: Record<string, unknown>) {
  const rowsMap = new Map<string, TestDiff>((target.tests ?? []).map((row) => [row.name, row]));

  const mode: 'added' | 'removed' | 'updated' = value.deleted
    ? 'removed'
    : Object.values(value).some(
          (entry) =>
            entry &&
            typeof entry === 'object' &&
            !Array.isArray(entry) &&
            ('from' in (entry as Record<string, unknown>) || 'to' in (entry as Record<string, unknown>))
        )
      ? 'updated'
      : 'added';

  const titleValue = 'title' in value ? value.title : value.test_title;
  const typeValue = 'type' in value ? value.type : value.test_type;
  const matchValue = 'should_match' in value ? value.should_match : value.test_should_match;
  const descriptionValue = 'description' in value ? value.description : value.test_description;

  const titleChange = extractChangeValue<string>(titleValue, mode);
  const typeChange = extractChangeValue<string>(typeValue, mode);
  const matchChange = extractChangeValue<boolean>(matchValue, mode);
  const descriptionChange = extractChangeValue<string | null>(descriptionValue, mode);

  const before: TestSnapshot = {};
  const after: TestSnapshot = {};

  if (titleChange.before !== undefined) before.title = titleChange.before;
  if (titleChange.after !== undefined) after.title = titleChange.after;
  if (typeChange.before !== undefined) before.type = typeChange.before;
  if (typeChange.after !== undefined) after.type = typeChange.after;
  if (matchChange.before !== undefined) before.shouldMatch = matchChange.before;
  if (matchChange.after !== undefined) after.shouldMatch = matchChange.after;
  if (descriptionChange.before !== undefined) before.description = descriptionChange.before;
  if (descriptionChange.after !== undefined) after.description = descriptionChange.after;

  const name = String(titleChange.after ?? titleChange.before ?? 'Test');

  rowsMap.set(name, {
    name,
    change: mode,
    before: Object.keys(before).length > 0 ? before : undefined,
    after: Object.keys(after).length > 0 ? after : undefined,
  });

  target.tests = Array.from(rowsMap.values());
}

function extractConditionSnapshot(value: unknown): ConditionSnapshot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const base = (record.base as Record<string, unknown>) ?? {};
  return {
    type: base.type as string | undefined,
    arrType: base.arrType as string | undefined,
    negate: base.negate as boolean | undefined,
    required: base.required as boolean | undefined,
    values: (record.values as Record<string, unknown>) ?? null,
  };
}

export function mergeConditions(target: FieldAggregate, value: unknown) {
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  const rowsMap = new Map<string, ConditionDiff>((target.conditions ?? []).map((row) => [row.name, row]));

  const added = Array.isArray(record.added) ? record.added : [];
  for (const entry of added) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      rowsMap.set(entry, { name: entry, change: 'added' });
      continue;
    }
    const snapshot = extractConditionSnapshot(entry);
    const name = (entry as Record<string, unknown>).name as string | undefined;
    if (!name) continue;
    rowsMap.set(name, { name, change: 'added', after: snapshot });
  }

  const removed = Array.isArray(record.removed) ? record.removed : [];
  for (const entry of removed) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      rowsMap.set(entry, { name: entry, change: 'removed' });
      continue;
    }
    const snapshot = extractConditionSnapshot(entry);
    const name = (entry as Record<string, unknown>).name as string | undefined;
    if (!name) continue;
    rowsMap.set(name, { name, change: 'removed', before: snapshot });
  }

  const updated = Array.isArray(record.updated) ? record.updated : [];
  for (const entry of updated) {
    if (!entry || typeof entry !== 'object') continue;
    const name = (entry as Record<string, unknown>).name as string | undefined;
    if (!name) continue;
    const existing = rowsMap.get(name);
    if (existing && (existing.change === 'added' || existing.change === 'removed')) {
      continue;
    }
    const base = (entry as Record<string, unknown>).base as Record<string, unknown> | undefined;
    const values = (entry as Record<string, unknown>).values as Record<string, unknown> | undefined;
    const before: ConditionSnapshot = {
      type: (base?.from as Record<string, unknown> | undefined)?.type as string | undefined,
      arrType: (base?.from as Record<string, unknown> | undefined)?.arrType as string | undefined,
      negate: (base?.from as Record<string, unknown> | undefined)?.negate as boolean | undefined,
      required: (base?.from as Record<string, unknown> | undefined)?.required as boolean | undefined,
      values: (values?.from as Record<string, unknown>) ?? null,
    };
    const after: ConditionSnapshot = {
      type: (base?.to as Record<string, unknown> | undefined)?.type as string | undefined,
      arrType: (base?.to as Record<string, unknown> | undefined)?.arrType as string | undefined,
      negate: (base?.to as Record<string, unknown> | undefined)?.negate as boolean | undefined,
      required: (base?.to as Record<string, unknown> | undefined)?.required as boolean | undefined,
      values: (values?.to as Record<string, unknown>) ?? null,
    };
    rowsMap.set(name, { name, change: 'updated', before, after });
  }

  target.conditions = Array.from(rowsMap.values());
}
