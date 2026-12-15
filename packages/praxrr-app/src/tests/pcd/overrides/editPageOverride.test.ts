/**
 * YAN-1634: the summary an edit page uses to offer "Revert to upstream" and to know where the
 * entity lives once it is reverted.
 */
import { assertEquals, assertExists } from '@std/assert';
import { getEditPageOverride, revertEntityOverrides } from '#pcd/overrides/index.ts';
import * as customFormats from '#pcd/entities/customFormats/index.ts';
import * as regularExpressions from '#pcd/entities/regularExpressions/index.ts';
import { BASE_REGEX_NAME, BASE_REGEX_PATTERN, overridesTest, type PcdFixture } from './overridesTestHelpers.ts';

async function findRegex(fixture: PcdFixture, name: string) {
  return (await regularExpressions.list(fixture.cache())).find((row) => row.name === name);
}

async function updateBaseRegex(fixture: PcdFixture, changes: { name?: string; pattern?: string }): Promise<void> {
  const current = await findRegex(fixture, BASE_REGEX_NAME);
  assertExists(current);
  await fixture.writeUserEdit((cache, databaseId) =>
    regularExpressions.update({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: {
        name: changes.name ?? current.name,
        pattern: changes.pattern ?? current.pattern,
        tags: [],
        description: current.description,
        regex101Id: current.regex101_id,
      },
    })
  );
}

function regexOverride(fixture: PcdFixture, name: string) {
  return getEditPageOverride(fixture.databaseId, 'regularExpression', undefined, name);
}

overridesTest('edit page override: null without user ops, set after an edit, null again after revert', async (f) => {
  assertEquals(regexOverride(f, BASE_REGEX_NAME), null);
  const before = await findRegex(f, BASE_REGEX_NAME);
  assertExists(before);

  await updateBaseRegex(f, { pattern: 'edited' });
  assertEquals(regexOverride(f, BASE_REGEX_NAME), {
    entityType: 'regularExpression',
    arrType: null,
    name: BASE_REGEX_NAME,
    kind: 'modified',
    upstreamName: BASE_REGEX_NAME,
  });

  await revertEntityOverrides({ databaseId: f.databaseId, entityType: 'regularExpression', name: BASE_REGEX_NAME });
  assertEquals(regexOverride(f, BASE_REGEX_NAME), null);
  // Id-addressed edit pages reload the same URL, so the id must still resolve to the base state.
  const after = await findRegex(f, BASE_REGEX_NAME);
  assertEquals([after?.id, after?.pattern], [before.id, BASE_REGEX_PATTERN]);
});

overridesTest('edit page override: a local rename reports the upstream name to return to', async (f) => {
  const before = await findRegex(f, BASE_REGEX_NAME);
  await updateBaseRegex(f, { name: 'Renamed / Regex' });
  assertEquals(regexOverride(f, BASE_REGEX_NAME), null);
  const override = regexOverride(f, 'Renamed / Regex');
  assertEquals([override?.kind, override?.upstreamName], ['modified', BASE_REGEX_NAME]);

  await revertEntityOverrides({ databaseId: f.databaseId, entityType: 'regularExpression', name: 'Renamed / Regex' });
  assertEquals((await findRegex(f, BASE_REGEX_NAME))?.id, before?.id);
});

overridesTest('edit page override: a locally created entity has no upstream name', async (f) => {
  await f.writeUserEdit((cache, databaseId) =>
    customFormats.create({
      databaseId,
      cache,
      layer: 'user',
      input: { name: 'Local CF', description: '', includeInRename: false, tags: [] },
    })
  );
  const override = getEditPageOverride(f.databaseId, 'customFormat', undefined, 'Local CF');
  assertEquals([override?.kind, override?.upstreamName], ['created', null]);
});

overridesTest('edit page override: deleted and recreated under one name does not promise the same page', async (f) => {
  const current = await findRegex(f, BASE_REGEX_NAME);
  assertExists(current);
  await f.writeUserEdit((cache, databaseId) =>
    regularExpressions.remove({ databaseId, cache, layer: 'user', current })
  );
  await f.writeUserEdit((cache, databaseId) =>
    regularExpressions.create({
      databaseId,
      cache,
      layer: 'user',
      input: { name: BASE_REGEX_NAME, pattern: 'replacement', tags: [], description: null, regex101Id: null },
    })
  );
  const override = regexOverride(f, BASE_REGEX_NAME);
  assertEquals([override?.kind, override?.upstreamName], ['modified', null]);
});

overridesTest('edit page override: per-Arr entities never match a sibling Arr', async (f) => {
  f.insertUserOp({ metadata: { operation: 'update', entity: 'radarr_naming', name: 'Shared' } });
  const lookup = (arrType: 'radarr' | 'sonarr' | 'lidarr') =>
    getEditPageOverride(f.databaseId, 'naming', arrType, 'Shared')?.arrType ?? null;
  assertEquals([lookup('radarr'), lookup('sonarr'), lookup('lidarr')], ['radarr', null, null]);
});
