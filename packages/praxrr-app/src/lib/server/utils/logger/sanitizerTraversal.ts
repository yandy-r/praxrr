import {
  sanitizeError,
  sanitizeFetchMessage,
  sanitizeHeaders,
  sanitizeMap,
  sanitizeRecord,
  sanitizeSet,
} from './sanitizerObjects.ts';
import { CIRCULAR_VALUE, MAX_DEPTH, TRUNCATED_VALUE, UNSERIALIZABLE_VALUE } from './sanitizerPatterns.ts';
import { sanitizeStringValue } from './sanitizerStrings.ts';

export function sanitizeNested(value: unknown, ancestors: Set<object>, depth: number): unknown {
  try {
    return sanitizeLogMetaInternal(value, ancestors, depth);
  } catch {
    return UNSERIALIZABLE_VALUE;
  }
}

export function sanitizeLogMetaInternal(value: unknown, ancestors: Set<object>, depth: number): unknown {
  if (depth > MAX_DEPTH) {
    return TRUNCATED_VALUE;
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return sanitizeStringValue(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'bigint') {
    return String(value);
  }

  if (typeof value === 'symbol' || typeof value === 'function') {
    return undefined;
  }

  if (ancestors.has(value)) {
    return CIRCULAR_VALUE;
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const sanitizedArray: unknown[] = [];
      for (let index = 0; index < value.length; index++) {
        try {
          sanitizedArray[index] = sanitizeNested(value[index], ancestors, depth + 1);
        } catch {
          sanitizedArray[index] = UNSERIALIZABLE_VALUE;
        }
      }
      return sanitizedArray;
    }

    if (value instanceof Error) {
      return sanitizeError(value, ancestors, depth);
    }

    if (typeof Request === 'function' && value instanceof Request) {
      return sanitizeFetchMessage(value, Request.prototype, ['method', 'url', 'headers', 'bodyUsed'], ancestors, depth);
    }

    if (typeof Response === 'function' && value instanceof Response) {
      return sanitizeFetchMessage(
        value,
        Response.prototype,
        ['status', 'statusText', 'ok', 'redirected', 'url', 'headers', 'bodyUsed'],
        ancestors,
        depth
      );
    }

    let toJSON: unknown;
    try {
      toJSON = (value as { toJSON?: unknown }).toJSON;
    } catch {
      return UNSERIALIZABLE_VALUE;
    }
    if (typeof toJSON === 'function') {
      let jsonValue: unknown;
      try {
        jsonValue = (toJSON as () => unknown).call(value);
      } catch {
        return UNSERIALIZABLE_VALUE;
      }
      if (jsonValue !== value) {
        return sanitizeNested(jsonValue, ancestors, depth + 1);
      }
      // toJSON returned itself: fall through to container or entry sanitization.
    }

    if (value instanceof Map) {
      return sanitizeMap(value, ancestors, depth);
    }

    if (value instanceof Set) {
      return sanitizeSet(value, ancestors, depth);
    }

    if (typeof Headers === 'function' && value instanceof Headers) {
      return sanitizeHeaders(value, ancestors, depth);
    }

    return sanitizeRecord(value, ancestors, depth);
  } finally {
    ancestors.delete(value);
  }
}
