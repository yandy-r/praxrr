/**
 * Per-database writer lock.
 *
 * Every path that rewrites a database's `pcd_ops` rows or swaps its registered cache (pull sync,
 * operation writes, bundle import, conflict override, override revert, re-enable) runs under this
 * lock, so an attempt that snapshots and restores the op table never captures another writer's rows.
 *
 * Re-entrant: a nested call from the same async context (e.g. a write inside a bundle import, or a
 * compile's auto-override inside a write) passes straight through instead of deadlocking on itself.
 * Dependency-free so low-level modules (the writer, the manager) can import it statically.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** Database ids whose lock the current async context already holds (re-entrancy). */
const heldDatabaseLocks = new AsyncLocalStorage<ReadonlySet<number>>();
/** Tail of each database's FIFO promise chain. */
const databaseLockTails = new Map<number, Promise<void>>();

export async function withDatabaseOverrideLock<T>(databaseId: number, fn: () => Promise<T>): Promise<T> {
  const held = heldDatabaseLocks.getStore();
  if (held?.has(databaseId)) return fn();

  const previous = databaseLockTails.get(databaseId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate);
  databaseLockTails.set(databaseId, tail);

  await previous;
  try {
    return await heldDatabaseLocks.run(new Set([...(held ?? []), databaseId]), fn);
  } finally {
    release();
    if (databaseLockTails.get(databaseId) === tail) databaseLockTails.delete(databaseId);
  }
}
