import { assertEquals, assertNotEquals } from '@std/assert';
import {
  getArrTypeLabel,
  getRowHref,
  getRowKey,
  isEditableRow,
  type ListRow,
  resolveRowSource,
} from '../../routes/media-management/[databaseId]/list/rows.ts';
import {
  MEDIA_SETTINGS_SECTION,
  NAMING_SECTION,
  QUALITY_DEFINITIONS_SECTION,
  resolveRowActionTarget,
} from '../../routes/media-management/[databaseId]/list/sections.ts';
import type { SourceRef } from '#shared/sources/types.ts';

const CURRENT = { id: 1, name: 'Current DB' };
const SOURCES: SourceRef[] = [
  { type: 'pcd', id: 1, name: 'Current DB' },
  { type: 'pcd', id: 2, name: 'Other DB' },
  { type: 'trash', id: 2, name: 'Sonarr (TRaSH)', arrType: 'sonarr' },
];

const unsourced: ListRow = { name: 'default', arr_type: 'radarr' };
const own: ListRow = { ...unsourced, sourceType: 'pcd', sourceDatabaseId: 1, sourceDatabaseName: 'Current DB' };
const other: ListRow = { ...unsourced, sourceType: 'pcd', sourceDatabaseId: 2, sourceDatabaseName: 'Other DB' };
const trash: ListRow = {
  name: 'series',
  arr_type: 'sonarr',
  sourceType: 'trash',
  sourceDatabaseId: 2,
  sourceDatabaseName: 'Sonarr',
  trashId: 'abc',
};

Deno.test('media management lists: only rows owned by the current database are editable', () => {
  assertEquals(isEditableRow(unsourced, 1), true);
  assertEquals(isEditableRow(own, 1), true);
  assertEquals(isEditableRow(other, 1), false);
  assertEquals(isEditableRow(trash, 1), false);
  // A TRaSH source id can equal the current database id.
  assertEquals(isEditableRow(trash, 2), false);
});

Deno.test('media management lists: rows link to the edit page of the database that owns them', () => {
  for (const section of [NAMING_SECTION, MEDIA_SETTINGS_SECTION, QUALITY_DEFINITIONS_SECTION]) {
    assertEquals(getRowHref(section, unsourced, 1), `/media-management/1/${section.slug}/radarr/default`);
    assertEquals(getRowHref(section, other, 1), `/media-management/2/${section.slug}/radarr/default`);
    assertEquals(
      getRowHref(section, { name: '50% / a', arr_type: 'lidarr' }, 1),
      `/media-management/1/${section.slug}/lidarr/50%25%20%2F%20a`
    );
    // No edit route exists for an unknown app or a blank name.
    assertEquals(getRowHref(section, { name: 'x', arr_type: 'readarr' }, 1), `/media-management/1/${section.slug}`);
    assertEquals(getRowHref(section, { name: ' ', arr_type: 'radarr' }, 1), `/media-management/1/${section.slug}`);
  }
});

Deno.test('media management lists: TRaSH rows link to the TRaSH entity page of their section', () => {
  assertEquals(getRowHref(NAMING_SECTION, trash, 1), '/databases/trash/2/naming/abc/');
  assertEquals(getRowHref(QUALITY_DEFINITIONS_SECTION, trash, 1), '/databases/trash/2/quality-sizes/abc/');
  assertEquals(getRowHref(MEDIA_SETTINGS_SECTION, trash, 1), undefined);
  assertEquals(getRowHref(NAMING_SECTION, { ...trash, trashId: undefined }, 1), undefined);
});

Deno.test('media management lists: source resolves by type and id, then falls back to row data', () => {
  assertEquals(resolveRowSource(unsourced, SOURCES, CURRENT), { type: 'pcd', name: 'Current DB', arrType: null });
  assertEquals(resolveRowSource(other, SOURCES, CURRENT), { type: 'pcd', name: 'Other DB', arrType: null });
  assertEquals(resolveRowSource(trash, SOURCES, CURRENT), {
    type: 'trash',
    name: 'Sonarr (TRaSH)',
    arrType: 'sonarr',
  });
  assertEquals(resolveRowSource(trash, [], CURRENT), { type: 'trash', name: 'Sonarr', arrType: null });
  assertEquals(resolveRowSource({ ...other, sourceDatabaseName: undefined }, [], CURRENT).name, 'Source 2');
});

Deno.test('media management lists: same-named configs in two databases get distinct keys', () => {
  assertNotEquals(getRowKey(own), getRowKey(other));
});

Deno.test('media management lists: Arr type labels', () => {
  assertEquals(['radarr', 'sonarr', 'lidarr', 'readarr', ''].map(getArrTypeLabel), [
    'Radarr',
    'Sonarr',
    'Lidarr',
    'Readarr',
    'Unknown',
  ]);
});

Deno.test('media management lists: row actions resolve the entity type for each Arr app', () => {
  const entityTypes = [NAMING_SECTION, MEDIA_SETTINGS_SECTION, QUALITY_DEFINITIONS_SECTION].map((section) =>
    ['radarr', 'sonarr', 'lidarr'].map((arr_type) => {
      const target = resolveRowActionTarget(section, { name: ' default ', arr_type });
      // The name is a lookup key and must not be trimmed.
      return target.ok && target.name === ' default ' ? target.entityType : null;
    })
  );

  assertEquals(entityTypes, [
    ['radarr_naming', 'sonarr_naming', 'lidarr_naming'],
    ['radarr_media_settings', 'sonarr_media_settings', 'lidarr_media_settings'],
    ['radarr_quality_definitions', 'sonarr_quality_definitions', 'lidarr_quality_definitions'],
  ]);
});

Deno.test('media management lists: row actions reject blank names and unknown Arr types', () => {
  assertEquals(resolveRowActionTarget(NAMING_SECTION, { name: ' ', arr_type: 'radarr' }), {
    ok: false,
    error: 'Missing naming config name',
  });
  assertEquals(resolveRowActionTarget(MEDIA_SETTINGS_SECTION, { name: 'x', arr_type: 'readarr' }), {
    ok: false,
    error: 'Unknown media settings type "Readarr"',
  });
});

Deno.test('media management lists: storage keys stay stable so saved preferences survive', () => {
  assertEquals(
    [NAMING_SECTION, MEDIA_SETTINGS_SECTION, QUALITY_DEFINITIONS_SECTION].map((section) => section.storage),
    [
      {
        view: 'namingSettingsView',
        searchPrefix: 'namingConfigsSearch',
        localOnlyPrefix: 'namingLocalOnly',
        sourceFilterPrefix: 'namingSourceFilter',
      },
      {
        view: 'mediaSettingsView',
        searchPrefix: 'mediaSettingsConfigsSearch',
        localOnlyPrefix: 'mediaSettingsLocalOnly',
        sourceFilterPrefix: 'mediaSettingsSourceFilter',
      },
      {
        view: 'qualityDefinitionsView',
        searchPrefix: 'qualityDefinitionsConfigsSearch',
        localOnlyPrefix: 'qualityDefinitionsLocalOnly',
        sourceFilterPrefix: 'qualityDefinitionsSourceFilter',
      },
    ]
  );
});
