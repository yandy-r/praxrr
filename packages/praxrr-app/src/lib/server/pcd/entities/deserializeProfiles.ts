/**
 * Entity Deserialization: custom formats and quality profiles (multi-step writes with reference
 * pre-checks).
 */

import type { WriteResult } from '#pcd/index.ts';
import type { PortableCustomFormat, PortableQualityProfile } from '#shared/pcd/portable.ts';
import * as cfQueries from './customFormats/index.ts';
import * as qpQueries from './qualityProfiles/index.ts';
import type { ConditionData } from '#shared/pcd/display.ts';
import { logger } from '#logger/logger.ts';
import type { DeserializeOptions } from './deserializeTypes.ts';
import {
  assertReferencesExist,
  conditionLanguageNames,
  conditionRegexNames,
  requireFreshCache,
  skippedReferences,
} from './deserializeReferences.ts';

export async function deserializeCustomFormat(options: DeserializeOptions<PortableCustomFormat>): Promise<WriteResult> {
  const { databaseId, cache, layer } = options;

  // 0. Refuse before any write when a condition references an entity the database lacks: the
  // condition steps run after the format is created, so a late FK failure would leave it partial.
  const droppedRegexes = skippedReferences(
    options.skippedNames?.regular_expressions,
    options.portable.conditions.flatMap(conditionRegexNames)
  );
  const referencesDropped = (condition: ConditionData) =>
    conditionRegexNames(condition).some((name) => droppedRegexes.has(name));
  const portable: PortableCustomFormat = {
    ...options.portable,
    conditions: options.portable.conditions.filter((condition) => !referencesDropped(condition)),
  };
  if (droppedRegexes.size > 0) {
    await logger[options.dropLogLevel ?? 'warn']('Dropping custom format conditions on skipped regular expressions', {
      source: 'PCDImporter',
      meta: {
        databaseId,
        entity: portable.name,
        regularExpressions: [...droppedRegexes],
        droppedConditions: options.portable.conditions.filter(referencesDropped).map((condition) => condition.name),
      },
    });
  }
  await assertReferencesExist(cache, 'custom format', portable.name, [
    {
      label: 'regular expression',
      table: 'regular_expressions',
      names: portable.conditions.flatMap(conditionRegexNames),
    },
    { label: 'language', table: 'languages', names: portable.conditions.flatMap(conditionLanguageNames) },
  ]);

  // 1. Create the format
  const createResult = await cfQueries.create({
    databaseId,
    cache,
    layer,
    input: {
      name: portable.name,
      description: portable.description,
      includeInRename: portable.includeInRename,
      tags: portable.tags,
    },
  });
  if (!createResult.success) return createResult;

  // 2. Add conditions (empty originalConditions = all new)
  if (portable.conditions.length > 0) {
    const conditionsResult = await cfQueries.updateConditions({
      databaseId,
      cache: requireFreshCache(databaseId),
      layer,
      formatName: portable.name,
      originalConditions: [],
      conditions: portable.conditions,
    });
    if (!conditionsResult.success) return conditionsResult;
  }

  // 3. Add tests
  for (const test of portable.tests) {
    const testResult = await cfQueries.createTest({
      databaseId,
      layer,
      formatName: portable.name,
      input: {
        title: test.title,
        type: test.type,
        should_match: test.shouldMatch,
        description: test.description,
      },
    });
    if (!testResult.success) return testResult;
  }

  return createResult;
}

export async function deserializeQualityProfile(
  options: DeserializeOptions<PortableQualityProfile>
): Promise<WriteResult> {
  const { databaseId, cache, layer } = options;

  // 0. Refuse before any write when the profile references an entity the database lacks: the
  // qualities and scoring steps run after the profile is created, so a late FK failure would
  // leave a profile with default qualities and no scores.
  const droppedFormats = skippedReferences(
    options.skippedNames?.custom_formats,
    options.portable.customFormatScores.map((score) => score.customFormatName)
  );
  const portable: PortableQualityProfile = {
    ...options.portable,
    customFormatScores: options.portable.customFormatScores.filter(
      (score) => !droppedFormats.has(score.customFormatName)
    ),
  };
  if (droppedFormats.size > 0) {
    await logger[options.dropLogLevel ?? 'warn']('Dropping quality profile scores for skipped custom formats', {
      source: 'PCDImporter',
      meta: {
        databaseId,
        entity: portable.name,
        customFormats: [...droppedFormats],
        droppedScores: options.portable.customFormatScores
          .filter((score) => droppedFormats.has(score.customFormatName))
          .map((score) => `${score.customFormatName}:${score.arrType}`),
      },
    });
  }
  await assertReferencesExist(cache, 'quality profile', portable.name, [
    {
      label: 'custom format',
      table: 'custom_formats',
      names: portable.customFormatScores.map((score) => score.customFormatName),
    },
    {
      label: 'quality',
      table: 'qualities',
      names: portable.orderedItems.flatMap((item) =>
        item.type === 'quality' ? [item.name] : (item.members ?? []).map((member) => member.name)
      ),
    },
    {
      label: 'language',
      table: 'languages',
      names: portable.language === null ? [] : [portable.language],
    },
  ]);

  // 1. Create the profile (sets up default qualities)
  const createResult = await qpQueries.create({
    databaseId,
    cache,
    layer,
    input: {
      name: portable.name,
      description: portable.description,
      tags: portable.tags,
      language: portable.language,
    },
  });
  if (!createResult.success) return createResult;

  // 2. Update qualities to match portable
  const qualitiesResult = await qpQueries.updateQualities({
    databaseId,
    cache: requireFreshCache(databaseId),
    layer,
    profileName: portable.name,
    input: { orderedItems: portable.orderedItems },
  });
  if (!qualitiesResult.success) return qualitiesResult;

  // 3. Update scoring
  const scoringResult = await qpQueries.updateScoring({
    databaseId,
    cache: requireFreshCache(databaseId),
    layer,
    profileName: portable.name,
    input: {
      minimumScore: portable.minimumScore,
      upgradeUntilScore: portable.upgradeUntilScore,
      upgradeScoreIncrement: portable.upgradeScoreIncrement,
      customFormatScores: portable.customFormatScores,
    },
  });
  if (!scoringResult.success) return scoringResult;

  return createResult;
}
