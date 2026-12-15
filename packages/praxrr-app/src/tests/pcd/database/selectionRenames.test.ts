/**
 * Profile renames that do not go through the edit routes (upstream pull, conflict override/align)
 * must reach the Arr sync selections of the owning database.
 */

import { assertEquals, assertExists } from '@std/assert';
import { db } from '#db/db.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { pcdManager } from '#pcd/index.ts';
import { alignConflict } from '#pcd/conflicts/align.ts';
import { overrideConflict } from '#pcd/conflicts/override.ts';
import { compile } from '#pcd/database/compiler.ts';
import { getCache } from '#pcd/database/registry.ts';
import * as delayProfiles from '#pcd/entities/delayProfiles/index.ts';
import * as qualityProfiles from '#pcd/entities/qualityProfiles/index.ts';
import { withUserOpAction } from '#pcd/ops/actionContext.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';
import { type GitFixture, qpYaml, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';

const INSTANCE_ID = 1;
const QP_DIR = 'quality-profiles';
const DP_DIR = 'delay-profiles';

function dpYaml(name: string, usenetDelay: number): string {
  return [
    `name: ${name}`,
    'preferredProtocol: prefer_usenet',
    `usenetDelay: ${usenetDelay}`,
    'torrentDelay: 0',
    'bypassIfHighestQuality: false',
    'bypassIfAboveCfScore: false',
    'minimumCfScore: 0',
    '',
  ].join('\n');
}

function select(databaseId: number, qualityProfileNames: string[], delayProfileName: string | null): void {
  db.execute(
    "INSERT OR IGNORE INTO arr_instances (id, name, type, url, api_key) VALUES (?, 'Radarr', 'radarr', 'http://x', '')",
    INSTANCE_ID
  );
  arrSyncQueries.saveQualityProfilesSync(
    INSTANCE_ID,
    qualityProfileNames.map((profileName) => ({ databaseId, profileName })),
    { trigger: 'manual', cron: null }
  );
  arrSyncQueries.saveDelayProfilesSync(INSTANCE_ID, {
    databaseId: delayProfileName === null ? null : databaseId,
    profileName: delayProfileName,
    trigger: 'manual',
    cron: null,
  });
}

function selectedQualityProfiles(databaseId: number): string[] {
  return arrSyncQueries
    .getQualityProfilesSync(INSTANCE_ID)
    .selections.filter((selection) => selection.databaseId === databaseId)
    .map((selection) => selection.profileName)
    .sort();
}

function selectedDelayProfile(): string | null {
  return arrSyncQueries.getDelayProfilesSync(INSTANCE_ID).profileName;
}

async function pull(fixture: GitFixture): Promise<void> {
  await fixture.pushUpstream('upstream change');
  const result = await pcdManager.sync(fixture.databaseId);
  assertEquals(result.error, undefined);
  assertEquals(result.success, true);
}

function fixtureTest(name: string, seed: Record<string, string>, fn: (fixture: GitFixture) => Promise<void>): void {
  migratedTest(name, async () => {
    const fixture = await setUpGitFixture(async (local) => {
      for (const [path, content] of Object.entries(seed)) await writeEntity(local, path, content);
    });
    try {
      await fn(fixture);
    } finally {
      await fixture.cleanup();
    }
  });
}

async function userUpdateQualityProfile(
  databaseId: number,
  name: string,
  input: { name: string; description: string }
): Promise<void> {
  const cache = getCache(databaseId);
  assertExists(cache);
  const row = await cache.kb
    .selectFrom('quality_profiles')
    .select('id')
    .where('name', '=', name)
    .executeTakeFirstOrThrow();
  const current = await qualityProfiles.general(cache, row.id);
  assertExists(current);
  const result = await withUserOpAction(() =>
    qualityProfiles.updateGeneral({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: { ...input, tags: [], language: current.language },
    })
  );
  assertEquals(result.success, true);
}

async function userUpdateDelayProfile(
  databaseId: number,
  name: string,
  input: { name: string; usenetDelay: number }
): Promise<void> {
  const cache = getCache(databaseId);
  assertExists(cache);
  const current = await delayProfiles.getByName(cache, name);
  assertExists(current);
  const result = await withUserOpAction(() =>
    delayProfiles.update({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: {
        ...input,
        preferredProtocol: current.preferred_protocol,
        torrentDelay: current.torrent_delay ?? 0,
        bypassIfHighestQuality: current.bypass_if_highest_quality,
        bypassIfAboveCfScore: current.bypass_if_above_custom_format_score,
        minimumCfScore: current.minimum_custom_format_score ?? 0,
      },
    })
  );
  assertEquals(result.success, true);
}

function conflictedOpIds(databaseId: number): number[] {
  return pcdOpHistoryQueries.listLatestConflictsByDatabase(databaseId).map((conflict) => conflict.op.id);
}

const SEED = {
  [`${QP_DIR}/hd.yaml`]: qpYaml('HD', 'hd profile'),
  [`${QP_DIR}/uhd.yaml`]: qpYaml('UHD', 'uhd profile'),
  [`${DP_DIR}/standard.yaml`]: dpYaml('Standard', 20),
};

fixtureTest('pull: a rename inside the same entity file moves the selections', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  const otherDatabaseId = databaseInstancesQueries.create({
    uuid: crypto.randomUUID(),
    name: 'other',
    repositoryUrl: 'https://example.invalid/praxrr/other-db',
    localPath: '/nonexistent/praxrr-selection-renames',
  });
  select(databaseId, ['HD', 'UHD'], 'Standard');
  db.execute(
    "INSERT INTO arr_sync_quality_profiles (instance_id, database_id, profile_name) VALUES (?, ?, 'HD')",
    INSTANCE_ID,
    otherDatabaseId
  );

  // Content changes too: the file is what identifies the profile.
  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYaml('HD Bluray', 'reworked'));
  await writeEntity(upstreamPath, `${DP_DIR}/standard.yaml`, dpYaml('Standard v2', 45));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray', 'UHD']);
  assertEquals(selectedDelayProfile(), 'Standard v2');
  assertEquals(selectedQualityProfiles(otherDatabaseId), ['HD']);
});

