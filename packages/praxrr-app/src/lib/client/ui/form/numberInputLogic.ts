/** Raw text states the user passes through while typing a number; not yet a value. */
const PARTIAL_INPUTS = new Set(['', '-', '.', '-.']);

export function isPartialNumberInput(raw: string): boolean {
  return PARTIAL_INPUTS.has(raw);
}

export function isWithinBounds(value: number, min: number | undefined, max: number | undefined): boolean {
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

export function clampToBounds(value: number, min: number | undefined, max: number | undefined): number {
  if (min !== undefined && value < min) return min;
  if (max !== undefined && value > max) return max;
  return value;
}

/**
 * Value to emit for a keystroke. Returns `undefined` when the text is partial, not a number,
 * or out of bounds, so a prefix below `min` (e.g. "2" on the way to "2020" with min 1900) is
 * left as typed instead of being clamped. Clamping happens on blur and on the step buttons.
 */
export function resolveTypedValue(raw: string, min: number | undefined, max: number | undefined): number | undefined {
  if (isPartialNumberInput(raw)) return undefined;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) return undefined;
  return isWithinBounds(parsed, min, max) ? parsed : undefined;
}

/** Value to commit on blur: `null` clears the field, `undefined` restores the last value. */
export function resolveBlurValue(
  raw: string,
  min: number | undefined,
  max: number | undefined
): number | null | undefined {
  if (isPartialNumberInput(raw)) return null;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) return undefined;
  return clampToBounds(parsed, min, max);
}
