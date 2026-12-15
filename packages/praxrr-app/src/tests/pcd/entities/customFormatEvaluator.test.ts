/**
 * Table-driven tests for the custom format evaluator (YAN-564).
 *
 * Covers every condition type, negate/required group logic, the pattern-match sources
 * (pre-computed .NET matches vs. JS fallback), parse-unavailable paths and the
 * movie (Radarr) vs. series (Sonarr) differences in parsed data.
 */
import { assertEquals } from '@std/assert';
import {
  evaluateCustomFormat,
  evaluateCustomFormatWithoutParse,
  extractAllPatterns,
  getParsedInfo,
} from '#lib/server/pcd/entities/customFormats/evaluator.ts';
import { evaluateCondition } from '#lib/server/pcd/entities/customFormats/conditionEvaluators.ts';
import {
  normalize,
  normalizeConditionValue,
  resolveLanguageEnum,
  sourceMatchesExpected,
} from '#lib/server/pcd/entities/customFormats/evaluatorNames.ts';
import {
  Language,
  QualityModifier,
  QualitySource,
  ReleaseType,
  Resolution,
  type EpisodeInfo,
  type ParseResult,
} from '#lib/server/utils/arr/parser/types.ts';
import type { ConditionData, CustomFormatWithConditions } from '#shared/pcd/display.ts';

const TITLE = 'Movie.Title.2019.Directors.Cut.1080p.BluRay.REMUX.x264-GRP';

function movie(overrides: Partial<ParseResult> = {}): ParseResult {
  return {
    title: TITLE,
    type: 'movie',
    source: QualitySource.Bluray,
    resolution: Resolution.R1080p,
    modifier: QualityModifier.Remux,
    revision: { version: 1, real: 0, isRepack: false },
    languages: [Language.English],
    releaseGroup: 'GRP',
    movieTitles: ['Movie Title'],
    year: 2019,
    edition: "Director's Cut",
    imdbId: null,
    tmdbId: 0,
    hardcodedSubs: null,
    releaseHash: null,
    episode: null,
    ...overrides,
  };
}

function episode(releaseType: ReleaseType): EpisodeInfo {
  return {
    seriesTitle: 'Show',
    seasonNumber: 1,
    episodeNumbers: releaseType === ReleaseType.SeasonPack ? [] : [1],
    absoluteEpisodeNumbers: [],
    airDate: null,
    fullSeason: releaseType === ReleaseType.SeasonPack,
    isPartialSeason: false,
    isMultiSeason: false,
    isMiniSeries: false,
    special: false,
    releaseType,
  };
}

function series(releaseType: ReleaseType, overrides: Partial<ParseResult> = {}): ParseResult {
  return movie({
    type: 'series',
    source: QualitySource.WebDL,
    modifier: QualityModifier.None,
    year: 0,
    edition: null,
    episode: episode(releaseType),
    ...overrides,
  });
}

function cond(type: string, data: Partial<ConditionData> = {}): ConditionData {
  return { name: `${type}-cond`, type, arrType: '', negate: false, required: false, ...data };
}

function patterns(...values: string[]): { name: string; pattern: string }[] {
  return values.map((pattern, i) => ({ name: `p${i}`, pattern }));
}

interface Case {
  name: string;
  condition: ConditionData;
  parsed: ParseResult | null;
  title?: string;
  matches?: Map<string, boolean>;
  expected: { matched: boolean; expected?: string; actual?: string };
}

function runCases(group: string, cases: Case[]): void {
  for (const c of cases) {
    Deno.test(`evaluateCondition ${group}: ${c.name}`, () => {
      const result = evaluateCondition(c.condition, c.parsed, c.title ?? TITLE, c.matches);
      assertEquals(result.matched, c.expected.matched, 'matched');
      if (c.expected.expected !== undefined) assertEquals(result.expected, c.expected.expected, 'expected');
      if (c.expected.actual !== undefined) assertEquals(result.actual, c.expected.actual, 'actual');
    });
  }
}

