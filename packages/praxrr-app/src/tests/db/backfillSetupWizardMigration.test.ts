import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';
import { setupStateQueries } from '#db/queries/setupState.ts';

const WIZARD_VERSION = 20260707;
const BACKFILL_VERSION = 20261217;
const BEFORE_WIZARD = '2026-01-01 00:00:00';
const WIZARD_APPLIED = '2026-08-01 00:00:00';
const AFTER_WIZARD = '2026-08-01 00:00:01';

/** Runs the body against a fresh, unmigrated SQLite file under a temp base path. */
function migrationTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/backfill-setup-wizard-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

async function migrateBelow(version: number): Promise<void> {
  await migrationRunner.up(loadMigrations().filter((m) => m.version < version));
}

/** An install already on a release that shipped the wizard, but not the backfill. */
async function migrateToWizardRelease(): Promise<void> {
  await migrateBelow(BACKFILL_VERSION);
  db.execute('UPDATE migrations SET applied_at = ? WHERE version = ?', WIZARD_APPLIED, WIZARD_VERSION);
}

function insertArrInstance(createdAt: string): void {
  db.execute(
    `INSERT INTO arr_instances (name, type, url, api_key, created_at)
     VALUES ('radarr', 'radarr', 'http://localhost:7878', '', ?)`,
    createdAt
  );
}

function insertDatabaseInstance(createdAt: string): void {
  db.execute(
    `INSERT INTO database_instances (uuid, name, repository_url, local_path, created_at)
     VALUES ('uuid-1', 'db-one', 'https://example.com/db.git', '/tmp/db-one', ?)`,
    createdAt
  );
}

migrationTest('a fresh install still runs the setup wizard', async () => {
  await runMigrations();
  assertEquals(setupStateQueries.wizardShouldRun(), true);
});

for (const [label, insert] of [
  ['Arr instance', insertArrInstance],
  ['database', insertDatabaseInstance],
] as const) {
  migrationTest(`a pre-wizard install with an existing ${label} upgrades without the wizard`, async () => {
    await migrateBelow(WIZARD_VERSION);
    insert(BEFORE_WIZARD);

    await runMigrations();
    assertEquals(setupStateQueries.getWizardState().completed, true);
    assertEquals(setupStateQueries.wizardShouldRun(), false);
  });

  migrationTest(`an already upgraded install with a pre-wizard ${label} is released from the wizard`, async () => {
    await migrateToWizardRelease();
    insert(BEFORE_WIZARD);
    assertEquals(setupStateQueries.wizardShouldRun(), true);

    await runMigrations();
    assertEquals(setupStateQueries.wizardShouldRun(), false);
  });

  // Fresh installs auto-link the default database in the same startup, possibly in the same second.
  for (const createdAt of [WIZARD_APPLIED, AFTER_WIZARD]) {
    migrationTest(`a fresh install part-way through the wizard keeps it (${label} at ${createdAt})`, async () => {
      await migrateToWizardRelease();
      insert(createdAt);
      setupStateQueries.setWizardStep('select-profiles');

      await runMigrations();
      assertEquals(setupStateQueries.getWizardState(), {
        completed: false,
        dismissedAt: null,
        currentStep: 'select-profiles',
      });
    });
  }
}

migrationTest('a skipped wizard stays skipped, so its "Finish setup" checklist is kept', async () => {
  await migrateToWizardRelease();
  insertArrInstance(BEFORE_WIZARD);
  setupStateQueries.markWizardDismissed();
  const before = setupStateQueries.get();

  await runMigrations();
  assertEquals(setupStateQueries.get(), before);
});
