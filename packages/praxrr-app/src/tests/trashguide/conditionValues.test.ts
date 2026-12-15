/**
 * TRaSH custom formats store enum conditions as numeric Arr ids. These tests check that the
 * shared converter maps each id to a name that sync turns back into the same id for the
 * custom format's own Arr type (YAN-3422).
 */

import { assertEquals } from '@std/assert';
import { resolveLanguageEnum } from '#lib/server/pcd/entities/customFormats/evaluatorNames.ts';
import { Language } from '#lib/server/utils/arr/parser/types.ts';
import { transformCondition } from '#sync/customFormats/transformerConditions.ts';
import {
  getIndexerFlag,
  getLanguage,
  getQualityModifier,
  getReleaseType,
  getResolution,
  getSource,
  INDEXER_FLAGS,
} from '#sync/mappings.ts';
import {
  QUALITY_MODIFIER_NAMES_BY_ID,
  RELEASE_TYPE_NAMES_BY_ID,
  resolveIndexerFlagValue,
  resolveLanguageValue,
  RESOLUTION_NAMES_BY_ID,
  resolveSourceValue,
  SOURCE_NAMES_BY_ID,
} from '#trashguide/transformers/conditionValues.ts';
import { toConditionData } from '#trashguide/transformers/customFormats.ts';
import type {
  TrashGuideCustomFormatEntity,
  TrashGuideCustomFormatSpecification,
  TrashGuideSupportedArrType,
} from '#trashguide/types.ts';
import { toTrashGuideId } from '#trashguide/types.ts';

const ARR_TYPES: readonly TrashGuideSupportedArrType[] = ['radarr', 'sonarr'];

function createEntity(
  arrType: TrashGuideSupportedArrType,
  specifications: readonly TrashGuideCustomFormatSpecification[]
): TrashGuideCustomFormatEntity {
  return {
    entity_type: 'custom_format',
    arr_type: arrType,
    trash_id: toTrashGuideId('dddddddddddddddddddddddddddddddd'),
    file_path: 'custom-formats/numeric.json',
    name: 'Numeric CF',
    description: null,
    regex_url: null,
    include_in_rename: false,
    scores: { default: 0 },
    specifications,
  };
}

function spec(name: string, implementation: string, value: unknown): TrashGuideCustomFormatSpecification {
  return { name, implementation, negate: false, required: false, fields: { value } };
}

/** Run a TRaSH spec through the shared converter and the sync transformer; return the Arr value. */
function syncedValue(arrType: TrashGuideSupportedArrType, trashSpec: TrashGuideCustomFormatSpecification): unknown {
  const condition = toConditionData(createEntity(arrType, [trashSpec]), trashSpec);
  const result = transformCondition(condition, arrType);
  assertEquals(result.skipReason, null);
  return result.specification?.fields.find((field) => field.name === 'value')?.value;
}

Deno.test('numeric TRaSH source and language reach Radarr unchanged (issue repro)', () => {
  // Before the fix "WEB" (8 = WEBRip) synced as 7 (WEBDL) and "Not English" (1) as 0.
  assertEquals(syncedValue('radarr', spec('WEB', 'SourceSpecification', 8)), 8);
  assertEquals(syncedValue('radarr', spec('Not English', 'LanguageSpecification', 1)), 1);
});

Deno.test('numeric TRaSH source and language reach Sonarr unchanged', () => {
  assertEquals(syncedValue('sonarr', spec('WEB', 'SourceSpecification', 4)), 4);
  assertEquals(syncedValue('sonarr', spec('Raw-HD', 'SourceSpecification', 2)), 2);
  assertEquals(syncedValue('sonarr', spec('Not English', 'LanguageSpecification', 1)), 1);
  assertEquals(syncedValue('sonarr', spec('Arabic', 'LanguageSpecification', 26)), 26);
});

