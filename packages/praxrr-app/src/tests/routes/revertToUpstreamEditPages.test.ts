/**
 * YAN-1634, YAN-3554: every in-scope edit page passes its local override to the entity actions and remounts its
 * form after a revert, because forms only read their data on mount.
 */
import { assertMatch, assertStringIncludes } from '@std/assert';

const ROUTES = new URL('../../routes/', import.meta.url);

/** [route module, entity type, arrType argument, remounted content]. */
const PAGES: Array<[string, string, string, string]> = [
  ['custom-formats/[databaseId]/[id]/+layout', 'customFormat', 'undefined', '<slot'],
  ['quality-profiles/[databaseId]/[id]/+layout', 'qualityProfile', 'undefined', '<slot'],
  ['regular-expressions/[databaseId]/[id]/+page', 'regularExpression', 'undefined', '<RegularExpressionForm'],
  ['delay-profiles/[databaseId]/[name]/+page', 'delayProfile', 'undefined', '<DelayProfileForm'],
  ['media-management/[databaseId]/naming/[arrType]/[name]/+page', 'naming', 'target.arrType', '<LidarrNamingForm'],
  [
    'media-management/[databaseId]/media-settings/[arrType]/[name]/+page',
    'mediaSettings',
    'target.arrType',
    '<MediaSettingsForm',
  ],
  [
    'media-management/[databaseId]/quality-definitions/[arrType]/[name]/+page',
    'qualityDefinitions',
    'target.arrType',
    '<QualityDefinitionsForm',
  ],
  ['metadata-profiles/[databaseId]/[name]/+page', 'lidarrMetadataProfile', "'lidarr'", '<MetadataProfileForm'],
];

for (const [path, entityType, arrType, content] of PAGES) {
  Deno.test(`edit page offers revert to upstream: ${path}`, async () => {
    const server = await Deno.readTextFile(new URL(`${path}.server.ts`, ROUTES));
    assertMatch(server, new RegExp(`getEditPageOverride\\(\\s*[\\w.]+,\\s*'${entityType}',\\s*${arrType},`));

    const page = await Deno.readTextFile(new URL(`${path}.svelte`, ROUTES));
    assertMatch(page, /<EntityBundleActions[^>]*\{localOverride\}\s+on:reverted=\{handleReverted\}\s*\/>/);
    const keyed = page.slice(page.indexOf('{#key revision}'), page.lastIndexOf('{/key}'));
    assertStringIncludes(keyed, content);
  });
}

Deno.test('the revert action is hidden without overrides and blocked while the form is dirty', async () => {
  const source = await Deno.readTextFile(new URL('../lib/client/ui/overrides/RevertToUpstreamAction.svelte', ROUTES));
  assertMatch(source, /\{#if override\}\s*<Button\s+text="Revert to upstream"/);
  assertStringIncludes(source, 'disabled={reverting || $isDirty}');
  assertStringIncludes(source, '<RevertOverridesModal');
});

Deno.test('the revert dialog closes when the page switches to another entity or database', async () => {
  const source = await Deno.readTextFile(new URL('../lib/client/ui/overrides/RevertToUpstreamAction.svelte', ROUTES));
  assertStringIncludes(source, '$: pageKey = override && `${databaseId}|${entityKey(override)}`;');
  assertStringIncludes(source, '$: closeDialog(pageKey);');
  assertStringIncludes(source, 'if (stillHere) await reload(afterRevertHref);');
  assertStringIncludes(source, 'if (outcome.status === 404 && stillHere) await reload(afterRevertHref);');
});
