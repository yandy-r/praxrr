import { assert, assertEquals } from '@std/assert';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { nextExportOpNumber } from '#pcd/ops/exporter.ts';
import {
  isRepoOpNumberSequence,
  replayOrderForSequence,
  YAML_SEQUENCE_BASE,
  YAML_SEQUENCE_STRIDE,
} from '#pcd/ops/sequenceBands.ts';
import { createTestDatabase, migratedTest } from '../pcd/snapshots/rollbackTestHelpers.ts';

function seedBaseOp(databaseId: number, name: string, sequence: number, state: 'published' | 'draft' = 'published') {
  return pcdOpsQueries.create({
    databaseId,
    origin: 'base',
    state,
    source: 'repo',
    filename: `${name}.sql`,
    sequence,
    sql: `SELECT '${name}'`,
    metadata: null,
  });
}

migratedTest('app DB reads YAML-band pcd_ops.sequence at full width', () => {
  const databaseId = createTestDatabase();
  const entitySequence = YAML_SEQUENCE_BASE + 3 * YAML_SEQUENCE_STRIDE + 2;
  const entityId = seedBaseOp(databaseId, 'entity', entitySequence);
  const exportedId = seedBaseOp(databaseId, 'exported', 7);

  const entity = pcdOpsQueries.getById(entityId);
  assertEquals(entity?.sequence, entitySequence, 'no 32-bit wraparound');
  assertEquals(typeof entity?.sequence, 'number');

  // Stored values are full width, but replay keeps the entity band ahead of exported ops.
  const exported = pcdOpsQueries.getById(exportedId);
  assert(replayOrderForSequence(entity!.sequence!) < replayOrderForSequence(exported!.sequence!));
});

migratedTest('nextExportOpNumber ignores YAML entity and draft sequences', () => {
  const databaseId = createTestDatabase();
  seedBaseOp(databaseId, 'legacy', 12);
  seedBaseOp(databaseId, 'entity-a', YAML_SEQUENCE_BASE);
  seedBaseOp(databaseId, 'entity-b', YAML_SEQUENCE_BASE + 40 * YAML_SEQUENCE_STRIDE);
  seedBaseOp(databaseId, 'draft', 99, 'draft');

  assertEquals(nextExportOpNumber(databaseId, 5), 13, 'one past the highest published repo op number');
  assertEquals(nextExportOpNumber(databaseId, 20), 21, 'committed op files win when higher');
});

Deno.test('isRepoOpNumberSequence splits repo op numbers from the YAML entity band', () => {
  assert(isRepoOpNumberSequence(1));
  assert(isRepoOpNumberSequence(YAML_SEQUENCE_BASE - 1));
  assert(!isRepoOpNumberSequence(YAML_SEQUENCE_BASE));
});

Deno.test(
  'replayOrderForSequence keeps YAML entity ops before repo op numbers, in band order, without wrapping',
  () => {
    const firstEntity = replayOrderForSequence(YAML_SEQUENCE_BASE);
    const nextOp = replayOrderForSequence(YAML_SEQUENCE_BASE + 1);
    // 40k entities: the old 32-bit wraparound turned positive past ~29.5k and collided with op numbers.
    const farEntity = replayOrderForSequence(YAML_SEQUENCE_BASE + 40_000 * YAML_SEQUENCE_STRIDE);

    assert(firstEntity < nextOp && nextOp < farEntity, 'band order is preserved');
    assert(farEntity < 0, 'the whole band replays before repo op number 1');
    assertEquals(replayOrderForSequence(1), 1);
    assertEquals(replayOrderForSequence(YAML_SEQUENCE_BASE - 1), YAML_SEQUENCE_BASE - 1);
  }
);

Deno.test('replayOrderForSequence unwraps legacy 32-bit YAML sequences into the same band order', () => {
  const dependency = YAML_SEQUENCE_BASE + 1 * YAML_SEQUENCE_STRIDE;
  const dependent = YAML_SEQUENCE_BASE + 2 * YAML_SEQUENCE_STRIDE;
  // An import rollback before full-width reads stored the dependency's wrapped value.
  const wrappedDependency = dependency - 2 ** 32;

  assertEquals(replayOrderForSequence(wrappedDependency), replayOrderForSequence(dependency));
  assert(replayOrderForSequence(wrappedDependency) < replayOrderForSequence(dependent));
});
