/**
 * Local overrides: revert one entity's user ops, or undo the most recent user action.
 *
 * Both are soft drops (`pcd_ops.state = 'dropped'` plus an audit history row under one shared
 * batch id) followed by a recompile, executed as one all-or-nothing attempt under the
 * per-database override lock:
 *
 * 1. Capture a PCD snapshot (kept only if the attempt succeeds) and read every op of the database.
 * 2. Drop (and, for undo, reactivate) ops and recompile with auto-override suppressed.
 * 3. Verify the published user op set is exactly the expected one and no remaining op became
 *    newly `conflicted`. Otherwise restore those ops and fail closed with a 409.
 */

import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { resolveLayerState } from '../resolved/layerDiff.ts';
import { isResolvedEntityNotFoundError } from '../resolved/readers.ts';
import { actionKeyOf, resolveUserOpEntities } from './identity.ts';
import { runAttempt } from './revertAttempt.ts';
import { distinctRefs, listPublishedUserOps, requireReadyDatabase, sortedUnique, withLock } from './revertHelpers.ts';
import { planRevert } from './revertPlan.ts';
import {
  OverrideRevertError,
  type RevertEntityOverridesInput,
  type RevertResult,
  type UndoLastActionInput,
  type UndoResult,
} from './revertTypes.ts';
import type { EntityGroup } from './types.ts';

export { isOverrideRevertError, OverrideRevertError } from './revertTypes.ts';
export type {
  OverrideRevertErrorReason,
  RevertEntityOverridesInput,
  RevertResult,
  UndoLastActionInput,
  UndoResult,
} from './revertTypes.ts';

// ── Revert ──

async function computeResolvedMatchesBase(databaseId: number, group: EntityGroup): Promise<boolean | null> {
  // A user-created entity has no upstream counterpart; anything else is back under its base name.
  const name = group.hasCreate ? group.ref.name : group.originName;
  try {
    const state = await resolveLayerState({
      databaseId,
      entityType: group.ref.entityType,
      arrType: group.ref.arrType ?? undefined,
      name,
      layer: 'user',
    });
    if (state.layer !== 'user') return null;
    return state.present && state.overrides.length === 0;
  } catch (error) {
    if (!isResolvedEntityNotFoundError(error)) {
      await logger.warn('Could not compare reverted entity with its base state', {
        source: 'PCDOverrides',
        meta: { databaseId, entityType: group.ref.entityType, name, error: String(error) },
      });
    }
    return null;
  }
}

/**
 * Reverts a locally overridden entity (all of its published user ops, or the selected `opIds`)
 * back to upstream.
 *
 * @throws OverrideRevertError 404 (`entity_not_found` | `op_not_found`) or 409
 *   (`op_not_revertible` | `selection_blocked` | `group_dependency` | `dependent_ops` |
 *   `collateral_ops` | `conflict_after_revert`); the op table is unchanged in every case.
 * @throws ResolvedConfigDatabaseNotFoundError when the database is missing, disabled or not built.
 */
export function revertEntityOverrides(input: RevertEntityOverridesInput): Promise<RevertResult> {
  const { databaseId } = input;
  return withLock(databaseId, async () => {
    const instance = requireReadyDatabase(databaseId);
    const plan = planRevert(databaseId, input, listPublishedUserOps(databaseId));

    await runAttempt({
      databaseId,
      instance,
      dropIds: plan.dropIds,
      reactivateIds: [],
      batchId: uuid(),
      snapshotDescription: `Before reverting local overrides of ${input.entityType} "${input.name}"`,
    });

    await logger.info('Reverted local overrides', {
      source: 'PCDOverrides',
      meta: {
        databaseId,
        entityType: input.entityType,
        name: input.name,
        revertedOpIds: plan.dropIds,
        cascadedEntities: plan.cascadedEntities,
      },
    });

    return {
      databaseId,
      ...plan.group.ref,
      name: input.name,
      revertedOpIds: plan.dropIds,
      cascadedEntities: plan.cascadedEntities,
      remainingOpIds: plan.remainingOpIds,
      resolvedMatchesBase:
        plan.remainingOpIds.length === 0 ? await computeResolvedMatchesBase(databaseId, plan.group) : null,
    };
  });
}

