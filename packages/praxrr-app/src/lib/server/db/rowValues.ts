/** Encode a boolean for a SQLite INTEGER column. */
export function toDbBoolean(value: boolean): 0 | 1 {
  return value ? 1 : 0;
}

/** Decode a JSON array column; malformed or non-array content reads as an empty list. */
export function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
