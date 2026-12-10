import { sanitizeNested } from './sanitizerTraversal.ts';
import {
  isSensitiveKey,
  MAX_COLLECTION_ENTRIES,
  MAX_DEPTH,
  MAX_STRING_LENGTH,
  REDACTED_VALUE,
  TRUNCATED_VALUE,
  UNSERIALIZABLE_VALUE,
} from './sanitizerPatterns.ts';
import { sanitizeKeyString, sanitizeStringValue } from './sanitizerStrings.ts';

/** Define an own enumerable data property safely, avoiding `__proto__` prototype mutation. */
function defineField(out: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(out, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** Assign a sanitized record field without downgrading an already-redacted value on key collision. */
function setRecordFieldSafely(out: Record<string, unknown>, key: string, value: unknown): void {
  if (Object.prototype.hasOwnProperty.call(out, key) && out[key] === REDACTED_VALUE) {
    return;
  }
  defineField(out, key, value);
}

function setSanitizedField(
  out: Record<string, unknown>,
  key: string,
  read: () => unknown,
  ancestors: Set<object>,
  depth: number,
  skipUndefined = false
): void {
  let nestedValue: unknown;
  try {
    nestedValue = read();
  } catch {
    defineField(out, key, UNSERIALIZABLE_VALUE);
    return;
  }
  if (skipUndefined && nestedValue === undefined) {
    return;
  }
  if (isSensitiveKey(key)) {
    defineField(out, key, nestedValue === '' ? '' : REDACTED_VALUE);
  } else {
    defineField(out, key, sanitizeNested(nestedValue, ancestors, depth + 1));
  }
}

/** Serialize a `Map` as a sanitized record (when all keys are strings) or a sanitized entry array. */
export function sanitizeMap(
  map: Map<unknown, unknown>,
  ancestors: Set<object>,
  depth: number
): Record<string, unknown> | unknown[] | string {
  let iterator: IterableIterator<[unknown, unknown]>;
  try {
    iterator = Map.prototype.entries.call(map);
  } catch {
    return UNSERIALIZABLE_VALUE;
  }

  const entries: Array<[unknown, unknown]> = [];
  let allStringKeys = true;
  let truncated = false;
  try {
    for (const entry of iterator) {
      if (typeof entry[0] !== 'string') {
        allStringKeys = false;
      }
      if (entries.length < MAX_COLLECTION_ENTRIES) {
        entries.push(entry);
      } else {
        truncated = true;
        if (!allStringKeys) {
          break;
        }
      }
    }
  } catch {
    return UNSERIALIZABLE_VALUE;
  }

  if (allStringKeys) {
    const out: Record<string, unknown> = {};
    for (const [rawKey, rawValue] of entries) {
      const key = rawKey as string;
      const sanitizedKey = sanitizeKeyString(key);
      const sanitizedValue = isSensitiveKey(key)
        ? rawValue === ''
          ? ''
          : REDACTED_VALUE
        : sanitizeNested(rawValue, ancestors, depth + 1);
      setRecordFieldSafely(out, sanitizedKey, sanitizedValue);
    }
    if (truncated) {
      defineField(out, TRUNCATED_VALUE, true);
    }
    return out;
  }

  const out: unknown[] = [];
  for (const [rawKey, rawValue] of entries) {
    const sanitizedKey =
      typeof rawKey === 'string'
        ? depth + 1 > MAX_DEPTH
          ? TRUNCATED_VALUE
          : sanitizeKeyString(rawKey)
        : sanitizeNested(rawKey, ancestors, depth + 1);
    const sanitizedValue =
      typeof rawKey === 'string' && isSensitiveKey(rawKey)
        ? rawValue === ''
          ? ''
          : REDACTED_VALUE
        : sanitizeNested(rawValue, ancestors, depth + 1);
    out.push([sanitizedKey, sanitizedValue]);
  }
  if (truncated) {
    out.push(TRUNCATED_VALUE);
  }
  return out;
}

/** Serialize a `Set` as a bounded array of sanitized values. */
export function sanitizeSet(set: Set<unknown>, ancestors: Set<object>, depth: number): unknown[] | string {
  let iterator: IterableIterator<unknown>;
  try {
    iterator = Set.prototype.values.call(set);
  } catch {
    return UNSERIALIZABLE_VALUE;
  }

  const out: unknown[] = [];
  try {
    for (const item of iterator) {
      if (out.length >= MAX_COLLECTION_ENTRIES) {
        out.push(TRUNCATED_VALUE);
        break;
      }
      out.push(sanitizeNested(item, ancestors, depth + 1));
    }
  } catch {
    return UNSERIALIZABLE_VALUE;
  }
  return out;
}

/** Serialize a `Headers` instance as a sanitized record with sensitive headers redacted. */
export function sanitizeHeaders(
  headers: Headers,
  ancestors: Set<object>,
  depth: number
): Record<string, unknown> | string {
  const entriesFn = (
    Headers.prototype as Headers & {
      entries?: (this: Headers) => IterableIterator<[string, string]>;
    }
  ).entries;

  const out: Record<string, unknown> = {};
  let count = 0;

  const recordHeader = (name: string, headerValue: string): boolean => {
    if (count >= MAX_COLLECTION_ENTRIES) {
      defineField(out, TRUNCATED_VALUE, true);
      return false;
    }
    count++;
    const sanitizedName = sanitizeKeyString(name);
    const sanitizedValue = isSensitiveKey(name)
      ? headerValue === ''
        ? ''
        : REDACTED_VALUE
      : sanitizeNested(headerValue, ancestors, depth + 1);
    setRecordFieldSafely(out, sanitizedName, sanitizedValue);
    return true;
  };

  try {
    if (typeof entriesFn === 'function') {
      for (const [name, headerValue] of entriesFn.call(headers)) {
        if (!recordHeader(name, headerValue)) {
          break;
        }
      }
    } else {
      let truncated = false;
      Headers.prototype.forEach.call(headers, (headerValue: string, name: string) => {
        if (truncated) {
          return;
        }
        if (!recordHeader(name, headerValue)) {
          truncated = true;
        }
      });
    }
  } catch {
    return UNSERIALIZABLE_VALUE;
  }
  return out;
}

/** Work on a complete bounded URL so a cut through its authority or query cannot expose a partial value. */
function sanitizeFetchUrl(input: string): string {
  if (input === '') return '';
  if (input.length > MAX_STRING_LENGTH) return TRUNCATED_VALUE;

  const url = URL.parse(input);
  if (!url) return UNSERIALIZABLE_VALUE;
  // Opaque URLs (e.g. data:) can contain payloads rather than a network address.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return REDACTED_VALUE;
  url.username = '';
  url.password = '';
  url.hash = '';

  // Match decoded query names, but preserve the spelling/order of the remaining URL.
  const query = url.search
    .slice(1)
    .split('&')
    .map((part) => {
      const equals = part.indexOf('=');
      if (equals === -1) return part;
      const name = part.slice(0, equals);
      const [decodedName] = new URLSearchParams(`${name}=`).keys();
      return isSensitiveKey(decodedName ?? '') ? `${name}=${REDACTED_VALUE}` : part;
    });
  url.search = query.join('&');
  const href = url.href;
  return href.length > MAX_STRING_LENGTH ? TRUNCATED_VALUE : sanitizeStringValue(href);
}

/** Read only standard Fetch metadata; never invoke instance getters, toJSON, or body APIs. */
export function sanitizeFetchMessage(
  message: Request | Response,
  prototype: object,
  fields: readonly string[],
  ancestors: Set<object>,
  depth: number
): Record<string, unknown> {
  const summary: Record<string, unknown> = {};
  for (const key of fields) {
    if (depth + 1 > MAX_DEPTH) {
      summary[key] = TRUNCATED_VALUE;
      continue;
    }
    const getter = Object.getOwnPropertyDescriptor(prototype, key)?.get;
    if (!getter) throw new TypeError('Missing Fetch metadata getter');
    const value = getter.call(message);
    if (key === 'url') {
      summary[key] = sanitizeFetchUrl(value as string);
    } else if (key === 'headers') {
      // Reuse the Headers sanitizer directly so a custom Headers.toJSON cannot run either.
      summary[key] = sanitizeHeaders(value as Headers, ancestors, depth + 1);
    } else {
      summary[key] = sanitizeNested(value, ancestors, depth + 1);
    }
  }
  return summary;
}

export function sanitizeRecord(value: object, ancestors: Set<object>, depth: number): Record<string, unknown> {
  const sanitizedMeta: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    setSanitizedField(sanitizedMeta, key, () => record[key], ancestors, depth);
  }
  return sanitizedMeta;
}

/**
 * V8 prefixes `stack` with `${name}: ${message}`, which is already emitted as `message`; keep only
 * the frames so large messages (for example HTTP response bodies) are not logged twice.
 */
function stackFrames(error: Error, stack: unknown): unknown {
  if (typeof stack !== 'string') {
    return stack;
  }
  const header = error.message ? `${error.name}: ${error.message}` : error.name;
  return stack.startsWith(header) ? stack.slice(header.length).replace(/^\r?\n/, '') : stack;
}

/**
 * Error properties such as message and stack are non-enumerable, so JSON serialization would
 * otherwise discard the diagnostic details and skip redaction of attached response data.
 */
export function sanitizeError(error: Error, ancestors: Set<object>, depth: number): Record<string, unknown> {
  const sanitizedMeta: Record<string, unknown> = {};
  setSanitizedField(sanitizedMeta, 'name', () => error.name, ancestors, depth);
  setSanitizedField(sanitizedMeta, 'message', () => error.message, ancestors, depth);

  let ownKeys: string[] = [];
  try {
    ownKeys = Object.keys(error);
  } catch {
    return sanitizedMeta;
  }
  const record = error as unknown as Record<string, unknown>;
  for (const key of ownKeys) {
    if (key === 'name' || key === 'message') {
      continue;
    }
    const skipUndefined = key === 'stack' || key === 'cause';
    const read = key === 'stack' ? () => stackFrames(error, record[key]) : () => record[key];
    setSanitizedField(sanitizedMeta, key, read, ancestors, depth, skipUndefined);
  }

  const hasOwn = (key: string) => Object.prototype.propertyIsEnumerable.call(error, key);
  if (!hasOwn('stack')) {
    setSanitizedField(sanitizedMeta, 'stack', () => stackFrames(error, error.stack), ancestors, depth, true);
  }
  if (!hasOwn('cause') && 'cause' in error) {
    setSanitizedField(
      sanitizedMeta,
      'cause',
      () => (error as Error & { cause?: unknown }).cause,
      ancestors,
      depth,
      true
    );
  }
  if (error instanceof AggregateError && !hasOwn('errors')) {
    setSanitizedField(sanitizedMeta, 'errors', () => error.errors, ancestors, depth, true);
  }

  return sanitizedMeta;
}
