import type { CanaryInstanceResult } from '#lib/server/sync/canary/types.ts';
import { db } from '../../db.ts';
import {
  decodeRemainingPreview,
  decodeRemainingTargets,
  decodeSections,
  type EvidenceContextRow,
} from './rowDecoders.ts';
import type { RecordCanaryOutcomeInput } from './types.ts';

/** Value-guarded lifecycle transitions for `canary_rollouts`. */
export const canaryRolloutTransitionQueries = {
  /**
   * Record the classified canary outcome and apply the gate decision. Guarded to
   * `canary_running` so a re-run cannot overwrite an already-decided rollout;
   * re-issues `state_token` to `nextToken`.
   */
  recordCanaryOutcome(id: number, input: RecordCanaryOutcomeInput): boolean {
    const context = db.queryFirst<EvidenceContextRow>(
      'SELECT arr_type, remaining_targets, sections, started_at FROM canary_rollouts WHERE id = ?',
      id
    );
    if (!context) return false;
    const targets = decodeRemainingTargets(context.remaining_targets, context.arr_type);
    const sections = decodeSections(context.sections);
    const remainingPreview = decodeRemainingPreview(
      input.remainingPreview === null ? null : JSON.stringify(input.remainingPreview),
      context.arr_type,
      targets,
      sections,
      context.started_at
    );
    return (
      db.execute(
        `UPDATE canary_rollouts SET
					status = ?, canary_status = ?, canary_output = ?, canary_error = ?,
					canary_sync_history_id = ?, remaining_preview_evidence = ?, state_token = ?, finished_at = ?,
					updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'canary_running'`,
        input.status,
        input.canaryStatus,
        input.canaryOutput,
        input.canaryError,
        input.canarySyncHistoryId,
        JSON.stringify(remainingPreview),
        input.nextToken,
        input.finishedAt,
        id
      ) > 0
    );
  },

  /**
   * Transition the gate to `rolling_out`. Value-guarded on both the current
   * `awaiting_confirmation` state and the caller's `expectedToken` (the real
   * double-proceed guard); re-issues `state_token` to `nextToken`.
   */
  markRollingOut(id: number, expectedToken: string, nextToken: string): boolean {
    return (
      db.execute(
        `UPDATE canary_rollouts SET
					status = 'rolling_out', state_token = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'awaiting_confirmation' AND state_token = ?`,
        nextToken,
        id,
        expectedToken
      ) > 0
    );
  },

  /** Advance the batch cursor and persist accumulated results. Guarded to `rolling_out`. */
  recordBatchProgress(id: number, batchCursor: number, rolloutResults: CanaryInstanceResult[]): boolean {
    return (
      db.execute(
        `UPDATE canary_rollouts SET
					batch_cursor = ?, rollout_results = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'rolling_out'`,
        batchCursor,
        JSON.stringify(rolloutResults),
        id
      ) > 0
    );
  },

  /** Terminal transition of the rollout run. Guarded to `rolling_out`. */
  finishRollout(id: number, status: 'completed' | 'failed', finishedAt: string): boolean {
    return (
      db.execute(
        `UPDATE canary_rollouts SET
					status = ?, finished_at = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'rolling_out'`,
        status,
        finishedAt,
        id
      ) > 0
    );
  },

  /**
   * Abort at the gate. Value-guarded on `awaiting_confirmation` and the caller's
   * `expectedToken` so a stale gate view cannot abort a rollout that already
   * proceeded.
   */
  abort(id: number, expectedToken: string, finishedAt: string): boolean {
    return (
      db.execute(
        `UPDATE canary_rollouts SET
					status = 'aborted', finished_at = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'awaiting_confirmation' AND state_token = ?`,
        finishedAt,
        id,
        expectedToken
      ) > 0
    );
  },
};
