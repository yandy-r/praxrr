import type { Migration } from '../migrations.ts';

/**
 * Migration 20261217: Mark the setup wizard completed on installs that predate it (YAN-485).
 *
 * Migration 20260707 added `wizard_completed` defaulting to 0 without a backfill, so deployments
 * configured before the wizard existed were redirected to `/setup` on every page after upgrading.
 *
 * An install predates the wizard when it holds an Arr instance or database created before 20260707
 * was applied. The comparison is strict because a fresh install applies every migration before it
 * creates any entity, possibly within the same second; its wizard, even part-way through, is left
 * alone. Skipped wizards are left alone too, so their "Finish setup" checklist still shows.
 *
 * `down` is a no-op: backfilled rows cannot be told apart from wizards the user completed.
 */
export const migration: Migration = {
  version: 20261217,
  name: 'Backfill setup wizard completion for pre-wizard installs',

  up: `
		UPDATE setup_state
		SET wizard_completed = 1,
			updated_at = CURRENT_TIMESTAMP
		WHERE wizard_completed = 0
			AND wizard_dismissed_at IS NULL
			AND EXISTS (
				SELECT 1
				FROM migrations m
				WHERE m.version = 20260707
					AND (
						EXISTS (SELECT 1 FROM arr_instances a WHERE a.created_at < m.applied_at)
						OR EXISTS (SELECT 1 FROM database_instances d WHERE d.created_at < m.applied_at)
					)
			);
	`,

  down: `SELECT 1;`,
};
