/**
 * Bounded canonical-value cloning and serialization for reviewed sync preview bindings.
 * Split from reviewBinding.ts; reviewBinding.ts re-exports the public symbols.
 */

/** Deliberately generous but finite limits for process-local evidence. */
export const REVIEW_CANONICAL_LIMITS = Object.freeze({
  maxDepth: 32,
  maxNodes: 100_000,
  maxObjectKeys: 2_048,
  maxArrayLength: 20_000,
  maxStringLength: 1_000_000,
  maxCanonicalBytes: 16 * 1024 * 1024,
});

export type CanonicalValue = null | boolean | number | string | readonly CanonicalValue[] | CanonicalObject;
export interface CanonicalObject {
  readonly [key: string]: CanonicalValue;
}

interface CanonicalizationState {
  nodes: number;
  bytes: number;
  readonly ancestors: WeakSet<object>;
}

const canonicalTextEncoder = new TextEncoder();

export function fail(message: string): never {
  throw new TypeError(`Unsupported reviewed evidence: ${message}`);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Project JSON-style optional object properties without weakening the hash boundary.
 * Array holes/elements, accessors, symbols, cycles, and non-plain values remain unsupported.
 */
export function omitUndefinedReviewProperties(value: unknown): unknown {
  const copies = new WeakMap<object, object>();
  let nodes = 0;
  const project = (candidate: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > REVIEW_CANONICAL_LIMITS.maxNodes) return candidate;
    if ((!Array.isArray(candidate) && !isPlainObject(candidate)) || depth > REVIEW_CANONICAL_LIMITS.maxDepth) {
      return candidate;
    }
    const existing = copies.get(candidate);
    if (existing) return existing;
    const array = Array.isArray(candidate);
    const copy = array ? new Array(candidate.length) : Object.create(Object.getPrototypeOf(candidate));
    copies.set(candidate, copy);
    for (const key of Reflect.ownKeys(candidate)) {
      if (nodes >= REVIEW_CANONICAL_LIMITS.maxNodes) return candidate;
      if (array && key === 'length') continue;
      const descriptor = Object.getOwnPropertyDescriptor(candidate, key)!;
      if ('value' in descriptor) {
        if (!array && typeof key === 'string' && descriptor.enumerable && descriptor.value === undefined) {
          nodes += 1;
          continue;
        }
        descriptor.value = project(descriptor.value, depth + 1);
      }
      Object.defineProperty(copy, key, descriptor);
    }
    return copy;
  };
  return project(value, 0);
}

function compareCanonicalKeys(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function countNode(state: CanonicalizationState): void {
  state.nodes += 1;
  if (state.nodes > REVIEW_CANONICAL_LIMITS.maxNodes) {
    fail('node limit exceeded');
  }
}

function countCanonicalFragment(state: CanonicalizationState, fragment: string): void {
  state.bytes += canonicalTextEncoder.encode(fragment).byteLength;
  if (state.bytes > REVIEW_CANONICAL_LIMITS.maxCanonicalBytes) {
    fail('canonical byte limit exceeded');
  }
}

function cloneCanonical(value: unknown, state: CanonicalizationState, depth: number): CanonicalValue {
  if (depth > REVIEW_CANONICAL_LIMITS.maxDepth) {
    fail('depth limit exceeded');
  }

  countNode(state);

  if (value === null || typeof value === 'boolean') {
    countCanonicalFragment(state, value === null ? 'null' : String(value));
    return value;
  }

  if (typeof value === 'string') {
    if (value.length > REVIEW_CANONICAL_LIMITS.maxStringLength) {
      fail('string limit exceeded');
    }
    countCanonicalFragment(state, JSON.stringify(value));
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      fail('numbers must be finite');
    }
    const normalized = Object.is(value, -0) ? 0 : value;
    countCanonicalFragment(state, JSON.stringify(normalized));
    return normalized;
  }

  if (typeof value !== 'object') {
    fail(`${typeof value} values are not supported`);
  }

  if (state.ancestors.has(value)) {
    fail('cyclic values are not supported');
  }
  state.ancestors.add(value);

  try {
    if (Array.isArray(value)) {
      if (value.length > REVIEW_CANONICAL_LIMITS.maxArrayLength) {
        fail('array limit exceeded');
      }

      const ownNames = Object.getOwnPropertyNames(value);
      const indexedNames = new Set(Array.from({ length: value.length }, (_, index) => String(index)));
      for (const name of ownNames) {
        if (name !== 'length' && !indexedNames.has(name)) {
          fail('arrays may not have custom properties');
        }
      }

      countCanonicalFragment(state, '[');
      const cloned: CanonicalValue[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          fail('sparse arrays are not supported');
        }
        if (index > 0) countCanonicalFragment(state, ',');
        cloned.push(cloneCanonical(value[index], state, depth + 1));
      }
      countCanonicalFragment(state, ']');
      return Object.freeze(cloned);
    }

    if (!isPlainObject(value)) {
      fail('only plain objects are supported');
    }

    if (Object.getOwnPropertySymbols(value).length > 0) {
      fail('symbol keys are not supported');
    }

    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(descriptors);
    if (keys.length > REVIEW_CANONICAL_LIMITS.maxObjectKeys) {
      fail('object key limit exceeded');
    }

    countCanonicalFragment(state, '{');
    const cloned: Record<string, CanonicalValue> = Object.create(null);
    for (const [index, key] of keys.sort(compareCanonicalKeys).entries()) {
      const descriptor = descriptors[key];
      if (!descriptor.enumerable || !('value' in descriptor)) {
        fail('non-enumerable and accessor properties are not supported');
      }
      if (key.length > REVIEW_CANONICAL_LIMITS.maxStringLength) {
        fail('object key limit exceeded');
      }
      if (index > 0) countCanonicalFragment(state, ',');
      countCanonicalFragment(state, JSON.stringify(key));
      countCanonicalFragment(state, ':');
      cloned[key] = cloneCanonical(descriptor.value, state, depth + 1);
    }
    countCanonicalFragment(state, '}');
    return Object.freeze(cloned);
  } finally {
    state.ancestors.delete(value);
  }
}

export function canonicalClone(value: unknown): CanonicalValue {
  return cloneCanonical(value, { nodes: 0, bytes: 0, ancestors: new WeakSet<object>() }, 0);
}

/**
 * Return the canonical JSON preimage for a bounded evidence value.
 * Ordinary arrays are never reordered.
 */
export function canonicalizeReviewValue(value: unknown): string {
  const canonical = JSON.stringify(canonicalClone(value));
  return canonical;
}

/**
 * Clone, sort, and freeze a collection that the caller has explicitly identified as a true set.
 * Comparator ties are rejected because an ambiguous identity must not make network ordering material.
 */
export function sortReviewEvidenceSet<T>(
  values: readonly T[],
  comparator: (left: Readonly<T>, right: Readonly<T>) => number
): readonly T[] {
  if (values.length > REVIEW_CANONICAL_LIMITS.maxArrayLength) {
    fail('array limit exceeded');
  }

  // Clone the collection as one canonical value so node and byte limits apply to the aggregate,
  // rather than resetting for every element before the later binding hash sees the set.
  const cloned = [...(canonicalClone(values) as readonly T[])];
  cloned.sort((left, right) => {
    const order = comparator(left, right);
    if (!Number.isFinite(order)) {
      fail('set comparator must return a finite number');
    }
    return order;
  });

  for (let index = 1; index < cloned.length; index += 1) {
    if (comparator(cloned[index - 1], cloned[index]) === 0) {
      fail('set comparator produced an ambiguous or duplicate identity');
    }
  }

  return Object.freeze(cloned);
}
