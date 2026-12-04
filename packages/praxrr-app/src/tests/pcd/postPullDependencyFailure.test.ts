/**
 * Regression (YAN-1694): after a pull whose dependency sync fails, the clone already matches the
 * remote, so a later sync sees "no updates". It must not report success while the dependencies
 * are still invalid; it has to retry the interrupted post-pull work until it completes.
 */
import { assert, assertEquals, assertFalse } from '@std/assert';
import { databaseInstancesQueries } from '$db/queries/databaseInstances.ts';
import { hasPostPullPending } from '$pcd/git/postPullMarker.ts';
import { pcdManager } from '$pcd/index.ts';
import { migratedTest } from './snapshots/rollbackTestHelpers.ts';
import { cfDescription, cfYaml, setUpGitFixture, writeEntity } from './incoming/incomingTestHelpers.ts';

const SCHEMA_ENV = 'PRAXRR_SCHEMA_LOCAL_PATH';

migratedTest('a second sync after a failed post-pull dependency sync does not report success', async () => {
  const fixture = await setUpGitFixture(async (local) => {
    await writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one'));
  });
  const { databaseId, localPath } = fixture;
  // setUpGitFixture points the schema dependency at the repo's own schema package.
  const validSchemaPath = Deno.env.get(SCHEMA_ENV);
  assert(validSchemaPath, `${SCHEMA_ENV} should be set by the fixture`);

  try {
    await writeEntity(fixture.upstreamPath, 'custom-formats/a.yaml', cfYaml('A', 'two'));
    await fixture.pushUpstream('upstream changes A');
    const syncedAtBefore = databaseInstancesQueries.getById(databaseId)?.last_synced_at ?? null;

    // The dependency becomes unavailable: every syncDependencies call fails.
    Deno.env.set(SCHEMA_ENV, `${fixture.root}/missing-schema`);

    const first = await pcdManager.sync(databaseId);
    assertFalse(first.success, 'the sync that pulled must fail when its dependency sync fails');
    assert(await hasPostPullPending(localPath), 'the failed post-pull work must stay pending');

    // No new upstream commits: the update check alone would report "up to date".
    const updates = await pcdManager.checkForUpdates(databaseId);
    assertFalse(updates.hasUpdates);

    const second = await pcdManager.sync(databaseId);
    assertFalse(second.success, 'a later sync must not report success while dependencies are still invalid');
    assert(await hasPostPullPending(localPath), 'the post-pull work must remain pending after the retry fails');
    assertEquals(databaseInstancesQueries.getById(databaseId)?.last_synced_at ?? null, syncedAtBefore);
    assertEquals(await cfDescription(databaseId, 'A'), 'one');

    // Once the dependency is available again, the next sync finishes the interrupted work.
    Deno.env.set(SCHEMA_ENV, validSchemaPath);
    const third = await pcdManager.sync(databaseId);
    assertEquals(third.success, true, third.error);
    assertFalse(await hasPostPullPending(localPath));
    assertEquals(await cfDescription(databaseId, 'A'), 'two');
  } finally {
    await fixture.cleanup();
  }
});
