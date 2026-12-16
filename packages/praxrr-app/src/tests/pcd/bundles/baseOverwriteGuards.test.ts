/**
 * YAN-3548: a base-layer overwrite replays below tweaks and user ops, so its value guards must come
 * from the base state at its replay position, not from the merged cache.
 */
import { assert, assertEquals, assertRejects } from '@std/assert';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { importBundle } from '#pcd/bundles/index.ts';
import { compile } from '#pcd/database/compiler.ts';
import { writeOperationsFromSql } from '#pcd/ops/writer.ts';
import type { PortableEntityData } from '#shared/pcd/portable.ts';
import { bundleOf, bundleTest, createPcd, liveCache, regexData, seedEntity } from './bundleTestHelpers.ts';

const OVERWRITE = { default: 'overwrite', perEntity: {} } as const;

function pathOf(databaseId: number): string {
  return databaseInstancesQueries.getById(databaseId)!.local_path;
}

function withRegex101(name: string, pattern: string, regex101Id: string): PortableEntityData {
  return { ...regexData(name, pattern), regex101Id } as PortableEntityData;
}

function regexRow(databaseId: number, name: string) {
  return liveCache(databaseId).queryOne<{ pattern: string; description: string | null; regex101_id: string | null }>(
    'SELECT pattern, description, regex101_id FROM regular_expressions WHERE name = ?',
    name
  );
}

async function overridePattern(databaseId: number, name: string, from: string, to: string): Promise<void> {
  const result = await writeOperationsFromSql({
    databaseId,
    layer: 'user',
    description: 'user override',
    operations: [
      {
        sql: `UPDATE regular_expressions SET pattern = '${to}' WHERE name = '${name}' AND pattern = '${from}';`,
        metadata: {
          operation: 'update',
          entity: 'regular_expression',
          name,
          stableKey: { key: 'regular_expression_name', value: name },
          changedFields: ['pattern'],
          summary: 'override',
          title: 'override',
        },
        desiredState: { pattern: { from, to } },
      },
    ],
  });
  assert(result.success, result.error);
}

/** `Rx Tweaked` gets a tweak description, `Rx User` a user-op pattern; both start as base drafts. */
async function createLayeredPcd(): Promise<number> {
  const databaseId = await createPcd({ withToken: true });
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Tweaked', 'tweak-base'), 'base');
  await seedEntity(databaseId, 'regular_expression', regexData('Rx User', 'user-base'), 'base');
  await Deno.mkdir(`${pathOf(databaseId)}/tweaks`, { recursive: true });
  await Deno.writeTextFile(
    `${pathOf(databaseId)}/tweaks/1.describe.sql`,
    `UPDATE regular_expressions SET description = 'tweaked base' WHERE name = 'Rx Tweaked';`
  );
  await compile(pathOf(databaseId), databaseId);
  await overridePattern(databaseId, 'Rx User', 'user-base', 'mine');

  assertEquals(regexRow(databaseId, 'Rx Tweaked')?.description, 'tweaked base');
  assertEquals(regexRow(databaseId, 'Rx User')?.pattern, 'mine');
  return databaseId;
}

bundleTest('base bundle overwrite lands on a field a tweak changed and on one a user op changed', async () => {
  const databaseId = await createLayeredPcd();
  const report = await importBundle({
    databaseId,
    layer: 'base',
    bundle: bundleOf(
      ['regular_expression', withRegex101('Rx Tweaked', 'tweak-base', 'imported/tweaked')],
      ['regular_expression', withRegex101('Rx User', 'user-base', 'imported/user')]
    ),
    dryRun: false,
    collisions: OVERWRITE,
  });
  assertEquals(report.errors, []);
  assertEquals(report.applied, true);

  // The base drafts guard on the base values, not on the tweak or user-op values above them.
  const drafts = pcdOpsQueries
    .listByDatabase(databaseId)
    .filter((op) => op.origin === 'base' && /^update\b/i.test(op.sql.trim()));
  assertEquals(drafts.length, 2);
  for (const draft of drafts) {
    assert(!draft.sql.includes('tweaked base'), draft.sql);
    assert(!draft.sql.includes("'mine'"), draft.sql);
  }

  // Each new id lands, and the tweak and the user op still apply on top of it.
  assertEquals(regexRow(databaseId, 'Rx Tweaked'), {
    pattern: 'tweak-base',
    description: 'tweaked base',
    regex101_id: 'imported/tweaked',
  });
  assertEquals(regexRow(databaseId, 'Rx User'), { pattern: 'mine', description: null, regex101_id: 'imported/user' });

  // A fresh compile from the persisted ops agrees.
  await compile(pathOf(databaseId), databaseId);
  assertEquals(regexRow(databaseId, 'Rx Tweaked')?.regex101_id, 'imported/tweaked');
  assertEquals(regexRow(databaseId, 'Rx User')?.regex101_id, 'imported/user');
});

bundleTest('base bundle overwrite of an entity only a user op created fails instead of applying nothing', async () => {
  const databaseId = await createPcd({ withToken: true });
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Base', 'base'), 'base');
  await seedEntity(databaseId, 'regular_expression', regexData('Rx Local', 'local'));
  const opsBefore = pcdOpsQueries.listByDatabase(databaseId).length;

  await assertRejects(
    () =>
      importBundle({
        databaseId,
        layer: 'base',
        bundle: bundleOf(['regular_expression', withRegex101('Rx Local', 'local', 'imported/local')]),
        dryRun: false,
        collisions: OVERWRITE,
      }),
    Error,
    'not in the base layer'
  );
  assertEquals(pcdOpsQueries.listByDatabase(databaseId).length, opsBefore);
  assertEquals(regexRow(databaseId, 'Rx Local')?.regex101_id, null);
});
