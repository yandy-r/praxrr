/**
 * YAN-1728: every PCD entity edit page offers Download bundle and Copy to database…, reusing the same
 * `downloadBundle` helper and `CopyToDatabaseModal` that the list-row actions use (YAN-568, PR #398).
 */
import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { ENTITY_TYPES, type EntityType } from '#shared/pcd/portable.ts';

const SRC = new URL('../../', import.meta.url);
const COMPONENT = 'lib/client/ui/bundles/EntityBundleActions.svelte';

/** [edit page, entity type, the `entityType` prop that page must pass, when it is not a literal]. */
const EDIT_PAGES: Array<[string, EntityType, string?]> = [
  ['routes/custom-formats/[databaseId]/[id]/+layout.svelte', 'custom_format'],
  ['routes/quality-profiles/[databaseId]/[id]/+layout.svelte', 'quality_profile'],
  ['routes/regular-expressions/[databaseId]/[id]/+page.svelte', 'regular_expression'],
  ['routes/delay-profiles/[databaseId]/[name]/+page.svelte', 'delay_profile'],
  ['routes/metadata-profiles/[databaseId]/[name]/+page.svelte', 'lidarr_metadata_profile'],
  // One `[arrType]` edit page per media-management section serves every Arr app.
  ...(['radarr', 'sonarr', 'lidarr'] as const).flatMap((arr): Array<[string, EntityType, string]> => [
    [
      'routes/media-management/[databaseId]/naming/[arrType]/[name]/+page.svelte',
      `${arr}_naming`,
      '`${naming.arrType}_naming`',
    ],
    [
      'routes/media-management/[databaseId]/media-settings/[arrType]/[name]/+page.svelte',
      `${arr}_media_settings`,
      '`${data.arrType}_media_settings`',
    ],
    [
      'routes/media-management/[databaseId]/quality-definitions/[arrType]/[name]/+page.svelte',
      `${arr}_quality_definitions`,
      '`${data.arrType}_quality_definitions`',
    ],
  ]),
];

function read(path: string): Promise<string> {
  return Deno.readTextFile(new URL(path, SRC));
}

Deno.test('EntityBundleActions reuses the list-row bundle wiring', async () => {
  const source = await read(COMPONENT);
  assertStringIncludes(source, "import { downloadBundle } from '#lib/client/bundles/api.ts';");
  assertStringIncludes(source, "import CopyToDatabaseModal from './CopyToDatabaseModal.svelte';");
  assertStringIncludes(source, 'downloadBundle(databaseId, entityType, name)');
  assertStringIncludes(
    source,
    '<CopyToDatabaseModal bind:open={copyModalOpen} {databaseId} {entityType} sourceName={name} />'
  );
  assertStringIncludes(source, 'text="Download bundle"');
  assertStringIncludes(source, 'text="Copy to database…"');
});

Deno.test('EntityBundleActions is disabled while the edit form has unsaved changes', async () => {
  // A successful copy calls invalidateAll(), which would reload the editor and drop unsaved edits.
  const source = await read(COMPONENT);
  assertStringIncludes(source, "import { isDirty } from '#lib/client/stores/dirty.ts';");
  assertStringIncludes(source, 'disabled={downloading || !name || $isDirty}');
  assertStringIncludes(source, 'disabled={!name || $isDirty}');
  assertStringIncludes(source, 'if (!$isDirty) copyModalOpen = true;');
});

for (const [path, entityType, templatedProp] of EDIT_PAGES) {
  Deno.test(`edit page offers bundle actions for ${entityType}: ${path}`, async () => {
    const source = await read(path);
    assertStringIncludes(source, "import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';");
    const usages = source.match(/<EntityBundleActions\b[^>]*\/>/g) ?? [];
    assertEquals(usages.length, 1, `expected one EntityBundleActions usage in ${path}`);
    const usage = usages[0] ?? '';
    assert(
      templatedProp
        ? usage.includes(`entityType={${templatedProp}}`)
        : usage.includes(`entityType="${entityType}"`) || usage.includes(`entityType={'${entityType}'}`),
      `expected entityType ${entityType} in ${path}: ${usage}`
    );
    assertStringIncludes(usage, 'databaseId=');
    assertStringIncludes(usage, 'name=');
  });
}

Deno.test('every portable entity type has an edit page with bundle actions', () => {
  const covered = new Set(EDIT_PAGES.map(([, entityType]) => entityType));
  const missing = ENTITY_TYPES.filter((entityType) => !covered.has(entityType));
  assertEquals(missing, []);
});
