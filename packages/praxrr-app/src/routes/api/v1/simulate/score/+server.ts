import { json, error, type RequestHandler } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { parseWithCacheBatch, isParserHealthy, matchPatternsBatch } from '#lib/server/utils/arr/parser/index.ts';
import {
  getAllConditionsForEvaluation,
  evaluateCustomFormat,
  evaluateCustomFormatWithoutParse,
  getParsedInfo,
  extractAllPatterns,
} from '#pcd/entities/customFormats/index.ts';
import { scoring, QualityProfileScoringNotFoundError } from '#pcd/entities/qualityProfiles/index.ts';
import { inferAnimeSourceFromFormats } from '#pcd/simulate/animeInference.ts';
import { isArrType, isReleaseType, parseProfileSelector } from '#pcd/simulate/selectors.ts';
import { trashGuideManager } from '#lib/server/trashguide/manager.ts';
import { trashGuideEntityCacheQueries } from '#db/queries/trashGuideEntityCache.ts';
import { parseCachedEntity } from '#lib/server/trashguide/displayTransform.ts';
import type { CustomFormatWithConditions } from '#shared/pcd/display.ts';
import {
  buildTrashMappingNamesBySource,
  buildTrashSourceIndexes,
  normalizeCfKey,
  populateTrashProfileScoring,
} from './trashScoring.ts';
import type {
  ResolvedProfile,
  ResolvedTrashProfile,
  SimulateCfMatch,
  SimulateProfileScore,
  SimulateReleaseResult,
  SimulateScoreContribution,
  SimulateScoreRequest,
  SimulateScoreResponse,
} from './types.ts';

