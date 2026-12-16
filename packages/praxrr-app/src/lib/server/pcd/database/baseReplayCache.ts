/**
 * Ephemeral cache for a multi-write base-layer apply.
 *
 * Base drafts replay BEFORE tweaks and user ops, so a new draft cannot simply be executed on top of
 * a fully compiled cache. This cache keeps the tweaks + user tail above a savepoint: appending a
 * draft rolls the tail back, executes the draft in its real replay position and replays the tail.
 * Between writes its contents equal a full compile of the current `pcd_ops`, without the schema and
 * base replay, the op history writes and the registry swap a compile performs.
 *
 * Read and write it through `withScopedCache`; the owner must `close()` it and run one real
 * `compile()` afterwards. It never writes to the app database: op history, conflict logging and
 * persisted auto-align drops are left to that final compile.
 */

import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import type { Operation } from '../core/types.ts';
import { evaluateValueGuardApply } from '../migration/valueGuardGate.ts';
import { draftReplayOrder, loadAllOperations } from '../ops/loadOps.ts';
import { validateOperations } from '../utils/operations.ts';
import { PCDCache } from './cache.ts';

const TAIL_SAVEPOINT = 'base_replay_tail';

export class BaseReplayCache extends PCDCache {
  private tail: Operation[] = [];
  private userOpsByFilepath = new Map<string, PcdOp>();
  private alignConflicts = false;
  private lastBaseOrder = -Infinity;
  /** Inside `withBaseState`: the tail is rolled back and drafts execute without replaying it. */
  private baseOnly = false;

  /** Replay every layer from the current `pcd_ops` rows, discarding any previous contents. */
  async rebuild(): Promise<void> {
    this.close();
    const operations = await loadAllOperations(this.pcdPath, this.databaseInstanceId);
    validateOperations(operations);

    this.alignConflicts = databaseInstancesQueries.getById(this.databaseInstanceId)?.conflict_strategy === 'align';
    this.userOpsByFilepath = new Map(
      pcdOpsQueries
        .listByDatabaseAndOrigin(this.databaseInstanceId, 'user', { states: ['published'] })
        .map((op) => [`pcd_ops:${op.id}`, op])
    );
    const isTail = (operation: Operation) => operation.layer === 'tweaks' || operation.layer === 'user';
    this.tail = operations.filter(isTail);
    this.lastBaseOrder = -Infinity;

    this.bootstrap();
    for (const operation of operations) {
      if (isTail(operation)) continue;
      this.execOrThrow(operation);
      if (operation.layer === 'base') this.lastBaseOrder = Math.max(this.lastBaseOrder, operation.order);
    }
    if (!this.baseOnly) this.replayTail();
    this.built = true;
  }

  /**
   * Run `callback` against the schema + base state, with tweaks and user ops rolled back, so its
   * reads (and the value guards built from them) see each row as a new base draft will find it at
   * its replay position. Drafts written inside apply without the tail; it replays once on success.
   * On failure the tail is left rolled back: the caller aborts the apply and closes this cache.
   */
  async withBaseState<T>(callback: () => Promise<T>): Promise<T> {
    if (this.baseOnly) return await callback();
    this.dropTail();
    this.baseOnly = true;
    let result: T;
    try {
      result = await callback();
    } finally {
      this.baseOnly = false;
    }
    this.replayTail();
    return result;
  }

  /** Apply a base draft that was just persisted as `opId`, in its replay position. */
  async appendDraft(opId: number, sql: string): Promise<void> {
    const order = draftReplayOrder({ id: opId, sequence: null });
    if (order <= this.lastBaseOrder) {
      // An existing draft has an explicit sequence past this op: it is not last in replay order.
      await this.rebuild();
      return;
    }

    if (!this.baseOnly) this.dropTail();
    this.execOrThrow({ filename: `pcd_op_${opId}.sql`, filepath: `pcd_ops:${opId}`, sql, order, layer: 'base' });
    this.lastBaseOrder = order;
    if (!this.baseOnly) this.replayTail();
  }

  /** Discard the tweaks + user tail, leaving the schema + base state. */
  private dropTail(): void {
    this.db!.exec(`ROLLBACK TO ${TAIL_SAVEPOINT}`);
    this.db!.exec(`RELEASE ${TAIL_SAVEPOINT}`);
  }

  /**
   * Replay tweaks and user ops as a compile would. Under `align` a compile runs the whole tail,
   * drops the conflicting user ops, and rebuilds without them if any of them partly applied.
   * The drops stay local to this pass: the next draft reconsiders every user op.
   */
  private replayTail(): void {
    this.db!.exec(`SAVEPOINT ${TAIL_SAVEPOINT}`);
    const { dropped, needsRebuild } = this.execTail(new Set());
    if (needsRebuild) {
      this.db!.exec(`ROLLBACK TO ${TAIL_SAVEPOINT}`);
      this.execTail(dropped);
    }
  }

  private execTail(skipped: ReadonlySet<number>): { dropped: Set<number>; needsRebuild: boolean } {
    const dropped = new Set<number>();
    let needsRebuild = false;
    for (const operation of this.tail) {
      const userOp = this.userOpsByFilepath.get(operation.filepath);
      if (!userOp) {
        this.execOrThrow(operation);
        continue;
      }
      if (skipped.has(userOp.id)) continue;
      const beforeChanges = this.db!.totalChanges;
      if (!this.execUserOp(userOp) || !this.alignConflicts) continue;
      const decision = evaluateValueGuardApply({
        db: this.db!,
        conflictStrategy: 'align',
        isUserOp: true,
        rowcount: this.db!.totalChanges - beforeChanges,
        metadataJson: userOp.metadata,
        desiredStateJson: userOp.desired_state,
        priorConflictReason: null,
      });
      if (decision.shouldAttemptAutoDrop) dropped.add(userOp.id);
      if (decision.needsRebuild) needsRebuild = true;
    }
    return { dropped, needsRebuild };
  }

  /** Schema, base and tweaks failures abort a compile, so they abort the apply too. */
  private execOrThrow(operation: Operation): void {
    try {
      this.db!.exec(operation.sql);
    } catch (error) {
      throw new Error(`Failed to execute operation ${operation.filename} in ${operation.layer} layer: ${error}`, {
        cause: error,
      });
    }
  }

  /** A compile records a failing user op as a conflict and moves on. Returns whether it executed. */
  private execUserOp(op: PcdOp): boolean {
    try {
      this.db!.exec(op.sql);
      return true;
    } catch {
      return false;
    }
  }
}
