import type {
  CanaryArrType,
  CanaryRolloutDetail,
  CanaryRolloutRow,
  CanaryRolloutSummary,
} from '#lib/server/sync/canary/types.ts';
import { db } from '../../db.ts';
import { rowToDetail, rowToSummary, SUMMARY_COLUMNS } from './rowDecoders.ts';
import type { InsertCanaryRolloutInput } from './types.ts';

/** Insert and read queries for `canary_rollouts`. */
export const canaryRolloutReadQueries = {
  /** Open a rollout in `canary_running` state. Returns the new row id. */
  insert(input: InsertCanaryRolloutInput): number {
    db.execute(
      `INSERT INTO canary_rollouts (
				arr_type, status, canary_instance_id, canary_instance_name, sections,
				max_batch_size, partial_policy, remaining_targets, trigger, started_at, state_token
			) VALUES (?, 'canary_running', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.arrType,
      input.canaryInstanceId,
      input.canaryInstanceName,
      input.sections ? JSON.stringify(input.sections) : null,
      input.maxBatchSize,
      input.partialPolicy,
      JSON.stringify(input.remainingTargets),
      input.trigger,
      input.startedAt,
      input.stateToken
    );
    const row = db.queryFirst<{ id: number }>('SELECT last_insert_rowid() AS id');
    return row?.id ?? 0;
  },

  /** Full detail for a single rollout, or undefined if unknown. */
  getById(id: number): CanaryRolloutDetail | undefined {
    const row = db.queryFirst<CanaryRolloutRow>('SELECT * FROM canary_rollouts WHERE id = ?', id);
    return row ? rowToDetail(row) : undefined;
  },

  /**
   * Whether a rollout of `arrType` is still in flight (`canary_running`, `awaiting_confirmation`,
   * or `rolling_out`). Scoped to one `arr_type` so a Sonarr rollout never gates Radarr.
   */
  hasActiveForArrType(arrType: CanaryArrType): boolean {
    const row = db.queryFirst<{ id: number }>(
      `SELECT id FROM canary_rollouts
			WHERE arr_type = ? AND status IN ('canary_running', 'awaiting_confirmation', 'rolling_out')
			LIMIT 1`,
      arrType
    );
    return row !== undefined;
  },

  /** Paginated list of summaries, newest first (stable id tiebreak). */
  listRecent(limit: number, offset: number): CanaryRolloutSummary[] {
    const rows = db.query<CanaryRolloutRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM canary_rollouts
			ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?`,
      limit,
      offset
    );
    return rows.map(rowToSummary);
  },
};
