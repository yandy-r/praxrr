/** Narrows to any non-null, non-array object. Class instances such as `Date` and `Map` pass; see {@link isPlainObject}. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows to `{}`-style and null-prototype objects only. Class instances such as `Date` and `Map` are rejected. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
