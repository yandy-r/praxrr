import { assertEquals } from '@std/assert';
import {
  QUALITY_DEFINITIONS_SECTION,
  resolveRowActionTarget,
} from '../../routes/media-management/[databaseId]/list/sections.ts';

Deno.test('quality-definitions validation: missing name returns deterministic error', () => {
  assertEquals(resolveRowActionTarget(QUALITY_DEFINITIONS_SECTION, { name: '   ', arr_type: 'lidarr' }), {
    ok: false,
    error: 'Missing quality definitions config name',
  });
});

Deno.test('quality-definitions validation: unknown arr type returns deterministic error', () => {
  assertEquals(resolveRowActionTarget(QUALITY_DEFINITIONS_SECTION, { name: 'Config A', arr_type: 'customarr' }), {
    ok: false,
    error: 'Unknown quality definitions type "Customarr"',
  });
});

Deno.test('quality-definitions validation: lidarr arr type resolves expected entity type', () => {
  assertEquals(QUALITY_DEFINITIONS_SECTION.entityTypes.lidarr, 'lidarr_quality_definitions');
});

Deno.test('quality-definitions validation: valid input returns the exact persisted name', () => {
  assertEquals(resolveRowActionTarget(QUALITY_DEFINITIONS_SECTION, { name: '  Lidarr Config  ', arr_type: 'lidarr' }), {
    ok: true,
    name: '  Lidarr Config  ',
    arrType: 'lidarr',
    entityType: 'lidarr_quality_definitions',
  });
});