export const POST: RequestHandler = async ({ request }) => {
  let body: SimulateScoreRequest;
  try {
    body = await request.json();
  } catch {
    throw error(400, 'Invalid request body: expected valid JSON');
  }
  const { databaseId, releases, profileNames, arrType } = body;

  if (typeof databaseId !== 'number' || !Number.isFinite(databaseId)) {
    throw error(400, 'databaseId must be a finite number');
  }

  if (!isArrType(arrType)) {
    throw error(400, 'Invalid arrType. Expected one of: radarr, sonarr');
  }

  if (!Array.isArray(profileNames) || profileNames.length === 0) {
    throw error(400, 'Missing or empty profileNames array');
  }

  if (profileNames.length > 10) {
    throw error(400, 'profileNames exceeds maximum of 10');
  }

  if (!Array.isArray(releases) || releases.length === 0) {
    throw error(400, 'Missing or empty releases array');
  }

  if (releases.length > 50) {
    throw error(400, 'releases exceeds maximum of 50');
  }

  for (let i = 0; i < releases.length; i++) {
    const release = releases[i];
    if (typeof release !== 'object' || release === null) {
      throw error(400, `releases[${i}]: must be an object`);
    }
    if (typeof release.title !== 'string' || release.title.trim() === '') {
      throw error(400, `releases[${i}].title: must be a non-empty string`);
    }
    if (!isReleaseType(release.type)) {
      throw error(400, `releases[${i}].type: must be one of "movie", "series"`);
    }
  }

  for (const selector of profileNames) {
    parseProfileSelector(selector);
  }

  const parserAvailable = await isParserHealthy();
  if (!parserAvailable) {
    return json({
      parserAvailable: false,
      results: [],
    } satisfies SimulateScoreResponse);
  }

  const parseItems = releases.map((release) => ({
    title: release.title,
    type: release.type,
  }));
  const parseResults = await parseWithCacheBatch(parseItems);

  const cache = pcdManager.getCache(databaseId);
  if (!cache) {
    throw error(404, 'Database not found or cache not available');
  }

  const sourceById = new Map(trashGuideManager.listSources().map((source) => [source.id, source]));
  const resolvedProfiles: ResolvedProfile[] = [];
  const missingProfiles: string[] = [];

  for (const profileSelector of profileNames) {
    const parsedSelector = parseProfileSelector(profileSelector);

    if (parsedSelector.kind === 'pcd') {
      try {
        const scoreData = await scoring(cache, databaseId, parsedSelector.name);
        resolvedProfiles.push({
          kind: 'pcd',
          requestKey: profileSelector,
          pcdName: parsedSelector.name,
          scoreData,
        });
      } catch (err) {
        if (err instanceof QualityProfileScoringNotFoundError) {
          missingProfiles.push(profileSelector);
        } else {
          throw error(500, `Failed to load scoring data for profile "${parsedSelector.name}"`);
        }
      }
      continue;
    }

    const source = sourceById.get(parsedSelector.sourceId);
    if (!source || source.arrType !== arrType) {
      missingProfiles.push(profileSelector);
      continue;
    }

    const cachedEntity = trashGuideEntityCacheQueries
      .getBySourceAndType(parsedSelector.sourceId, 'quality_profile')
      .find((entity) => entity.name === parsedSelector.name);

    if (!cachedEntity) {
      missingProfiles.push(profileSelector);
      continue;
    }

    const parsedEntity = parseCachedEntity(cachedEntity, 'quality_profile');
    if (!parsedEntity) {
      missingProfiles.push(profileSelector);
      continue;
    }

    resolvedProfiles.push({
      kind: 'trash',
      requestKey: profileSelector,
      sourceId: parsedSelector.sourceId,
      trashName: parsedSelector.name,
      entity: parsedEntity,
    });
  }

  if (missingProfiles.length > 0) {
    return json(
      {
        error: 'Quality profiles not found',
        missing: missingProfiles,
      },
      { status: 404 }
    );
  }
  const trashIndexes = await buildTrashSourceIndexes(resolvedProfiles, arrType);
  const { trashSourceIds } = trashIndexes;

  const trashScoreMapsByRequestKey = new Map<string, Map<string, number>>();
  const trashMappingNamesBySource = buildTrashMappingNamesBySource(trashSourceIds, sourceById);

  const pcdCustomFormatNames = new Set<string>();
  for (const profile of resolvedProfiles) {
    if (profile.kind !== 'pcd') {
      continue;
    }

    for (const customFormat of profile.scoreData.customFormats) {
      const name = customFormat.name.trim();
      if (name.length > 0) {
        pcdCustomFormatNames.add(name);
      }
    }
  }

  const allPcdCustomFormats = await getAllConditionsForEvaluation(cache);
  const pcdCustomFormatsByName = new Map(allPcdCustomFormats.map((customFormat) => [customFormat.name, customFormat]));

  // PCD formats keyed by their normalised name — scoped to PCD only.
  const pcdCustomFormatsByKey = new Map<string, CustomFormatWithConditions>();

  for (const customFormatName of pcdCustomFormatNames) {
    const customFormat = pcdCustomFormatsByName.get(customFormatName);
    if (!customFormat) {
      continue;
    }

    pcdCustomFormatsByKey.set(normalizeCfKey(customFormat.name), {
      name: customFormat.name,
      conditions: customFormat.conditions,
    });
  }

  // TRaSH formats stored per source so they never share a key-space with PCD.
  const trashCustomFormatsByKeyBySource = new Map<number, Map<string, CustomFormatWithConditions>>();
  populateTrashProfileScoring(
    resolvedProfiles,
    trashIndexes,
    trashMappingNamesBySource,
    trashScoreMapsByRequestKey,
    trashCustomFormatsByKeyBySource
  );

  // Collect all unique custom formats across both sources for a single
  // pattern-matching pre-fetch pass, but keep them organised by source so
  // per-profile evaluation never crosses source boundaries.
  const pcdCustomFormats = [...pcdCustomFormatsByKey.values()].sort((a, b) => a.name.localeCompare(b.name));

  // Build a deduplicated union of all formats for pattern pre-fetching.
  const allFormatsForPatterns: CustomFormatWithConditions[] = [...pcdCustomFormats];
  for (const trashCfs of trashCustomFormatsByKeyBySource.values()) {
    for (const cf of trashCfs.values()) {
      allFormatsForPatterns.push(cf);
    }
  }

  const allPatterns = extractAllPatterns(allFormatsForPatterns);
  const releaseTitles = releases.map((release) => release.title);
  const patternMatchResults = await matchPatternsBatch(releaseTitles, allPatterns);

  const results: SimulateReleaseResult[] = releases.map((release) => {
    const cacheKey = `${release.title}:${release.type}`;
    const parsed = parseResults.get(cacheKey) ?? null;
    const patternMatches = patternMatchResults?.get(release.title);
    const effectiveParsed = inferAnimeSourceFromFormats(parsed, release.title, allFormatsForPatterns, patternMatches);

    const profileScores: SimulateProfileScore[] = resolvedProfiles.map((profile) => {
      // Resolve the format definitions that belong exclusively to this profile.
      const profileFormats: CustomFormatWithConditions[] =
        profile.kind === 'pcd'
          ? pcdCustomFormats
          : [...(trashCustomFormatsByKeyBySource.get(profile.sourceId)?.values() ?? [])].sort((a, b) =>
              a.name.localeCompare(b.name)
            );

      // Evaluate conditions against the release for this profile's own formats.
      const cfMatches: SimulateCfMatch[] = profileFormats.map((customFormat) => {
        if (customFormat.conditions.length === 0) {
          return { name: customFormat.name, matches: false, conditions: [] };
        }

        const evaluation = effectiveParsed
          ? evaluateCustomFormat(customFormat.conditions, effectiveParsed, release.title, patternMatches)
          : evaluateCustomFormatWithoutParse(customFormat.conditions, release.title, patternMatches);
        return {
          name: customFormat.name,
          matches: evaluation.matches,
          conditions: evaluation.conditions,
        };
      });

      let totalScore = 0;
      const contributions: SimulateScoreContribution[] = [];

      for (const cfMatch of cfMatches) {
        if (!cfMatch.matches) {
          continue;
        }

        let score = 0;
        if (profile.kind === 'pcd') {
          const cfScoring = profile.scoreData.customFormats.find((customFormat) => customFormat.name === cfMatch.name);
          score = cfScoring?.scores[arrType] ?? 0;
        } else {
          const scoreByCfName = trashScoreMapsByRequestKey.get(profile.requestKey);
          const direct = scoreByCfName?.get(cfMatch.name.toLowerCase()) ?? null;
          if (direct !== null) {
            score = direct;
          } else {
            score = scoreByCfName?.get(normalizeCfKey(cfMatch.name)) ?? 0;
          }
        }

        if (score !== 0) {
          contributions.push({ cfName: cfMatch.name, score });
        }

        totalScore += score;
      }

      if (profile.kind === 'pcd') {
        return {
          profileName: profile.requestKey,
          totalScore,
          minimumScore: profile.scoreData.minimum_custom_format_score,
          upgradeUntilScore: profile.scoreData.upgrade_until_score,
          contributions,
        };
      }

      return {
        profileName: profile.requestKey,
        totalScore,
        minimumScore: profile.entity.min_format_score,
        upgradeUntilScore: profile.entity.cutoff_format_score,
        contributions,
      };
    });

    // Top-level cfMatches: emit the first profile's format matches for
    // backward-compatibility with clients that read this field directly.
    const firstProfile = resolvedProfiles[0];
    const firstProfileFormats: CustomFormatWithConditions[] =
      firstProfile?.kind === 'pcd'
        ? pcdCustomFormats
        : [
            ...(trashCustomFormatsByKeyBySource.get((firstProfile as ResolvedTrashProfile)?.sourceId)?.values() ?? []),
          ].sort((a, b) => a.name.localeCompare(b.name));
    const topLevelCfMatches: SimulateCfMatch[] = firstProfileFormats.map((customFormat) => {
      if (customFormat.conditions.length === 0) {
        return { name: customFormat.name, matches: false, conditions: [] };
      }
      const evaluation = effectiveParsed
        ? evaluateCustomFormat(customFormat.conditions, effectiveParsed, release.title, patternMatches)
        : evaluateCustomFormatWithoutParse(customFormat.conditions, release.title, patternMatches);
      return { name: customFormat.name, matches: evaluation.matches, conditions: evaluation.conditions };
    });

    return {
      id: release.id,
      title: release.title,
      parsed: effectiveParsed ? getParsedInfo(effectiveParsed) : null,
      cfMatches: topLevelCfMatches,
      profileScores,
    };
  });

  return json({
    parserAvailable: true,
    results,
  } satisfies SimulateScoreResponse);
};
