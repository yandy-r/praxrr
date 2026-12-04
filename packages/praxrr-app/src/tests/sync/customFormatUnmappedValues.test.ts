/**
 * YAN-449: unmapped indexer-flag/source values must skip the condition with a reason
 * for every Arr type instead of syncing `value: 0`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert';
import {
  transformCustomFormatWithDiagnostics,
  type PcdCondition,
  type PcdCustomFormat,
} from '$lib/server/sync/customFormats/transformer.ts';
import { getIndexerFlag, getSource, type SyncArrType } from '$lib/server/sync/mappings.ts';

function formatWith(conditions: PcdCondition[]): PcdCustomFormat {
  return { id: 1, name: 'Synthetic CF', includeInRename: false, conditions };
}

function flagCondition(flag: string): PcdCondition {
  return {
    name: `Flag ${flag}`,
    type: 'indexer_flag',
    arrType: 'all',
    negate: false,
    required: false,
    indexerFlags: [flag],
  };
}

function sourceCondition(source: string): PcdCondition {
  return {
    name: `Source ${source}`,
    type: 'source',
    arrType: 'all',
    negate: false,
    required: false,
    sources: [source],
  };
}

const TITLE_CONDITION: PcdCondition = {
  name: 'Title',
  type: 'release_title',
  arrType: 'all',
  negate: false,
  required: false,
  patterns: [{ name: 'Any', pattern: '.+' }],
};

interface UnmappedCase {
  arrType: SyncArrType;
  displayName: string;
  unmappedFlag: string;
  mappedFlag: { name: string; value: number };
  unmappedSource: string;
  mappedSource: { name: string; value: number };
  /** Lidarr custom formats reject the whole `source` condition type. */
  sourceConditionSupported: boolean;
}

const CASES: UnmappedCase[] = [
  {
    arrType: 'radarr',
    displayName: 'Radarr',
    unmappedFlag: 'not_a_real_flag',
    mappedFlag: { name: 'ptp_golden', value: 8 },
    unmappedSource: 'television_raw',
    mappedSource: { name: 'bluray', value: 9 },
    sourceConditionSupported: true,
  },
  {
    arrType: 'sonarr',
    displayName: 'Sonarr',
    unmappedFlag: 'ptp_golden',
    mappedFlag: { name: 'internal', value: 8 },
    unmappedSource: 'cam',
    mappedSource: { name: 'bluray_raw', value: 7 },
    sourceConditionSupported: true,
  },
  {
    arrType: 'lidarr',
    displayName: 'Lidarr',
    unmappedFlag: 'nuked',
    mappedFlag: { name: 'freeleech', value: 1 },
    unmappedSource: 'telesync',
    mappedSource: { name: 'web_dl', value: 3 },
    sourceConditionSupported: false,
  },
];

for (const c of CASES) {
  Deno.test(`${c.arrType}: mapping helpers return null for unmapped flag and source`, () => {
    assertEquals(getIndexerFlag(c.unmappedFlag, c.arrType), null);
    assertEquals(getSource(c.unmappedSource, c.arrType), null);
    assertEquals(getIndexerFlag(c.mappedFlag.name, c.arrType), c.mappedFlag.value);
    assertEquals(getSource(c.mappedSource.name, c.arrType), c.mappedSource.value);
  });

  Deno.test(`${c.arrType}: unmapped indexer flag is skipped with a reason, not sent as 0`, () => {
    const result = transformCustomFormatWithDiagnostics(
      formatWith([TITLE_CONDITION, flagCondition(c.unmappedFlag)]),
      c.arrType
    );

    assertEquals(result.format.specifications.length, 1);
    assertEquals(result.format.specifications[0].implementation, 'ReleaseTitleSpecification');
    assertEquals(result.skippedConditions.length, 1);
    assertEquals(result.skippedConditions[0].type, 'indexer_flag');
    assertStringIncludes(result.skippedConditions[0].reason, `"${c.unmappedFlag}"`);
    assertStringIncludes(result.skippedConditions[0].reason, `not supported by ${c.displayName}`);
  });

  Deno.test(`${c.arrType}: unmapped source is skipped with a reason, not sent as 0`, () => {
    const result = transformCustomFormatWithDiagnostics(
      formatWith([TITLE_CONDITION, sourceCondition(c.unmappedSource)]),
      c.arrType
    );

    assertEquals(result.format.specifications.length, 1);
    assertEquals(result.format.specifications[0].implementation, 'ReleaseTitleSpecification');
    assertEquals(result.skippedConditions.length, 1);
    assertEquals(result.skippedConditions[0].type, 'source');
    assertStringIncludes(result.skippedConditions[0].reason, `not supported by ${c.displayName}`);
    if (c.sourceConditionSupported) {
      assertStringIncludes(result.skippedConditions[0].reason, `"${c.unmappedSource}"`);
    }
  });

  Deno.test(`${c.arrType}: mapped flag and source still sync their Arr-specific values`, () => {
    const conditions = [flagCondition(c.mappedFlag.name)];
    if (c.sourceConditionSupported) conditions.push(sourceCondition(c.mappedSource.name));
    const result = transformCustomFormatWithDiagnostics(formatWith(conditions), c.arrType);

    assertEquals(result.skippedConditions, []);
    const values = Object.fromEntries(
      result.format.specifications.map((spec) => [spec.implementation, spec.fields[0].value])
    );
    assertEquals(values.IndexerFlagSpecification, c.mappedFlag.value);
    if (c.sourceConditionSupported) assertEquals(values.SourceSpecification, c.mappedSource.value);
  });
}

Deno.test('source aliases still resolve per Arr', () => {
  assertEquals(getSource('hdtv', 'sonarr'), 1);
  assertEquals(getSource('hdtv', 'radarr'), 6);
  assertEquals(getSource('web-dl', 'radarr'), 7);
  assertEquals(getSource('bluray_raw', 'radarr'), null);
});

Deno.test('flag lookup ignores inherited object keys', () => {
  assertEquals(getIndexerFlag('constructor', 'radarr'), null);
  assertEquals(getSource('__proto__', 'sonarr'), null);
});
