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
const ALIGN_SAVEPOINT = 'base_replay_align';

export class BaseReplayCache extends PCDCache {
  private tail: Operation[] = [];
  private userOpsByFilepath = new Map<string, PcdOp>();
  private alignConflicts = false;
  private lastBaseOrder = -Infinity;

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
    this.replayTail();
    this.built = true;
  }

  /** Apply a base draft that was just persisted as `opId`, in its replay position. */
  async appendDraft(opId: number, sql: string): Promise<void> {
    const order = draftReplayOrder({ id: opId, sequence: null });
    if (order <= this.lastBaseOrder) {
      // An existing draft has an explicit sequence past this op: it is not last in replay order.
      await this.rebuild();
      return;
    }

    this.db!.exec(`ROLLBACK TO ${TAIL_SAVEPOINT}`);
    this.db!.exec(`RELEASE ${TAIL_SAVEPOINT}`);
    this.execOrThrow({ filename: `pcd_op_${opId}.sql`, filepath: `pcd_ops:${opId}`, sql, order, layer: 'base' });
    this.lastBaseOrder = order;
    this.replayTail();
  }

  private replayTail(): void {
    this.db!.exec(`SAVEPOINT ${TAIL_SAVEPOINT}`);
    for (const operation of this.tail) {
      const userOp = this.userOpsByFilepath.get(operation.filepath);
      if (!userOp) {
        this.execOrThrow(operation);
      } else if (this.alignConflicts) {
        this.execAligned(userOp);
      } else {
        this.execUserOp(userOp);
      }
    }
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

  /** `align` compiles drop a partially applied user op and rebuild without it; undo it in place. */
  private execAligned(op: PcdOp): void {
    const db = this.db!;
    db.exec(`SAVEPOINT ${ALIGN_SAVEPOINT}`);
    const beforeChanges = db.totalChanges;
    if (this.execUserOp(op)) {
      const { needsRebuild } = evaluateValueGuardApply({
        db,
        conflictStrategy: 'align',
        isUserOp: true,
        rowcount: db.totalChanges - beforeChanges,
        metadataJson: op.metadata,
        desiredStateJson: op.desired_state,
        priorConflictReason: null,
      });
      if (needsRebuild) db.exec(`ROLLBACK TO ${ALIGN_SAVEPOINT}`);
    }
    db.exec(`RELEASE ${ALIGN_SAVEPOINT}`);
  }
}