// --- release_title ---------------------------------------------------------------------------

runCases('release_title', [
  {
    name: 'no patterns defined',
    condition: cond('release_title', { patterns: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No patterns defined', actual: TITLE },
  },
  {
    name: 'missing patterns field',
    condition: cond('release_title'),
    parsed: movie(),
    expected: { matched: false, expected: 'No patterns defined' },
  },
  {
    name: 'JS fallback matches case-insensitively',
    condition: cond('release_title', { patterns: patterns('remux') }),
    parsed: movie(),
    expected: { matched: true, expected: 'remux', actual: 'Matched: remux' },
  },
  {
    name: 'JS fallback reports no match and joins expected with OR',
    condition: cond('release_title', { patterns: patterns('\\bHDTV\\b', 'x265') }),
    parsed: movie(),
    expected: { matched: false, expected: '\\bHDTV\\b OR x265', actual: 'No match' },
  },
  {
    name: 'pre-computed .NET match wins',
    condition: cond('release_title', { patterns: patterns('(?i)remux') }),
    parsed: movie(),
    matches: new Map([['(?i)remux', true]]),
    expected: { matched: true, actual: 'Matched: (?i)remux' },
  },
  {
    name: 'pre-computed false skips the JS fallback even when JS would match',
    condition: cond('release_title', { patterns: patterns('REMUX') }),
    parsed: movie(),
    matches: new Map([['REMUX', false]]),
    expected: { matched: false, actual: 'No match' },
  },
  {
    name: 'pattern missing from the pre-computed map falls back to JS',
    condition: cond('release_title', { patterns: patterns('BluRay') }),
    parsed: movie(),
    matches: new Map([['other', true]]),
    expected: { matched: true, actual: 'Matched: BluRay' },
  },
  {
    name: 'second pattern matches after first misses',
    condition: cond('release_title', { patterns: patterns('HDTV', 'x264') }),
    parsed: movie(),
    matches: new Map([['HDTV', false]]),
    expected: { matched: true, actual: 'Matched: x264' },
  },
  {
    name: '.NET-only syntax is skipped by the JS fallback',
    condition: cond('release_title', { patterns: patterns('(?i)remux') }),
    parsed: movie(),
    expected: { matched: false, actual: 'No match' },
  },
  {
    name: 'works without a parse result',
    condition: cond('release_title', { patterns: patterns('GRP$') }),
    parsed: null,
    expected: { matched: true },
  },
]);

// --- language --------------------------------------------------------------------------------

runCases('language', [
  {
    name: 'no languages defined',
    condition: cond('language', { languages: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No languages defined', actual: 'N/A' },
  },
  {
    name: 'parse unavailable renders NOT for excepts',
    condition: cond('language', {
      languages: [
        { name: 'English', except: true },
        { name: 'French', except: false },
      ],
    }),
    parsed: null,
    expected: { matched: false, expected: 'NOT English OR French', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'matching language',
    condition: cond('language', { languages: [{ name: 'English', except: false }] }),
    parsed: movie({ languages: [Language.French, Language.English] }),
    expected: { matched: true, expected: 'English', actual: 'French, English' },
  },
  {
    name: 'name with "Language" suffix and spacing resolves',
    condition: cond('language', { languages: [{ name: 'Spanish (Latino) Language', except: false }] }),
    parsed: movie({ languages: [Language.SpanishLatino] }),
    expected: { matched: true, actual: 'Spanish (Latino)' },
  },
  {
    name: 'enum-style name resolves',
    condition: cond('language', { languages: [{ name: 'PortugueseBR', except: false }] }),
    parsed: movie({ languages: [Language.PortugueseBR] }),
    expected: { matched: true, actual: 'Portuguese (BR)' },
  },
  {
    name: 'no detected languages',
    condition: cond('language', { languages: [{ name: 'English', except: false }] }),
    parsed: movie({ languages: [] }),
    expected: { matched: false, actual: 'None detected' },
  },
  {
    name: 'except present fails',
    condition: cond('language', { languages: [{ name: 'English', except: true }] }),
    parsed: movie(),
    expected: { matched: false, expected: 'NOT English' },
  },
  {
    name: 'only excepts and none present passes',
    condition: cond('language', { languages: [{ name: 'English', except: true }] }),
    parsed: movie({ languages: [Language.German] }),
    expected: { matched: true, actual: 'German' },
  },
  {
    name: 'mixed except/include with neither present fails',
    condition: cond('language', {
      languages: [
        { name: 'German', except: true },
        { name: 'French', except: false },
      ],
    }),
    parsed: movie(),
    expected: { matched: false },
  },
  {
    name: 'unknown language name is ignored (include)',
    condition: cond('language', { languages: [{ name: 'Klingon', except: false }] }),
    parsed: movie(),
    expected: { matched: false },
  },
  {
    name: 'unknown language name is ignored (only excepts)',
    condition: cond('language', { languages: [{ name: 'Klingon', except: true }] }),
    parsed: movie(),
    expected: { matched: true },
  },
  {
    name: 'blank language name resolves to nothing',
    condition: cond('language', { languages: [{ name: '  ', except: false }] }),
    parsed: movie(),
    expected: { matched: false },
  },
  {
    name: 'unmapped language enum renders Unknown',
    condition: cond('language', { languages: [{ name: 'English', except: false }] }),
    parsed: movie({ languages: [999 as Language] }),
    expected: { matched: false, actual: 'Unknown' },
  },
]);

// --- source ----------------------------------------------------------------------------------

runCases('source', [
  {
    name: 'no sources defined',
    condition: cond('source', { sources: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No sources defined', actual: 'N/A' },
  },
  {
    name: 'parse unavailable',
    condition: cond('source', { sources: ['bluray', 'dvd'] }),
    parsed: null,
    expected: { matched: false, expected: 'bluray OR dvd', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'exact source match',
    condition: cond('source', { sources: ['bluray'] }),
    parsed: movie(),
    expected: { matched: true, actual: 'bluray' },
  },
  {
    name: 'hyphenated source normalizes',
    condition: cond('source', { sources: ['WEB-DL'] }),
    parsed: series(ReleaseType.SingleEpisode),
    expected: { matched: true, actual: 'webdl' },
  },
  {
    name: '"web" matches webdl',
    condition: cond('source', { sources: ['web'] }),
    parsed: series(ReleaseType.SingleEpisode),
    expected: { matched: true },
  },
  {
    name: '"web" matches webrip',
    condition: cond('source', { sources: ['web'] }),
    parsed: movie({ source: QualitySource.WebRip }),
    expected: { matched: true, actual: 'webrip' },
  },
  {
    name: '"web" does not match bluray',
    condition: cond('source', { sources: ['web'] }),
    parsed: movie(),
    expected: { matched: false },
  },
  {
    name: 'television source name',
    condition: cond('source', { sources: ['television'] }),
    parsed: series(ReleaseType.SingleEpisode, { source: QualitySource.TV }),
    expected: { matched: true, actual: 'television' },
  },
  {
    name: 'unmapped source enum renders unknown',
    condition: cond('source', { sources: ['bluray'] }),
    parsed: movie({ source: 999 as QualitySource }),
    expected: { matched: false, actual: 'unknown' },
  },
]);

// --- resolution ------------------------------------------------------------------------------

runCases('resolution', [
  {
    name: 'no resolutions defined',
    condition: cond('resolution', { resolutions: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No resolutions defined', actual: 'N/A' },
  },
  {
    name: 'parse unavailable',
    condition: cond('resolution', { resolutions: ['1080p'] }),
    parsed: null,
    expected: { matched: false, expected: '1080p', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'match',
    condition: cond('resolution', { resolutions: ['720p', '1080p'] }),
    parsed: movie(),
    expected: { matched: true, expected: '720p OR 1080p', actual: '1080p' },
  },
  {
    name: 'mismatch',
    condition: cond('resolution', { resolutions: ['2160p'] }),
    parsed: movie(),
    expected: { matched: false, actual: '1080p' },
  },
  {
    name: 'unmapped resolution renders unknown',
    condition: cond('resolution', { resolutions: ['1080p'] }),
    parsed: movie({ resolution: 1 as Resolution }),
    expected: { matched: false, actual: 'unknown' },
  },
]);

// --- quality_modifier ------------------------------------------------------------------------

runCases('quality_modifier', [
  {
    name: 'no modifiers defined',
    condition: cond('quality_modifier', { qualityModifiers: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No modifiers defined', actual: 'N/A' },
  },
  {
    name: 'parse unavailable',
    condition: cond('quality_modifier', { qualityModifiers: ['remux'] }),
    parsed: null,
    expected: { matched: false, expected: 'remux', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'remux match',
    condition: cond('quality_modifier', { qualityModifiers: ['REMUX'] }),
    parsed: movie(),
    expected: { matched: true, actual: 'remux' },
  },
  {
    name: 'none modifier',
    condition: cond('quality_modifier', { qualityModifiers: ['remux'] }),
    parsed: series(ReleaseType.SingleEpisode),
    expected: { matched: false, actual: 'none' },
  },
  {
    name: 'unmapped modifier renders none',
    condition: cond('quality_modifier', { qualityModifiers: ['remux'] }),
    parsed: movie({ modifier: 99 as QualityModifier }),
    expected: { matched: false, actual: 'none' },
  },
]);

// --- release_type (series only: Sonarr) ------------------------------------------------------

runCases('release_type', [
  {
    name: 'no release types defined',
    condition: cond('release_type', { releaseTypes: [] }),
    parsed: series(ReleaseType.SeasonPack),
    expected: { matched: false, expected: 'No release types defined', actual: 'N/A' },
  },
  {
    name: 'season pack match with display-style value',
    condition: cond('release_type', { releaseTypes: ['Season Pack'] }),
    parsed: series(ReleaseType.SeasonPack),
    expected: { matched: true, expected: 'Season Pack', actual: 'season_pack' },
  },
  {
    name: 'single episode vs multi episode',
    condition: cond('release_type', { releaseTypes: ['multi_episode'] }),
    parsed: series(ReleaseType.SingleEpisode),
    expected: { matched: false, actual: 'single_episode' },
  },
  {
    name: 'movie parse (Radarr) is not a series',
    condition: cond('release_type', { releaseTypes: ['season_pack'] }),
    parsed: movie(),
    expected: { matched: false, actual: 'N/A (not a series)' },
  },
  {
    name: 'parse unavailable is not a series',
    condition: cond('release_type', { releaseTypes: ['season_pack'] }),
    parsed: null,
    expected: { matched: false, actual: 'N/A (not a series)' },
  },
  {
    name: 'unmapped release type renders unknown',
    condition: cond('release_type', { releaseTypes: ['season_pack'] }),
    parsed: series(42 as ReleaseType),
    expected: { matched: false, actual: 'unknown' },
  },
]);

// --- year ------------------------------------------------------------------------------------

runCases('year', [
  {
    name: 'no year range defined',
    condition: cond('year'),
    parsed: movie(),
    expected: { matched: false, expected: 'No year range defined', actual: 'N/A' },
  },
  {
    name: 'parse unavailable with both bounds',
    condition: cond('year', { years: { minYear: 2000, maxYear: 2010 } }),
    parsed: null,
    expected: { matched: false, expected: '>= 2000 AND <= 2010', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'parse unavailable with no bounds',
    condition: cond('year', { years: { minYear: null, maxYear: null } }),
    parsed: null,
    expected: { matched: false, expected: 'Any year' },
  },
  {
    name: 'no year detected (series)',
    condition: cond('year', { years: { minYear: 2000, maxYear: null } }),
    parsed: series(ReleaseType.SingleEpisode),
    expected: { matched: false, expected: '>= 2000', actual: 'No year detected' },
  },
  {
    name: 'below minimum',
    condition: cond('year', { years: { minYear: 2020, maxYear: null } }),
    parsed: movie(),
    expected: { matched: false, actual: '2019' },
  },
  {
    name: 'above maximum',
    condition: cond('year', { years: { minYear: null, maxYear: 2018 } }),
    parsed: movie(),
    expected: { matched: false, expected: '<= 2018', actual: '2019' },
  },
  {
    name: 'inclusive bounds',
    condition: cond('year', { years: { minYear: 2019, maxYear: 2019 } }),
    parsed: movie(),
    expected: { matched: true, actual: '2019' },
  },
  {
    name: 'open range matches any detected year',
    condition: cond('year', { years: { minYear: null, maxYear: null } }),
    parsed: movie(),
    expected: { matched: true, expected: 'Any year' },
  },
]);

// --- edition / release_group (parsed field first, title fallback) ----------------------------

runCases('edition', [
  {
    name: 'no patterns defined',
    condition: cond('edition', { patterns: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No patterns defined', actual: 'N/A' },
  },
  {
    name: 'parsed edition match',
    condition: cond('edition', { patterns: patterns("director'?s") }),
    parsed: movie(),
    expected: { matched: true, actual: "Director's Cut" },
  },
  {
    name: 'invalid JS regex on the parsed edition is skipped, title fallback still runs',
    condition: cond('edition', { patterns: patterns('(?i)imax') }),
    parsed: movie(),
    matches: new Map([['(?i)imax', false]]),
    expected: { matched: false, actual: "Director's Cut" },
  },
  {
    name: 'no parsed edition falls back to title',
    condition: cond('edition', { patterns: patterns('Directors\\.Cut') }),
    parsed: movie({ edition: null }),
    expected: { matched: true, actual: 'Fallback title match (Matched: Directors\\.Cut)' },
  },
  {
    name: 'parse unavailable with no title match',
    condition: cond('edition', { patterns: patterns('IMAX') }),
    parsed: null,
    expected: { matched: false, expected: 'IMAX', actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'no match reports parsed edition',
    condition: cond('edition', { patterns: patterns('IMAX') }),
    parsed: movie(),
    expected: { matched: false, actual: "Director's Cut" },
  },
  {
    name: 'no match and no edition reports none detected',
    condition: cond('edition', { patterns: patterns('IMAX') }),
    parsed: movie({ edition: null }),
    expected: { matched: false, actual: 'None detected' },
  },
]);

runCases('release_group', [
  {
    name: 'no patterns defined',
    condition: cond('release_group', { patterns: [] }),
    parsed: movie(),
    expected: { matched: false, expected: 'No patterns defined', actual: 'N/A' },
  },
  {
    name: 'parsed group match',
    condition: cond('release_group', { patterns: patterns('^grp$') }),
    parsed: movie(),
    expected: { matched: true, actual: 'GRP' },
  },
  {
    name: 'anchored group pattern does not match the whole title via the parsed group',
    condition: cond('release_group', { patterns: patterns('^Movie') }),
    parsed: movie(),
    matches: new Map([['^Movie', false]]),
    expected: { matched: false, actual: 'GRP' },
  },
  {
    name: 'invalid JS regex is skipped on the parsed group',
    condition: cond('release_group', { patterns: patterns('(?i)grp') }),
    parsed: movie(),
    matches: new Map([['(?i)grp', true]]),
    expected: { matched: true, actual: 'Fallback title match (Matched: (?i)grp)' },
  },
  {
    name: 'no parsed group falls back to title',
    condition: cond('release_group', { patterns: patterns('-GRP$') }),
    parsed: movie({ releaseGroup: null }),
    expected: { matched: true, actual: 'Fallback title match (Matched: -GRP$)' },
  },
  {
    name: 'parse unavailable with no title match',
    condition: cond('release_group', { patterns: patterns('OTHER') }),
    parsed: null,
    expected: { matched: false, actual: 'N/A (parse unavailable)' },
  },
  {
    name: 'no match with no parsed group',
    condition: cond('release_group', { patterns: patterns('OTHER') }),
    parsed: movie({ releaseGroup: null }),
    expected: { matched: false, actual: 'None detected' },
  },
]);

// --- types without data ----------------------------------------------------------------------

runCases('unsupported types', [
  {
    name: 'indexer_flag never matches',
    condition: cond('indexer_flag', { indexerFlags: ['freeleech'] }),
    parsed: movie(),
    expected: { matched: false, expected: 'Indexer flags', actual: 'N/A (no indexer data)' },
  },
  {
    name: 'size never matches',
    condition: cond('size', { size: { minBytes: 1, maxBytes: null } }),
    parsed: movie(),
    expected: { matched: false, expected: 'File size range', actual: 'N/A (no file data)' },
  },
  {
    name: 'unknown type never matches',
    condition: cond('mystery'),
    parsed: movie(),
    expected: { matched: false, expected: 'Unknown', actual: 'Unknown' },
  },
]);

// --- group logic -----------------------------------------------------------------------------

const res1080 = cond('resolution', { name: '1080p', resolutions: ['1080p'] });
const res2160 = cond('resolution', { name: '2160p', resolutions: ['2160p'] });
const bluray = cond('source', { name: 'bluray', sources: ['bluray'] });
const webSource = cond('source', { name: 'web', sources: ['web'] });

interface GroupCase {
  name: string;
  conditions: ConditionData[];
  parsed: ParseResult;
  matches: boolean;
}

const groupCases: GroupCase[] = [
  { name: 'no conditions matches', conditions: [], parsed: movie(), matches: true },
  { name: 'OR within a type: one passing is enough', conditions: [res2160, res1080], parsed: movie(), matches: true },
  { name: 'OR within a type: none passing fails', conditions: [res2160], parsed: movie(), matches: false },
  { name: 'AND between types: both pass', conditions: [res1080, bluray], parsed: movie(), matches: true },
  { name: 'AND between types: one type fails', conditions: [res1080, webSource], parsed: movie(), matches: false },
  {
    name: 'negate turns a match into a fail',
    conditions: [{ ...res1080, negate: true }],
    parsed: movie(),
    matches: false,
  },
  {
    name: 'negate turns a miss into a pass',
    conditions: [{ ...res2160, negate: true }],
    parsed: movie(),
    matches: true,
  },
  {
    name: 'required: all required in a type must pass',
    conditions: [
      { ...res1080, required: true },
      { ...res2160, required: true },
    ],
    parsed: movie(),
    matches: false,
  },
  {
    name: 'required: optional conditions are ignored once a type has a required one',
    conditions: [{ ...res2160, required: true }, res1080],
    parsed: movie(),
    matches: false,
  },
  {
    name: 'required: required passes and failing optional is ignored',
    conditions: [{ ...res1080, required: true }, res2160],
    parsed: movie(),
    matches: true,
  },
  {
    name: 'required + negate: must be absent',
    conditions: [{ ...res2160, required: true, negate: true }, bluray],
    parsed: movie(),
    matches: true,
  },
  {
    name: 'required in one type does not affect another type',
    conditions: [{ ...res1080, required: true }, webSource, bluray],
    parsed: movie(),
    matches: true,
  },
];

for (const c of groupCases) {
  Deno.test(`evaluateCustomFormat group logic: ${c.name}`, () => {
    assertEquals(evaluateCustomFormat(c.conditions, c.parsed, TITLE).matches, c.matches);
  });
}

Deno.test('evaluateCustomFormat reports every condition even after a type fails', () => {
  const result = evaluateCustomFormat([webSource, res1080, { ...res2160, negate: true }], movie(), TITLE);
  assertEquals(result.matches, false);
  assertEquals(
    result.conditions.map((c) => ({
      name: c.conditionName,
      type: c.conditionType,
      matched: c.matched,
      passes: c.passes,
    })),
    [
      { name: 'web', type: 'source', matched: false, passes: false },
      { name: '1080p', type: 'resolution', matched: true, passes: true },
      { name: '2160p', type: 'resolution', matched: false, passes: true },
    ]
  );
  assertEquals(result.conditions[2].negate, true);
  assertEquals(result.conditions[0].expected, 'web');
  assertEquals(result.conditions[0].actual, 'bluray');
});

Deno.test('evaluateCustomFormat passes pre-computed pattern matches through', () => {
  const titleCond = cond('release_title', { patterns: patterns('(?<!x)265') });
  const matches = new Map([['(?<!x)265', true]]);
  assertEquals(evaluateCustomFormat([titleCond], movie(), TITLE, matches).matches, true);
});

Deno.test('Sonarr raw sources match through the parsed quality modifier', () => {
  const blurayRaw = cond('source', { sources: ['bluray_raw'] });
  const televisionRaw = cond('source', { sources: ['television_raw'] });
  const remux = series(ReleaseType.SingleEpisode, { source: QualitySource.Bluray, modifier: QualityModifier.Remux });
  const brDisk = series(ReleaseType.SingleEpisode, { source: QualitySource.Bluray, modifier: QualityModifier.BRDisk });
  const encode = series(ReleaseType.SingleEpisode, { source: QualitySource.Bluray, modifier: QualityModifier.None });
  const rawHd = series(ReleaseType.SingleEpisode, { source: QualitySource.Unknown, modifier: QualityModifier.RawHD });
  const hdtv = series(ReleaseType.SingleEpisode, { source: QualitySource.TV, modifier: QualityModifier.None });

  assertEquals(evaluateCondition(blurayRaw, remux, TITLE).matched, true);
  assertEquals(evaluateCondition(blurayRaw, brDisk, TITLE).matched, true);
  assertEquals(evaluateCondition(blurayRaw, encode, TITLE).matched, false);
  assertEquals(evaluateCondition(televisionRaw, rawHd, TITLE).matched, true);
  assertEquals(evaluateCondition(televisionRaw, hdtv, TITLE).matched, false);
});

// --- Radarr (movie) vs Sonarr (series) parse differences ------------------------------------

Deno.test('the same release_type CF matches a Sonarr season pack but not a Radarr movie', () => {
  const seasonPack = [cond('release_type', { releaseTypes: ['season_pack'] }), cond('source', { sources: ['web'] })];
  assertEquals(evaluateCustomFormat(seasonPack, series(ReleaseType.SeasonPack), 'Show.S01.1080p.WEB-DL').matches, true);
  assertEquals(evaluateCustomFormat(seasonPack, movie(), TITLE).matches, false);
});

Deno.test('a negated release_type passes on a Radarr movie, which has no episode info', () => {
  const notSeasonPack = [cond('release_type', { releaseTypes: ['season_pack'], negate: true })];
  assertEquals(evaluateCustomFormat(notSeasonPack, movie(), TITLE).matches, true);
  assertEquals(evaluateCustomFormat(notSeasonPack, series(ReleaseType.SeasonPack), 'Show.S01').matches, false);
});

Deno.test('a year CF matches a Radarr movie but not a Sonarr episode without a year', () => {
  const recent = [cond('year', { years: { minYear: 2010, maxYear: null } })];
  assertEquals(evaluateCustomFormat(recent, movie(), TITLE).matches, true);
  assertEquals(evaluateCustomFormat(recent, series(ReleaseType.SingleEpisode), 'Show.S01E01').matches, false);
});

// --- without parse ---------------------------------------------------------------------------

Deno.test('evaluateCustomFormatWithoutParse matches title patterns and fails parse-dependent types', () => {
  const titleOnly = [cond('release_title', { patterns: patterns('BluRay') })];
  assertEquals(evaluateCustomFormatWithoutParse(titleOnly, TITLE).matches, true);

  const withResolution = [...titleOnly, res1080];
  const result = evaluateCustomFormatWithoutParse(withResolution, TITLE);
  assertEquals(result.matches, false);
  assertEquals(result.conditions[1].actual, 'N/A (parse unavailable)');

  const negatedResolution = [...titleOnly, { ...res1080, negate: true }];
  assertEquals(evaluateCustomFormatWithoutParse(negatedResolution, TITLE).matches, true);

  const precomputed = new Map([['BluRay', false]]);
  assertEquals(evaluateCustomFormatWithoutParse(titleOnly, TITLE, precomputed).matches, false);
});

// --- helpers ---------------------------------------------------------------------------------

Deno.test('extractAllPatterns returns unique, non-empty patterns across formats and condition types', () => {
  const formats = [
    {
      conditions: [
        cond('release_title', { patterns: patterns('x264', 'REMUX') }),
        cond('edition', { patterns: patterns('IMAX', '') }),
        res1080,
      ],
    },
    { conditions: [cond('release_group', { patterns: patterns('x264', 'GRP') })] },
    { conditions: [] },
  ] as unknown as CustomFormatWithConditions[];
  assertEquals(extractAllPatterns(formats), ['x264', 'REMUX', 'IMAX', 'GRP']);
  assertEquals(extractAllPatterns([]), []);
});

Deno.test('getParsedInfo maps a Radarr movie parse to display names', () => {
  assertEquals(getParsedInfo(movie({ languages: [Language.English, Language.Original] })), {
    source: 'bluray',
    resolution: '1080p',
    modifier: 'remux',
    languages: ['English', 'Original'],
    releaseGroup: 'GRP',
    year: 2019,
    edition: "Director's Cut",
    releaseType: null,
  });
});

Deno.test('getParsedInfo maps a Sonarr series parse and falls back for unmapped enums', () => {
  assertEquals(getParsedInfo(series(ReleaseType.MultiEpisode)).releaseType, 'multi_episode');
  assertEquals(
    getParsedInfo(
      series(77 as ReleaseType, {
        source: 77 as QualitySource,
        resolution: 77 as Resolution,
        modifier: 77 as QualityModifier,
        languages: [777 as Language],
      })
    ),
    {
      source: 'Unknown',
      resolution: 'Unknown',
      modifier: 'None',
      languages: ['Unknown'],
      releaseGroup: 'GRP',
      year: 0,
      edition: null,
      releaseType: 'Unknown',
    }
  );
});

Deno.test('evaluator name normalization helpers', () => {
  assertEquals(normalize('Single-Episode Pack_x'), 'singleepisodepackx');
  assertEquals(normalizeConditionValue('  Not WEB-DL '), 'webdl');
  assertEquals(sourceMatchesExpected('Web', 'webrip'), true);
  assertEquals(sourceMatchesExpected('Web', 'bluray'), false);
  assertEquals(sourceMatchesExpected('Blu-ray', 'bluray'), true);
  assertEquals(sourceMatchesExpected('bluray_raw', 'bluray'), false);
  assertEquals(sourceMatchesExpected('bluray_raw', 'bluray', 'remux'), true);
  assertEquals(resolveLanguageEnum('not french language'), Language.French);
  assertEquals(resolveLanguageEnum('Portuguese (BR)'), Language.PortugueseBR);
  assertEquals(resolveLanguageEnum('!!!'), null);
  assertEquals(resolveLanguageEnum('Klingon'), null);
});