// ── Undo ──

/** Restore applied edits and originals dropped immediately before a conflict override superseded them. */
function findReactivatableOps(
  databaseId: number,
  dropIds: ReadonlySet<number>,
  undoneKey: string
): {
  reactivateIds: number[];
  previouslyConflictedIds: ReadonlySet<number>;
} {
  const superseded = pcdOpsQueries.listByDatabaseAndOrigin(databaseId, 'user', { states: ['superseded'] });
  const reactivate: number[] = [];
  const previouslyConflictedIds = new Set<number>();
  for (const op of superseded) {
    if (op.superseded_by_op_id === null || !dropIds.has(op.superseded_by_op_id)) continue;
    // Superseded within the undone action itself: the pre-action state never included it.
    if (actionKeyOf(op) === undoneKey) continue;
    const history = pcdOpHistoryQueries.listByOp(op.id).filter((row) => row.status !== 'superseded');
    const lastState = history[0];
    if (lastState?.status === 'applied') {
      reactivate.push(op.id);
    } else if (
      lastState?.status === 'dropped' &&
      (history[1]?.status === 'conflicted' || history[1]?.status === 'conflicted_pending')
    ) {
      // Manual override first drops the published conflict, then links it to its replacement.
      reactivate.push(op.id);
      previouslyConflictedIds.add(op.id);
    }
  }
  return { reactivateIds: sortedUnique(reactivate), previouslyConflictedIds };
}

/**
 * Undoes the most recent user action: drops every published user op sharing the latest op's
 * action key and reactivates the earlier edits that action's writes had superseded.
 *
 * @throws OverrideRevertError 404 `nothing_to_undo`; 409 `stale_action` | `collateral_ops` |
 *   `conflict_after_revert`.
 * @throws ResolvedConfigDatabaseNotFoundError when the database is missing, disabled or not built.
 */
export function undoLastAction(input: UndoLastActionInput): Promise<UndoResult> {
  const { databaseId, expectedActionId } = input;
  return withLock(databaseId, async () => {
    const instance = requireReadyDatabase(databaseId);
    const userOps = listPublishedUserOps(databaseId);
    if (userOps.length === 0) {
      throw new OverrideRevertError(404, 'nothing_to_undo', 'There are no local operations to undo');
    }

    let lastOp = userOps[0];
    for (const op of userOps) {
      if (op.id > lastOp.id) lastOp = op;
    }
    const key = actionKeyOf(lastOp);
    const actionId = key.slice(key.indexOf(':') + 1);
    if (expectedActionId !== undefined && expectedActionId !== actionId) {
      throw new OverrideRevertError(
        409,
        'stale_action',
        'The most recent action changed since it was displayed; refresh and try again'
      );
    }

    const dropIds = sortedUnique(userOps.filter((op) => actionKeyOf(op) === key).map((op) => op.id));
    const { reactivateIds, previouslyConflictedIds } = findReactivatableOps(databaseId, new Set(dropIds), key);

    const { entities } = resolveUserOpEntities(userOps);
    const dropSet = new Set(dropIds);
    const refs = [...entities.values()]
      .filter((group) => group.ops.some((op) => dropSet.has(op.id)))
      .map((group) => group.ref);

    await runAttempt({
      databaseId,
      instance,
      dropIds,
      reactivateIds,
      previouslyConflictedIds,
      batchId: uuid(),
      snapshotDescription: 'Before undoing the latest local action',
    });

    await logger.info('Undid last local action', {
      source: 'PCDOverrides',
      meta: { databaseId, actionKey: key, revertedOpIds: dropIds, reactivatedOpIds: reactivateIds },
    });

    return {
      databaseId,
      undoneActionId: actionId,
      revertedOpIds: dropIds,
      reactivatedOpIds: reactivateIds,
      entities: distinctRefs(refs),
    };
  });
}
