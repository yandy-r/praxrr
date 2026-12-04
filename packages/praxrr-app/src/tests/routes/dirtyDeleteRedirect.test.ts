/**
 * YAN-496: a successful delete redirects to the list page. If the form still has unsaved edits, the
 * dirty-navigation guard used to cancel that redirect and show "Unsaved Changes" for a deleted entity.
 * Delete handlers must mark the form clean before following the redirect.
 */
import { assert, assertEquals } from '@std/assert';
import { get } from 'svelte/store';
import { clear, current, initCreate, initEdit, isDirty, markClean, update } from '$lib/client/stores/dirty.ts';

const ROUTES = new URL('../../routes/', import.meta.url);

const DELETE_FORMS: Array<[string, string]> = [
  ['quality-profiles/[databaseId]/components/GeneralForm.svelte', 'Quality profile deleted'],
  ['metadata-profiles/[databaseId]/components/MetadataProfileForm.svelte', 'Metadata profile deleted'],
  ['regular-expressions/[databaseId]/components/RegularExpressionForm.svelte', 'Regular expression deleted'],
  ['delay-profiles/[databaseId]/components/DelayProfileForm.svelte', 'Delay profile deleted'],
  ['media-management/[databaseId]/media-settings/components/MediaSettingsForm.svelte', 'Media settings deleted'],
  [
    'media-management/[databaseId]/quality-definitions/components/QualityDefinitionsForm.svelte',
    'Quality definitions deleted',
  ],
  ['media-management/[databaseId]/naming/components/LidarrNamingForm.svelte', 'Naming config deleted'],
  ['media-management/[databaseId]/naming/components/RadarrNamingForm.svelte', 'Naming config deleted'],
  ['media-management/[databaseId]/naming/components/SonarrNamingForm.svelte', 'Naming config deleted'],
  ['databases/components/InstanceForm.svelte', 'Database unlinked successfully'],
  ['databases/components/TrashGuideForm.svelte', 'TRaSH source unlinked'],
  ['arr/components/InstanceForm.svelte', 'Instance deleted successfully'],
  ['custom-formats/[databaseId]/components/GeneralForm.svelte', 'Custom format deleted'],
  ['custom-formats/[databaseId]/[id]/testing/components/TestForm.svelte', 'Test case deleted'],
];

Deno.test('markClean clears dirty state from an edited form without blanking its data', () => {
  initEdit({ name: 'Synthetic', score: 1 });
  update('name', 'Edited');
  assert(get(isDirty));

  markClean();

  assertEquals(get(isDirty), false);
  assertEquals(get(current), { name: 'Edited', score: 1 });
  clear();
});

Deno.test('markClean leaves create mode', () => {
  initCreate({ name: '' });
  assert(get(isDirty));
  markClean();
  assertEquals(get(isDirty), false);
  clear();
});

for (const [path, successMessage] of DELETE_FORMS) {
  Deno.test(`delete redirect marks the form clean before navigating: ${path}`, async () => {
    const source = await Deno.readTextFile(new URL(path, ROUTES));
    const anchor = `alertStore.add('success', '${successMessage}');`;
    const index = source.indexOf(anchor);
    assert(index >= 0, `delete success toast not found in ${path}`);

    const tail = source.slice(index + anchor.length);
    const markCleanAt = tail.indexOf('markClean();');
    const updateAt = tail.search(/await (form)?[uU]pdate\(\);/);
    assert(markCleanAt >= 0 && updateAt >= 0, `markClean() or update() missing after delete toast in ${path}`);
    assert(markCleanAt < updateAt, `markClean() must run before update() follows the redirect in ${path}`);
  });
}
