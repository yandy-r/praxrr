/**
 * YAN-502: the changes page's stale-preview guard compares `selectionKey` with the key captured at
 * preview time. Both the key and `selectedOpCount` must be derived reactively from `selectedChanges`.
 */
import { assert, assertEquals, assertMatch, assertNotEquals } from '@std/assert';
import {
  buildChangeSelectionKey,
  collectFilePaths,
  collectOpIds,
} from '../../routes/databases/[id]/changes/components/changesHelpers.ts';
import type { DraftEntityChange } from '../../routes/databases/[id]/changes/components/types.ts';

const PAGE_PATH = '../../routes/databases/[id]/changes/+page.svelte';

function change(key: string, entity: string, name: string, opIds: number[]): DraftEntityChange {
  return { key, entity, name, ops: opIds.map((id) => ({ id })) } as unknown as DraftEntityChange;
}

const profile = change('qp:1', 'quality_profile', 'Synthetic Profile', [3, 1]);
const format = change('cf:1', 'custom_format', 'Synthetic Format', [2]);
const file = change('file:1', 'file', 'tweaks/synthetic.sql', []);

function keyFor(changes: DraftEntityChange[]): string {
  return buildChangeSelectionKey(collectOpIds(changes), collectFilePaths(changes));
}

Deno.test('buildChangeSelectionKey is order-independent', () => {
  assertEquals(keyFor([profile, format, file]), keyFor([file, format, profile]));
  assertEquals(keyFor([profile, format, file]), '1,2,3|tweaks/synthetic.sql');
});

Deno.test('buildChangeSelectionKey changes when the selection changes', () => {
  const previewKey = keyFor([profile]);
  assertNotEquals(keyFor([profile, format]), previewKey);
  assertNotEquals(keyFor([profile, file]), previewKey);
  assertNotEquals(keyFor([]), previewKey);
});

Deno.test('buildChangeSelectionKey does not mutate its inputs', () => {
  const paths = ['b.sql', 'a.sql'];
  buildChangeSelectionKey([2, 1], paths);
  assertEquals(paths, ['b.sql', 'a.sql']);
});

Deno.test('changes page derives selection key and op count from selectedChanges', async () => {
  const source = (await Deno.readTextFile(new URL(PAGE_PATH, import.meta.url))).replace(/\s+/g, ' ');

  // Svelte only tracks variables referenced directly in a `$:` statement; reading `selectedChanges`
  // inside a function call hides the dependency and freezes the key at its initial value.
  assertMatch(source, /\$: selectedOpIds = collectSelectedOpIds\(selectedChanges\);/);
  assertMatch(source, /\$: selectedFilePaths = collectSelectedFilePaths\(selectedChanges\);/);
  assertMatch(source, /\$: selectionKey = buildChangeSelectionKey\(selectedOpIds, selectedFilePaths\);/);
  assertMatch(source, /\$: selectedOpCount = selectedOpIds\.length;/);
  assert(!/\$: [^;]*collectOpIds\(\)/.test(source), 'no reactive statement may call collectOpIds()');
  assert(!/\$: [^;]*collectFilePaths\(\)/.test(source), 'no reactive statement may call collectFilePaths()');
});
