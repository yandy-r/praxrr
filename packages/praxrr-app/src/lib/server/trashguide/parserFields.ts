import { toTrashGuideId } from './types.ts';
import { isRecord } from '#shared/utils/isRecord.ts';

export function readNestedItemNames(value: unknown, context: string): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const names: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (typeof item === 'string' && item.trim()) {
      names.push(item);
      continue;
    }
    if (isRecord(item) && typeof item.name === 'string' && item.name.trim()) {
      names.push(item.name);
      continue;
    }
    throw new Error(`${context}[${index}] must be a string or object with a string name`);
  }
  return names;
}

export function readStringArray(value: unknown, context: string): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const values: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (typeof item !== 'string' || !item.trim()) {
      throw new Error(`${context}[${index}] must be a non-empty string`);
    }
    values.push(item);
  }
  return values;
}

export function readRequiredTrashId(
  record: Record<string, unknown>,
  context: string
): ReturnType<typeof toTrashGuideId> {
  const value = readRequiredString(record, 'trash_id', context);
  return toTrashGuideId(value);
}

export function readOptionalTrashGuideId(
  record: Record<string, unknown>,
  _context: string
): ReturnType<typeof toTrashGuideId> | null {
  const value = readOptionalString(record, 'trash_id');
  if (value === null) {
    return null;
  }
  return toTrashGuideId(value);
}

export function readRequiredString(record: Record<string, unknown>, key: string, context: string): string {
  const value = readRequiredValue(record, key, context);
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${context}: "${key}" must be a non-empty string`);
  }
  return value.trim();
}

export function readOptionalString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw new Error(`"${key}" must be a string when provided`);
  }
  return value;
}

export function readRequiredBoolean(record: Record<string, unknown>, key: string, context: string): boolean {
  const value = readRequiredValue(record, key, context);
  if (typeof value !== 'boolean') {
    throw new Error(`${context}: "${key}" must be a boolean`);
  }
  return value;
}

export function readRequiredNumber(record: Record<string, unknown>, key: string, context: string): number {
  const value = readRequiredValue(record, key, context);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${context}: "${key}" must be a finite number`);
  }
  return value;
}

export function readOptionalNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`"${key}" must be a finite number when provided`);
  }
  return value;
}

export function readRequiredValue(record: Record<string, unknown>, key: string, context: string): unknown {
  if (!(key in record)) {
    throw new Error(`${context}: missing required field "${key}"`);
  }
  return record[key];
}

export function asRecord(value: unknown, context: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${context} must be an object`);
  }
  return value;
}

export function asArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${context} must be an array`);
  }
  return value;
}

export function sortRecordDeep(value: Record<string, unknown>): Record<string, unknown> {
  const sortedEntries = Object.entries(value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => {
      if (Array.isArray(entry)) {
        return [key, entry.map((arrayValue) => (isRecord(arrayValue) ? sortRecordDeep(arrayValue) : arrayValue))];
      }
      if (isRecord(entry)) {
        return [key, sortRecordDeep(entry)];
      }
      return [key, entry];
    });
  return Object.fromEntries(sortedEntries);
}

export function getFileStem(path: string): string {
  const file = path.split('/').at(-1) ?? path;
  return file.endsWith('.json') ? file.slice(0, -5) : file;
}
