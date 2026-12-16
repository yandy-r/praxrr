/**
 * Overriding a local profile rename after upstream renamed the same profile inside its entity file
 * (YAN-3537). The YAML import rewrites the profile's create op in place, so no rename op exists to
 * follow: the override must find the profile through the op that created it, rename that profile,
 * and never re-create an empty one under the local name.
 */

import { assertEquals, assertExists } from '@std/assert';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdManager } from '#pcd/index.ts';
import { overrideConflict } from '#pcd/conflicts/override.ts';
import { getCache } from '#pcd/database/registry.ts';
import * as delayProfiles from '#pcd/entities/delayProfiles/index.ts';
import * as qualityProfiles from '#pcd/entities/qualityProfiles/index.ts';
import { withUserOpAction } from '#pcd/ops/actionContext.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';
import { type GitFixture, qpYaml, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';

const QP_DIR = 'quality-profiles';
const DP_DIR = 'delay-profiles';

function qpYamlWithMinimumScore(name: string, description: string, minimumScore: number): string {
  return qpYaml(name, description).replace('minimumScore: 0', `minimumScore: ${minimumScore}`);
}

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

const SEED = {
  [`${QP_DIR}/hd.yaml`]: qpYaml('HD', 'hd profile'),
  [`${DP_DIR}/standard.yaml`]: dpYaml('Standard', 20),
};

function fixtureTest(name: string, fn: (fixture: GitFixture) => Promise<void>): void {
  migratedTest(name, async () => {
    const fixture = await setUpGitFixture(async (local) => {
      for (const [path, content] of Object.entries(SEED)) await writeEntity(local, path, content);
    });
    try {
      await fn(fixture);
    } finally {
      await fixture.cleanup();
    }
  });
}

async function pull(fixture: GitFixture): Promise<void> {
  await fixture.pushUpstream('upstream change');
  const result = await pcdManager.sync(fixture.databaseId);
  assertEquals(result.error, undefined);
  assertEquals(result.success, true);
}

function conflictedOpIds(databaseId: number): number[] {
  return pcdOpHistoryQueries.listLatestConflictsByDatabase(databaseId).map((conflict) => conflict.op.id);
}

async function renameQualityProfile(databaseId: number, from: string, to: string): Promise<void> {
  const cache = getCache(databaseId);
  assertExists(cache);
  const row = await cache.kb
    .selectFrom('quality_profiles')
    .select('id')
    .where('name', '=', from)
    .executeTakeFirstOrThrow();
  const current = await qualityProfiles.general(cache, row.id);
  assertExists(current);
  const result = await withUserOpAction(() =>
    qualityProfiles.updateGeneral({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: { name: to, description: current.description ?? '', tags: [], language: current.language },
    })
  );
  assertEquals(result.success, true);
}

async function renameDelayProfile(databaseId: number, from: string, to: string): Promise<void> {
  const cache = getCache(databaseId);
  assertExists(cache);
  const current = await delayProfiles.getByName(cache, from);
  assertExists(current);
  const result = await withUserOpAction(() =>
    delayProfiles.update({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: {
        name: to,
        preferredProtocol: current.preferred_protocol,
        usenetDelay: current.usenet_delay ?? 0,
        torrentDelay: current.torrent_delay ?? 0,
        bypassIfHighestQuality: current.bypass_if_highest_quality,
        bypassIfAboveCfScore: current.bypass_if_above_custom_format_score,
        minimumCfScore: current.minimum_custom_format_score ?? 0,
      },
    })
  );
  assertEquals(result.success, true);
}

async function qualityProfileRows(
  databaseId: number
): Promise<Array<{ name: string; description: string | null; minimum_custom_format_score: number }>> {
  const cache = getCache(databaseId);
  assertExists(cache);
  return await cache.kb
    .selectFrom('quality_profiles')
    .select(['name', 'description', 'minimum_custom_format_score'])
    .orderBy('name')
    .execute();
}

async function delayProfileRows(databaseId: number): Promise<Array<{ name: string; usenet_delay: number | null }>> {
  const cache = getCache(databaseId);
  assertExists(cache);
  return await cache.kb.selectFrom('delay_profiles').select(['name', 'usenet_delay']).orderBy('name').execute();
}

fixtureTest('automatic override renames the upstream-renamed quality profile', async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  fixture.setStrategy('override');
  await renameQualityProfile(databaseId, 'HD', 'My HD');

  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYamlWithMinimumScore('HD Bluray', 'hd profile', 7));
  await pull(fixture);

  assertEquals(conflictedOpIds(databaseId), []);
  assertEquals(await qualityProfileRows(databaseId), [
    { name: 'My HD', description: 'hd profile', minimum_custom_format_score: 7 },
  ]);
});

fixtureTest('manual override renames the upstream-renamed quality profile', async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  fixture.setStrategy('ask');
  await renameQualityProfile(databaseId, 'HD', 'My HD');

  await writeEntity(upstreamPath, `${QP_DIR}/hd.yaml`, qpYamlWithMinimumScore('HD Bluray', 'hd profile', 7));
  await pull(fixture);

  const opIds = conflictedOpIds(databaseId);
  assertEquals(opIds.length, 1);
  const result = await overrideConflict({ databaseId, opId: opIds[0] });
  assertEquals(result.error, undefined);
  assertEquals(result.success, true);

  assertEquals(conflictedOpIds(databaseId), []);
  assertEquals(await qualityProfileRows(databaseId), [
    { name: 'My HD', description: 'hd profile', minimum_custom_format_score: 7 },
  ]);
});

fixtureTest('override renames the upstream-renamed delay profile', async (fixture) => {
  const { databaseId, upstreamPath } = fixture;
  fixture.setStrategy('ask');
  await renameDelayProfile(databaseId, 'Standard', 'My Delay');

  await writeEntity(upstreamPath, `${DP_DIR}/standard.yaml`, dpYaml('Standard Plus', 45));
  await pull(fixture);

  const opIds = conflictedOpIds(databaseId);
  assertEquals(opIds.length, 1);
  const result = await overrideConflict({ databaseId, opId: opIds[0] });
  assertEquals(result.error, undefined);
  assertEquals(result.success, true);

  assertEquals(await delayProfileRows(databaseId), [{ name: 'My Delay', usenet_delay: 45 }]);
});
