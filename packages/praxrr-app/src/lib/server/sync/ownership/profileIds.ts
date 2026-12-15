/** Collect used profile ids. Arr sends 0 for "no profile"; a missing or non-integer id means the payload cannot be trusted. */
export function collectProfileIds(ids: readonly unknown[], kind: 'quality' | 'metadata'): Set<number> {
  const inUse = new Set<number>();
  for (const id of ids) {
    if (typeof id !== 'number' || !Number.isInteger(id)) {
      throw new Error(`Arr response is missing a ${kind} profile id`);
    }
    if (id > 0) inUse.add(id);
  }
  return inUse;
}