fixtureTest('pull: a rename that also moves the file is followed by identical content', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['HD'], 'Standard');

  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/hd.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/hd-bluray.yaml`, qpYaml('HD Bluray', 'hd profile'));
  await Deno.remove(`${upstreamPath}/entities/${DP_DIR}/standard.yaml`);
  await writeEntity(upstreamPath, `${DP_DIR}/standard-v2.yaml`, dpYaml('Standard v2', 20));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray']);
  assertEquals(selectedDelayProfile(), 'Standard v2');
});

fixtureTest('pull: chained renames keep every selection on its own profile', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['HD', 'UHD'], null);

  // HD takes over the name UHD while UHD becomes "UHD Remux".
  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYaml('UHD', 'hd profile'));
  await writeEntity(upstreamPath, `${QP_DIR}/uhd.yaml`, qpYaml('UHD Remux', 'uhd profile'));
  await pull(fixture);
  assertEquals(selectedQualityProfiles(databaseId), ['UHD', 'UHD Remux']);

  // With only one of them selected, the selection follows the profile, not the reused name.
  select(databaseId, ['UHD'], null);
  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYaml('UHD Remux', 'hd profile'));
  await writeEntity(upstreamPath, `${QP_DIR}/uhd.yaml`, qpYaml('UHD', 'uhd profile'));
  await pull(fixture);
  assertEquals(selectedQualityProfiles(databaseId), ['UHD Remux']);
});

fixtureTest('pull: a new profile reusing the old name does not capture the selection', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['HD'], 'Standard');

  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYaml('HD Bluray', 'hd profile'));
  await writeEntity(upstreamPath, `${QP_DIR}/new.yaml`, qpYaml('HD', 'unrelated'));
  await writeEntity(upstreamPath, `${DP_DIR}/standard.yaml`, dpYaml('Standard v2', 20));
  await writeEntity(upstreamPath, `${DP_DIR}/new.yaml`, dpYaml('Standard', 99));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray']);
  assertEquals(selectedDelayProfile(), 'Standard v2');
});

fixtureTest('pull: a profile moved to another file under the same name stays selected', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['HD'], null);

  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/hd.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/moved.yaml`, qpYaml('HD', 'edited'));
  await writeEntity(upstreamPath, `${QP_DIR}/twin.yaml`, qpYaml('HD Twin', 'hd profile'));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['HD']);
});

fixtureTest('pull: a removal or an ambiguous replacement leaves the selection alone', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['HD', 'UHD'], 'Standard');

  // HD: replaced by a different profile. UHD: two identical candidates. Standard: just removed.
  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/hd.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/sd.yaml`, qpYaml('SD', 'something else'));
  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/uhd.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/uhd-a.yaml`, qpYaml('UHD A', 'uhd profile'));
  await writeEntity(upstreamPath, `${QP_DIR}/uhd-b.yaml`, qpYaml('UHD B', 'uhd profile'));
  await Deno.remove(`${upstreamPath}/entities/${DP_DIR}/standard.yaml`);
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['HD', 'UHD']);
  assertEquals(selectedDelayProfile(), 'Standard');
});

