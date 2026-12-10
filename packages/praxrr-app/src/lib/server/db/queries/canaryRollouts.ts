import { canaryRolloutReadQueries } from './canaryRollouts/readQueries.ts';
import { canaryRolloutTransitionQueries } from './canaryRollouts/transitionQueries.ts';

export type { InsertCanaryRolloutInput, RecordCanaryOutcomeInput } from './canaryRollouts/types.ts';

/**
 * Queries for `canary_rollouts`. A rollout is scoped to exactly one
 * `arr_type` (no sibling fallback) and moves through a guarded lifecycle:
 * `canary_running` -> (`awaiting_confirmation` | `aborted` | `failed`) ->
 * `rolling_out` -> (`completed` | `failed` | `aborted`).
 *
 * Every state transition is a value-guarded UPDATE (status and/or `state_token`)
 * so a stale caller cannot double-proceed or resurrect a terminal row. Guarded
 * mutators return `db.execute(...) > 0`. Mirrors the raw-SQL query-module shape of
 * `pcdRollbacks.ts` / `syncHistory.ts`.
 */

export const canaryRolloutQueries = {
  ...canaryRolloutReadQueries,
  ...canaryRolloutTransitionQueries,
};
