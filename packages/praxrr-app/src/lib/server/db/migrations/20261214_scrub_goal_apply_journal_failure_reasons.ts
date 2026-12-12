import type { Migration } from '../migrations.ts';

/**
 * The fixed text that internal (5xx) Quality Goals apply/reconcile failures journal since YAN-1685.
 * Frozen here on purpose: a migration must keep doing the same thing even if the runtime message
 * (`GOAL_APPLY_FAILED_MESSAGE` in `#lib/server/goals/applyStatus.ts`) is reworded later. A test
 * pins it to the runtime constant as of this migration.
 */
export const SCRUBBED_GOAL_APPLY_FAILURE_REASON = 'Goal apply failed. Check the server logs for details.';

/**
 * Migration 20261214: Scrub raw exception text from failed quality goal apply journal rows.
 *
 * Before YAN-1685, an internal apply/reconcile failure journaled the raw exception text in
 * `quality_goal_apply_journal.failure_reason`, and the apply-status GET and binding response
 * return that column. Raw text can carry SQL, file paths, or secrets. New failures already journal
 * the fixed message; this rewrites older failed rows to it.
 *
 * Value-guard conflicts (409) keep their text: the UI shows it as-is, and runtime detects them with
 * `/value-guard gate/i`, matched here case-insensitively by `LIKE`. Rows with no reason are left
 * alone. The update is idempotent.
 *
 * `down` is a no-op: the scrubbed text is not kept anywhere, by design.
 */
export const migration: Migration = {
  version: 20261214,
  name: 'Scrub goal apply journal failure reasons',

  up: `
		UPDATE quality_goal_apply_journal
		SET failure_reason = '${SCRUBBED_GOAL_APPLY_FAILURE_REASON}'
		WHERE status = 'failed'
			AND failure_reason IS NOT NULL
			AND failure_reason <> '${SCRUBBED_GOAL_APPLY_FAILURE_REASON}'
			AND failure_reason NOT LIKE '%value-guard gate%';
	`,

  down: `SELECT 1;`,
};
