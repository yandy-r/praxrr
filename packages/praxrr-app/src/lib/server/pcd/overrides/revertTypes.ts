/**
 * Local overrides revert/undo: public input/result types and the typed revert error.
 */

import type { ArrAppType } from '#shared/pcd/types.ts';
import type { ResolvedEntityType } from '../resolved/types.ts';
import type { EntityRef } from './types.ts';

export type OverrideRevertErrorReason =
  | 'entity_not_found'
  | 'op_not_found'
  | 'nothing_to_undo'
  | 'group_dependency'
  | 'dependent_ops'
  | 'selection_blocked'
  | 'op_not_revertible'
  | 'conflict_after_revert'
  | 'collateral_ops'
  | 'stale_action';

/** Expected, user-actionable failure of a revert/undo (404 or 409); anything else is a plain Error. */
export class OverrideRevertError extends Error {
  readonly status: 404 | 409;
  readonly reason: OverrideRevertErrorReason;
  readonly blockingOpIds?: number[];
  readonly entities?: EntityRef[];

  constructor(
    status: 404 | 409,
    reason: OverrideRevertErrorReason,
    message: string,
    details: { blockingOpIds?: number[]; entities?: EntityRef[] } = {}
  ) {
    super(message);
    this.name = 'OverrideRevertError';
    this.status = status;
    this.reason = reason;
    if (details.blockingOpIds) this.blockingOpIds = details.blockingOpIds;
    if (details.entities) this.entities = details.entities;
  }
}

export function isOverrideRevertError(error: unknown): error is OverrideRevertError {
  return error instanceof OverrideRevertError;
}

export interface RevertEntityOverridesInput {
  databaseId: number;
  entityType: ResolvedEntityType;
  /** Required by the caller for arr-scoped entity types; `undefined` for arr-agnostic ones. */
  arrType?: ArrAppType;
  /** The entity's CURRENT name. */
  name: string;
  /** Revert only these ops; omitted = every published user op of the entity. */
  opIds?: number[];
  /** Also drop ops that share a `group_id` with the selection but belong to other entities. */
  cascadeGroup?: boolean;
}

export interface RevertResult extends EntityRef {
  databaseId: number;
  revertedOpIds: number[];
  cascadedEntities: EntityRef[];
  remainingOpIds: number[];
  /** Only computed for a full revert; `null` when not comparable (partial, or absent in both layers). */
  resolvedMatchesBase: boolean | null;
}

export interface UndoLastActionInput {
  databaseId: number;
  /** Value guard: the action id the caller displayed; mismatch fails with 409 `stale_action`. */
  expectedActionId?: string;
}

export interface UndoResult {
  databaseId: number;
  undoneActionId: string;
  revertedOpIds: number[];
  reactivatedOpIds: number[];
  entities: EntityRef[];
}
