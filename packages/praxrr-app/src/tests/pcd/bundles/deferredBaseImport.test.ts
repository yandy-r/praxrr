import { assert, assertEquals } from '@std/assert';
import { databaseInstancesQueries, type ConflictStrategy } from '#db/queries/databaseInstances.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { executeEntity } from '#pcd/bundles/importEntityWrite.ts';
import type { PlannedEntity } from '#pcd/bundles/importPlan.ts';
import { _bundleImportDependencies, importBundle, planBundle } from '#pcd/bundles/index.ts';
import { BaseReplayCache } from '#pcd/database/baseReplayCache.ts';
import { compile, withAutoOverrideSuppressed } from '#pcd/database/compiler.ts';
import { getCache, getRegisteredCache } from '#pcd/database/registry.ts';
import { writeOperationsFromSql } from '#pcd/ops/writer.ts';
import { withDeferredBaseCompile } from '#pcd/ops/writerContext.ts';
import type { PCDCache } from '#pcd/index.ts';
import type { PcdBundle } from '#shared/pcd/bundle.ts';
import type { EntityType, PortableCustomFormat, PortableEntityData } from '#shared/pcd/portable.ts';
import {
  bundleOf,
  bundleTest,
  createPcd,
  customFormatData,
  liveCache,
  namesIn,
  qualityProfileData,
  regexData,
  scoredFormatNames,
  seedEntity,
} from './bundleTestHelpers.ts';

const OVERWRITE = { default: 'overwrite', perEntity: {} } as const;
const SKIP = { default: 'skip', perEntity: {} } as const;

function withTests(data: PortableEntityData, ...titles: string[]): PortableEntityData {
  return {
    ...(data as PortableCustomFormat),
    tests: titles.map((title) => ({ title, type: 'movie', shouldMatch: true, description: null })),
  };
}

/** A CF without conditions: re-importing it unchanged writes nothing but its test changes. */
function bareFormatData(name: string): PortableEntityData {
  return { name, description: null, includeInRename: false, tags: [], conditions: [], tests: [] };
}

function pathOf(databaseId: number): string {
  return databaseInstancesQueries.getById(databaseId)!.local_path;
}

async function userSql(databaseId: number, sql: string, name: string, desiredState: Record<string, unknown>) {
  const result = await writeOperationsFromSql({
    databaseId,
    layer: 'user',
    description: 'seed user override',
    operations: [
      {
        sql,
        metadata: {
          operation: 'update',
          entity: 'regular_expression',
          name,
          stableKey: { key: 'regular_expression_name', value: name },
          changedFields: Object.keys(desiredState),
          summary: 'seed',
          title: 'seed',
        },
        desiredState,
      },
    ],
  });
  assert(result.success, result.error);
}

/**
 * Base drafts (including a CF test create the import cancels out) under a tweak that reads and
 * rewrites base rows, and user ops overriding both entities the import overwrites and ones it adds.
 */
async function createLayeredPcd(conflictStrategy: ConflictStrategy): Promise<number> {
  const databaseId = await createPcd({ withToken: true });
  databaseInstancesQueries.update(databaseId, { conflictStrategy });
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Base', 'base'), 'base');
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Kept', 'kept'), 'base');
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Cascade', 'cascade'), 'base');
  await seedEntity(
    databaseId,
    'custom_format',
    withTests(customFormatData('CF Base', 'Rx Base'), 'Keep.Me', 'Remove.Me'),
    'base'
  );
  await seedEntity(databaseId, 'custom_format', withTests(bareFormatData('CF Cancel'), 'Keep.Me', 'Cancel.Me'), 'base');
  await seedEntity(databaseId, 'quality_profile', qualityProfileData('QP Base', ['CF Base']), 'base');

  await Deno.mkdir(`${pathOf(databaseId)}/tweaks`, { recursive: true });
  await Deno.writeTextFile(
    `${pathOf(databaseId)}/tweaks/1.describe.sql`,
    `UPDATE regular_expressions SET description = 'tweaked ' || pattern WHERE name <> 'Rx Base';`
  );
  await compile(pathOf(databaseId), databaseId);

  await userSql(
    databaseId,
    `UPDATE regular_expressions SET pattern = 'user' WHERE name = 'Rx Kept' AND pattern = 'kept';`,
    'Rx Kept',
    { pattern: { from: 'kept', to: 'user' } }
  );
  // The import sets the regex101 id this op guards on, so afterwards only its later statements
  // apply: a partial conflict, which `align` has to undo. The last one then also blocks the next op,
  // so an `align` compile drops both.
  await userSql(
    databaseId,
    `UPDATE regular_expressions SET pattern = 'mine' WHERE name = 'Rx Base' AND pattern = 'base' AND regex101_id IS NULL;
UPDATE regular_expressions SET description = 'partial' WHERE name = 'Rx Kept';
UPDATE regular_expressions SET regex101_id = 'partial' WHERE name = 'Rx Cascade'
  AND EXISTS (SELECT 1 FROM regular_expressions WHERE name = 'Rx Base' AND regex101_id IS NOT NULL);`,
    'Rx Base',
    { pattern: { from: 'base', to: 'mine' } }
  );
  await userSql(
    databaseId,
    `UPDATE regular_expressions SET regex101_id = 'next' WHERE name = 'Rx Cascade' AND regex101_id IS NULL;`,
    'Rx Cascade',
    { regex101_id: { from: null, to: 'next' } }
  );
  await seedEntity(databaseId, 'custom_format', customFormatData('CF User', 'Rx Kept'));
  return databaseId;
}