const TWIN_SEED = {
  [`${QP_DIR}/a.yaml`]: qpYaml('A', 'same'),
  [`${QP_DIR}/b.yaml`]: qpYaml('B', 'same'),
};

fixtureTest('pull: a removed profile never claims the rename of an identical one', TWIN_SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['A', 'B'], null);

  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/a.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/b.yaml`, qpYaml('C', 'same'));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['A', 'C']);
});

fixtureTest('pull: two removed profiles do not merge into one identical addition', TWIN_SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['A', 'B'], null);

  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/a.yaml`);
  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/b.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/c.yaml`, qpYaml('C', 'same'));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['A', 'B']);
});

fixtureTest('pull: an unselected identical removal makes the match ambiguous', TWIN_SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  select(databaseId, ['A'], null);

  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/a.yaml`);
  await Deno.remove(`${upstreamPath}/entities/${QP_DIR}/b.yaml`);
  await writeEntity(upstreamPath, `${QP_DIR}/c.yaml`, qpYaml('C', 'same'));
  await pull(fixture);

  assertEquals(selectedQualityProfiles(databaseId), ['A']);
});

fixtureTest('automatic override of a double rename keeps the original profile selected', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  fixture.setStrategy('override');
  select(databaseId, ['HD'], null);
  await userUpdateQualityProfile(databaseId, 'HD', { name: 'My HD', description: 'hd profile' });

  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYaml('HD Bluray', 'hd profile'));
  await pull(fixture);

  // The override re-creates "My HD" as an empty profile (YAN-3537); the selection must not use it.
  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray']);
});

/**
 * Local renames left in conflict under the `ask` strategy. The quality profile's upstream rename is
 * an update op (the shape `followRenameChain` resolves); the delay profile's local op also edits a
 * field that the pull changes. Both profiles then carry their upstream name.
 */
async function setUpRenameConflicts(fixture: GitFixture): Promise<number[]> {
  const { databaseId, localPath, upstreamPath } = fixture;
  fixture.setStrategy('ask');
  select(databaseId, ['HD'], 'Standard');
  await userUpdateQualityProfile(databaseId, 'HD', { name: 'My HD', description: 'hd profile' });
  await userUpdateDelayProfile(databaseId, 'Standard', { name: 'My Delay', usenetDelay: 99 });
  assertEquals(selectedQualityProfiles(databaseId), ['My HD']);
  assertEquals(selectedDelayProfile(), 'My Delay');

  await writeEntity(upstreamPath, `${DP_DIR}/standard.yaml`, dpYaml('Standard', 45));
  await pull(fixture);

  pcdOpsQueries.create({
    databaseId,
    origin: 'base',
    state: 'published',
    source: 'repo',
    sequence: Number.MAX_SAFE_INTEGER,
    sql: `UPDATE "quality_profiles" SET "name" = 'HD Bluray' WHERE "name" = 'HD'`,
    metadata: JSON.stringify({ operation: 'update', entity: 'quality_profile', name: 'HD Bluray' }),
    desiredState: JSON.stringify({ name: { from: 'HD', to: 'HD Bluray' } }),
  });
  await compile(localPath, databaseId);

  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray']);
  assertEquals(selectedDelayProfile(), 'Standard');
  const opIds = conflictedOpIds(databaseId);
  assertEquals(opIds.length, 2);
  return opIds;
}

fixtureTest('conflict override: selections follow the re-applied local rename', SEED, async (fixture) => {
  const { databaseId } = fixture;
  for (const opId of await setUpRenameConflicts(fixture)) {
    const result = await overrideConflict({ databaseId, opId });
    assertEquals(result.error, undefined);
  }

  assertEquals(selectedQualityProfiles(databaseId), ['My HD']);
  assertEquals(selectedDelayProfile(), 'My Delay');
});

fixtureTest('conflict align: selections keep the upstream name', SEED, async (fixture) => {
  const { databaseId } = fixture;
  for (const opId of await setUpRenameConflicts(fixture)) {
    const result = await alignConflict({ databaseId, opId });
    assertEquals(result.success, true);
  }

  assertEquals(selectedQualityProfiles(databaseId), ['HD Bluray']);
  assertEquals(selectedDelayProfile(), 'Standard');
});

fixtureTest('automatic override during a pull keeps the local name selected', SEED, async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  fixture.setStrategy('override');
  select(databaseId, [], 'Standard');
  await userUpdateDelayProfile(databaseId, 'Standard', { name: 'My Delay', usenetDelay: 99 });

  await writeEntity(upstreamPath, `${DP_DIR}/standard.yaml`, dpYaml('Standard', 45));
  await pull(fixture);

  assertEquals(conflictedOpIds(databaseId), []);
  assertEquals(selectedDelayProfile(), 'My Delay');
});
