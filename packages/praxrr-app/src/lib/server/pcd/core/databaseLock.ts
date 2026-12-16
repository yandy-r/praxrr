/**
 * Per-database writer lock.
 *
 * Every path that rewrites a database's `pcd_ops` rows or swaps its registered cache (base-op import,
 * export, pull sync, operation writes, draft drops, bundle import, conflict override/align, override
 * revert, snapshot rollback, export batch repair, re-enable, compile, unlink) runs under this lock, so
 * an attempt that snapshots and restores the op table never captures or reverts another writer's rows,
 * and an unlink never deletes a database out from under in-flight work. Pull and config-save folder
 * writes (clone refresh, manifest, dependencies) also hold it, so a compile never reads a half-updated
 * folder.
 *
 * Re-entrant: a nested call from the same async context (e.g. a write inside a bundle import, or a
 * compile's auto-override inside a write) passes straight through instead of deadlocking on itself.
 * Work detached from a holder stops counting as nested once that holder releases the lock.
 * Dependency-free so low-level modules (the writer, the manager) can import it statically.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

interface LockHold {
  released: boolean;
}

/** Locks the current async context holds, by database id (re-entrancy). */
const heldDatabaseLocks = new AsyncLocalStorage<ReadonlyMap<number, LockHold>>();
/** Tail of each database's FIFO promise chain. */
const databaseLockTails = new Map<number, Promise<void>>();

export async function withDatabaseOverrideLock<T>(databaseId: number, fn: () => Promise<T>): Promise<T> {
  const held = heldDatabaseLocks.getStore();
  const currentHold = held?.get(databaseId);
  if (currentHold && !currentHold.released) return fn();

  const previous = databaseLockTails.get(databaseId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate);
  databaseLockTails.set(databaseId, tail);

  await previous;
  const hold: LockHold = { released: false };
  try {
    return await heldDatabaseLocks.run(new Map([...(held ?? []), [databaseId, hold]]), fn);
  } finally {
    hold.released = true;
    release();
    if (databaseLockTails.get(databaseId) === tail) databaseLockTails.delete(databaseId);
  }
}