function layeredBundle(): PcdBundle {
  return bundleOf(
    ['regular_expression', { ...regexData('Rx Base', 'mine'), regex101Id: 'imported/1' } as PortableEntityData],
    ['regular_expression', { ...regexData('Rx Cascade', 'cascade'), regex101Id: 'imported/2' } as PortableEntityData],
    ['regular_expression', regexData('Rx Kept', 'kept-imported')],
    ['regular_expression', regexData('Rx New', 'new')],
    ['custom_format', withTests(customFormatData('CF Base', 'Rx New'), 'Keep.Me', 'Added')],
    // Only a test is removed, so its delete cancels out the local draft that created it.
    ['custom_format', withTests(bareFormatData('CF Cancel'), 'Keep.Me')],
    ['custom_format', withTests(customFormatData('CF New', 'Rx New'), 'New.One')],
    ['quality_profile', qualityProfileData('QP Base', ['CF New', 'CF Base'])],
    ['quality_profile', qualityProfileData('QP New', ['CF Base', 'CF New'])]
  );
}

/** Every table's rows in rowid order, without wall-clock columns. */
function dumpCache(cache: PCDCache): Record<string, unknown[]> {
  const tables = cache.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
  );
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      cache
        .query<Record<string, unknown>>(`SELECT * FROM "${name}"`)
        .map(({ created_at: _created, updated_at: _updated, ...row }) => row),
    ])
  );
}

/** Persisted ops without ids, timestamps or the random undo action id. */
function dumpOps(databaseId: number) {
  return pcdOpsQueries.listByDatabase(databaseId).map((op) => {
    const { action_id: _actionId, ...metadata } = JSON.parse(op.metadata ?? '{}');
    return { origin: op.origin, state: op.state, sql: op.sql, desired: op.desired_state, metadata };
  });
}

function latestConflicts(databaseId: number) {
  return pcdOpHistoryQueries
    .listLatestConflictsByDatabase(databaseId)
    .map(({ history, op }) => [op.sql, history.status, history.conflict_reason]);
}

/**
 * Write one entity from a freshly built base replay (so overwrites read the base state, YAN-3548),
 * then run a full compile.
 */
async function executeEntityAndCompile(databaseId: number, planned: PlannedEntity): Promise<void> {
  const replay = new BaseReplayCache(pathOf(databaseId), databaseId);
  await withDeferredBaseCompile(databaseId, replay, () => executeEntity(databaseId, 'base', planned));
  await compile(pathOf(databaseId), databaseId);
}

/** The reference apply: a full compile after every entity, then one unsuppressed compile. */
async function applyCompilingPerWrite(databaseId: number, bundle: PcdBundle): Promise<void> {
  const plan = planBundle(liveCache(databaseId), bundle, OVERWRITE);
  await withAutoOverrideSuppressed(databaseId, async () => {
    for (const planned of plan.entities) await executeEntityAndCompile(databaseId, planned);
  });
  await compile(pathOf(databaseId), databaseId);
}

