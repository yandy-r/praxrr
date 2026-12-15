/**
 * PCD writer context: AsyncLocalStorage-scoped write frames (repo import identity,
 * base-op capture mode, deferred compile).
 */

import type { PcdOpSource } from '#db/queries/pcdOps.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { OperationLayer } from '../core/types.ts';
import type { BaseReplayCache } from '../database/baseReplayCache.ts';
import { withScopedCache } from '../database/registry.ts';
import type { MigrationSqlOperation } from './writerSerialize.ts';

interface RepoImportWriteContext {
  filenamePrefix: string;
  sequenceStart: number;
  nextIndex: number;
  lastSeenInRepoAt: string;
  maxOperations: number;
}

/**
 * A repo-import base op captured in memory by `withBaseOpCapture` instead of being persisted
 * to `pcd_ops`. Filename and sequence are the deterministic values the persisting import would
 * have assigned.
 */
export interface CapturedBaseOp {
  filename: string;
  sequence: number;
  sql: string;
  metadataJson: string | null;
  desiredStateJson: string | null;
}

interface WriteContextFrame {
  source?: PcdOpSource;
  allowBaseImport?: boolean;
  repoImport?: RepoImportWriteContext;
  /** When set, repo-import base writes are captured here and never persisted. */
  capture?: CapturedBaseOp[];
  /**
   * When set, `writeOperation` skips the full `compile()` and applies the validated op SQL
   * directly to the live cache (the repo-import fast path), so a multi-entity writer can do a
   * single final compile. Only the bundle importer sets this.
   */
  deferCompile?: boolean;
  /**
   * Set with `deferCompile` for base-layer writes: the scoped cache that applies each persisted
   * draft below tweaks and user ops instead of on top of them.
   */
  baseReplay?: BaseReplayCache;
}

const writeContextStorage = new AsyncLocalStorage<WriteContextFrame[]>();

export function currentWriteContext(): WriteContextFrame | undefined {
  const stack = writeContextStorage.getStore();
  if (!stack || stack.length === 0) return undefined;
  return stack[stack.length - 1];
}

interface RepoImportIdentity {
  filename: string;
  opNumber: number | null;
  sequence: number;
  lastSeenInRepoAt: string;
}

export function consumeRepoImportIdentity(layer: OperationLayer, source: PcdOpSource): RepoImportIdentity | null {
  const repoImport = currentWriteContext()?.repoImport;
  if (!repoImport || layer !== 'base' || source !== 'repo') {
    return null;
  }

  if (repoImport.nextIndex >= repoImport.maxOperations) {
    throw new Error(`Repository-backed base import emitted too many SQL operations for "${repoImport.filenamePrefix}"`);
  }

  const index = repoImport.nextIndex;
  repoImport.nextIndex += 1;
  const suffix = String(index).padStart(5, '0');

  return {
    // Repo import filenames are synthetic, deterministic identifiers used for
    // pcd_ops lineage and should not be interpreted as import file paths.
    filename: `${repoImport.filenamePrefix}#${suffix}.sql`,
    opNumber: null,
    sequence: repoImport.sequenceStart + index,
    lastSeenInRepoAt: repoImport.lastSeenInRepoAt,
  };
}

/**
 * Whether a write inside capture mode would take a repo-import identity, WITHOUT consuming the
 * import's index (the real `consumeRepoImportIdentity` below advances it exactly once per op).
 */
export function consumeRepoImportIdentityPreview(_operation: MigrationSqlOperation): { filename: string } | null {
  const repoImport = currentWriteContext()?.repoImport;
  if (!repoImport) return null;
  return { filename: `${repoImport.filenamePrefix}#00000.sql` };
}

export async function withRepoImportWriteContext<T>(
  options: {
    filenamePrefix: string;
    sequenceStart: number;
    maxOperations: number;
    lastSeenInRepoAt: string;
  },
  callback: () => Promise<T>
): Promise<T> {
  const parent = writeContextStorage.getStore() ?? [];
  const nextContext: WriteContextFrame = {
    source: 'repo',
    allowBaseImport: true,
    repoImport: {
      filenamePrefix: options.filenamePrefix,
      sequenceStart: options.sequenceStart,
      nextIndex: 0,
      maxOperations: options.maxOperations,
      lastSeenInRepoAt: options.lastSeenInRepoAt,
    },
  };
  const nextStack: WriteContextFrame[] = [...parent, nextContext];

  return writeContextStorage.run(nextStack, callback);
}

/**
 * Run `callback` in capture mode inside an active `withRepoImportWriteContext`: repo-import
 * base writes are NOT persisted (no `pcd_ops` create/update, no cancel-out, no compile). Their
 * SQL is still applied to the scoped cache (same fast path as a persisting import) and
 * returned as `captured`, so a caller can materialize what an import would write against an
 * ephemeral cache without touching the app database. Outside capture mode the writer behaves
 * exactly as before.
 */
export async function withBaseOpCapture<T>(
  callback: () => Promise<T>
): Promise<{ result: T; captured: CapturedBaseOp[] }> {
  const parent = writeContextStorage.getStore() ?? [];
  const top = parent.length > 0 ? parent[parent.length - 1] : undefined;
  if (!top?.repoImport) {
    throw new Error('withBaseOpCapture must run inside withRepoImportWriteContext');
  }

  const captured: CapturedBaseOp[] = [];
  const frame: WriteContextFrame = { ...top, capture: captured };
  const result = await writeContextStorage.run([...parent, frame], callback);
  return { result, captured };
}

/** Run `callback` with per-write recompiles deferred (see `WriteContextFrame.deferCompile`). */
export async function withDeferredCompile<T>(callback: () => Promise<T>): Promise<T> {
  const parent = writeContextStorage.getStore() ?? [];
  const frame: WriteContextFrame = { ...(parent[parent.length - 1] ?? {}), deferCompile: true };
  return writeContextStorage.run([...parent, frame], callback);
}

/**
 * Base-layer variant of `withDeferredCompile`. Inside `callback`, `getCache` answers with an
 * ephemeral `BaseReplayCache`, so every read, validation and value guard sees what a full compile
 * of the ops written so far would produce. The registered cache is untouched; the caller runs the
 * final compile.
 */
export async function withDeferredBaseCompile<T>(
  databaseId: number,
  replay: BaseReplayCache,
  callback: () => Promise<T>
): Promise<T> {
  try {
    await replay.rebuild();
    const parent = writeContextStorage.getStore() ?? [];
    const frame: WriteContextFrame = {
      ...(parent[parent.length - 1] ?? {}),
      deferCompile: true,
      baseReplay: replay,
    };
    return await withScopedCache(databaseId, replay, () => writeContextStorage.run([...parent, frame], callback));
  } finally {
    replay.close();
  }
}