Deno.test('numeric TRaSH resolution, modifier, release type and indexer flag sync per Arr type', () => {
  assertEquals(syncedValue('radarr', spec('2160p', 'ResolutionSpecification', 2160)), 2160);
  assertEquals(syncedValue('sonarr', spec('720p', 'ResolutionSpecification', 720)), 720);
  assertEquals(syncedValue('radarr', spec('Remux', 'QualityModifierSpecification', 5)), 5);
  assertEquals(syncedValue('sonarr', spec('Season Pack', 'ReleaseTypeSpecification', 3)), 3);
  assertEquals(syncedValue('radarr', spec('Internal', 'IndexerFlagSpecification', 32)), 32);
  assertEquals(syncedValue('sonarr', spec('Internal', 'IndexerFlagSpecification', 8)), 8);
});

Deno.test('language ids resolve with the custom format arr_type table', () => {
  // 26 is Hindi in Radarr and Arabic in Sonarr.
  assertEquals(resolveLanguageValue('26', 'radarr'), 'Hindi');
  assertEquals(resolveLanguageValue('26', 'sonarr'), 'Arabic');
});

Deno.test('every source id round-trips through sync for its Arr type', () => {
  for (const arrType of ARR_TYPES) {
    for (const [id, name] of Object.entries(SOURCE_NAMES_BY_ID[arrType])) {
      // Arr has no "unknown" source condition; sync skips it rather than sending 0.
      const expected = Number(id) === 0 ? null : Number(id);
      assertEquals(getSource(resolveSourceValue(id, arrType), arrType), expected, `${arrType} source ${id} (${name})`);
    }
  }
});

Deno.test('every language id round-trips through sync for its Arr type', () => {
  for (const arrType of ARR_TYPES) {
    for (let id = -2; id <= 60; id++) {
      const name = resolveLanguageValue(String(id), arrType);
      if (name === String(id)) continue; // id not defined for this Arr
      assertEquals(getLanguage(name, arrType).id, id, `${arrType} language ${id} (${name})`);
    }
  }
});

Deno.test('every resolution, modifier and release type id round-trips through sync', () => {
  for (const [id, name] of Object.entries(RESOLUTION_NAMES_BY_ID)) {
    assertEquals(getResolution(name), Number(id), `resolution ${id}`);
  }
  for (const [id, name] of Object.entries(QUALITY_MODIFIER_NAMES_BY_ID)) {
    assertEquals(getQualityModifier(name), Number(id), `quality modifier ${id}`);
  }
  for (const [id, name] of Object.entries(RELEASE_TYPE_NAMES_BY_ID)) {
    assertEquals(getReleaseType(name), Number(id), `release type ${id}`);
  }
});

Deno.test('every indexer flag id round-trips through sync for its Arr type', () => {
  for (const arrType of ARR_TYPES) {
    for (const flagId of Object.values(INDEXER_FLAGS[arrType])) {
      const name = resolveIndexerFlagValue(String(flagId), arrType);
      assertEquals(getIndexerFlag(name, arrType), flagId, `${arrType} indexer flag ${flagId}`);
    }
  }
});

Deno.test('string values and unknown ids are kept as is', () => {
  const entity = createEntity('radarr', []);
  assertEquals(toConditionData(entity, spec('Bluray', 'SourceSpecification', 'bluray')).sources, ['bluray']);
  assertEquals(toConditionData(entity, spec('Bluray', 'SourceSpecification', undefined)).sources, ['Bluray']);
  assertEquals(toConditionData(entity, spec('Future', 'SourceSpecification', 99)).sources, ['99']);
});

Deno.test('every mapped language name is understood by the simulator', () => {
  for (const arrType of ARR_TYPES) {
    for (let id = -2; id <= 60; id++) {
      const name = resolveLanguageValue(String(id), arrType);
      if (name === String(id)) continue;
      const expected = name === 'Any' ? null : name;
      assertEquals(resolveLanguageEnum(name) !== null, expected !== null, `${arrType} language ${name}`);
    }
  }
  assertEquals(resolveLanguageEnum('Portuguese (Brazil)'), Language.PortugueseBR);
});