for (const strategy of ['ask', 'override', 'align'] as const) {
  bundleTest(`base bundle import: ops and cache equal a compile-per-write apply (${strategy})`, async () => {
    const baselineId = await createLayeredPcd(strategy);
    const deferredId = await createLayeredPcd(strategy);
    assertEquals(dumpCache(liveCache(deferredId)), dumpCache(liveCache(baselineId)));

    await applyCompilingPerWrite(baselineId, layeredBundle());
    const report = await importBundle({
      databaseId: deferredId,
      layer: 'base',
      bundle: layeredBundle(),
      dryRun: false,
      collisions: OVERWRITE,
    });

    assertEquals(report.errors, []);
    assertEquals(report.applied, true);
    // The cancel-out path ran.
    assert(dumpOps(deferredId).some((op) => op.origin === 'base' && op.state === 'dropped'));
    assertEquals(dumpOps(deferredId), dumpOps(baselineId));
    assertEquals(dumpCache(liveCache(deferredId)), dumpCache(liveCache(baselineId)));
    assertEquals(latestConflicts(deferredId), latestConflicts(baselineId));
  });

  bundleTest(`base bundle import: every intermediate cache equals a full compile (${strategy})`, async () => {
    const databaseId = await createLayeredPcd(strategy);
    const registered = getRegisteredCache(databaseId);
    const intermediate: Record<string, unknown[]>[] = [];
    const opCounts: number[] = [];
    _bundleImportDependencies.afterLiveEntity = () => {
      // Other readers keep the pre-import cache until the final compile swaps it.
      assert(getRegisteredCache(databaseId) === registered);
      intermediate.push(dumpCache(getCache(databaseId)!));
      opCounts.push(pcdOpsQueries.listByDatabase(databaseId).length);
    };
    try {
      const bundle = layeredBundle();
      await importBundle({ databaseId, layer: 'base', bundle, dryRun: false, collisions: OVERWRITE });
    } finally {
      delete _bundleImportDependencies.afterLiveEntity;
    }

    const replayId = await createLayeredPcd(strategy);
    const plan = planBundle(liveCache(replayId), layeredBundle(), OVERWRITE);
    await withAutoOverrideSuppressed(replayId, async () => {
      for (const [index, planned] of plan.entities.entries()) {
        await executeEntityAndCompile(replayId, planned);
        assertEquals(pcdOpsQueries.listByDatabase(replayId).length, opCounts[index]);
        assertEquals(intermediate[index], dumpCache(liveCache(replayId)), `after ${planned.finalName}`);
      }
    });
  });
}

bundleTest('base bundle import: a draft sequenced past the new ops keeps its replay position', async () => {
  const databaseId = await createPcd({ withToken: true });
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Late', 'late'), 'base');
  const [late] = pcdOpsQueries.listByDatabase(databaseId);
  pcdOpsQueries.update(late.id, { sequence: 1_000_000 });
  await compile(pathOf(databaseId), databaseId);

  const seen: Record<string, unknown[]>[] = [];
  _bundleImportDependencies.afterLiveEntity = () => void seen.push(dumpCache(getCache(databaseId)!));
  try {
    const bundle = bundleOf(['regular_expression', regexData('Rx Early', 'early')]);
    const report = await importBundle({ databaseId, layer: 'base', bundle, dryRun: false, collisions: SKIP });
    assertEquals(report.applied, true);
  } finally {
    delete _bundleImportDependencies.afterLiveEntity;
  }
  assertEquals(seen, [dumpCache(liveCache(databaseId))]);
});

bundleTest('base bundle import: 400 entities over a user layer apply well under 60s', async () => {
  const databaseId = await createPcd({ withToken: true });
  const userEntries = Array.from(
    { length: 200 },
    (_, i) => ['regular_expression', regexData(`Rx User ${i}`)] as [EntityType, PortableEntityData]
  );
  await importBundle({ databaseId, layer: 'user', bundle: bundleOf(...userEntries), dryRun: false, collisions: SKIP });

  const cfNames = Array.from({ length: 398 }, (_, i) => `CF ${String(i).padStart(3, '0')}`);
  const start = performance.now();
  const report = await importBundle({
    databaseId,
    layer: 'base',
    bundle: bundleOf(
      ['regular_expression', regexData('Rx Big')],
      ...cfNames.map((name) => ['custom_format', customFormatData(name, 'Rx Big')] as [EntityType, PortableEntityData]),
      ['quality_profile', qualityProfileData('QP Big', cfNames)]
    ),
    dryRun: false,
    collisions: SKIP,
  });
  const elapsed = performance.now() - start;

  assertEquals(report.applied, true);
  assertEquals(namesIn(liveCache(databaseId), 'custom_formats').length, 398);
  assertEquals(scoredFormatNames(liveCache(databaseId), 'QP Big').length, 398);
  console.log(`400-entity base-layer apply: ${elapsed.toFixed(0)} ms`);
  assert(elapsed < 30_000, `expected well under 60s, took ${elapsed.toFixed(0)} ms`);
});
