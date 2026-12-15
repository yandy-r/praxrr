/**
 * YAN-3433: one `[arrType]/[name]` edit page per media-management section serves every Arr and config.
 * Client-side navigation between two of those URLs reuses the page, and the forms only read
 * `initialData` on mount, so each page must remount its form when the Arr or config changes.
 */
import { assertMatch } from '@std/assert';

const SRC = new URL('../../', import.meta.url);

const PAGES: Array<[string, RegExp]> = [
  [
    'routes/media-management/[databaseId]/naming/[arrType]/[name]/+page.svelte',
    /\{#key `\$\{naming\.arrType\}:\$\{naming\.config\.name\}`\}[\s\S]*<RadarrNamingForm[\s\S]*<SonarrNamingForm[\s\S]*<LidarrNamingForm[\s\S]*\{\/key\}/,
  ],
  [
    'routes/media-management/[databaseId]/media-settings/[arrType]/[name]/+page.svelte',
    /\{#key `\$\{data\.arrType\}:\$\{data\.mediaSettingsConfig\.name\}`\}\s*<MediaSettingsForm[\s\S]*\{\/key\}/,
  ],
  [
    'routes/media-management/[databaseId]/quality-definitions/[arrType]/[name]/+page.svelte',
    /\{#key `\$\{data\.arrType\}:\$\{data\.qualityDefinitionsConfig\.name\}`\}\s*<QualityDefinitionsForm[\s\S]*\{\/key\}/,
  ],
];

for (const [path, keyedForm] of PAGES) {
  Deno.test(`edit page remounts its form per Arr and config: ${path}`, async () => {
    const source = await Deno.readTextFile(new URL(path, SRC));
    assertMatch(source, keyedForm);
  });
}
