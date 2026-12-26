const POSITIVE_INTEGER_ID = /^\d+$/;

/** Parse a strictly positive safe-integer id string, or describe why it is invalid. */
export function parsePositiveInteger(
  rawId: string | null | undefined,
  fieldName: string
): { value: number } | { error: string } {
  if (!rawId) {
    return { error: `Missing ${fieldName}` };
  }

  if (!POSITIVE_INTEGER_ID.test(rawId)) {
    return { error: `Invalid ${fieldName}` };
  }

  const id = Number.parseInt(rawId, 10);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return { error: `Invalid ${fieldName}` };
  }

  return { value: id };
}

/** Parse a positive-integer (min 1) query param; `max` caps the value instead of erroring. */
export function parsePositiveInt(raw: string | null, fallback: number, name: string, max?: number): number {
  if (raw === null) {
    return fallback;
  }

  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    throw new Error(`Invalid ${name}`);
  }

  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid ${name}`);
  }

  if (max !== undefined && value > max) {
    return max;
  }

  return value;
}

/** Accept an already-typed positive integer (JSON body or stored config); numeric strings are rejected. */
export function toPositiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}
