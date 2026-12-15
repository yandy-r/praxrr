import { error, fail } from '@sveltejs/kit';
import type { ServerLoad, Actions } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import { canWriteToBase, parseOperationLayer } from '#pcd/index.ts';
import * as customFormatQueries from '#pcd/entities/customFormats/index.ts';
import type { ConditionResult, ParsedInfo } from '#shared/pcd/display.ts';
import { parse, isParserHealthy, matchPatternsBatch } from '#lib/server/utils/arr/parser/client.ts';
import type { MediaType } from '#lib/server/utils/arr/parser/types.ts';
import { internalActionFailure } from '#http/actionFailure.ts';

export type TestResult = 'pass' | 'fail' | 'unknown';

export interface TestWithResult {
  custom_format_name: string;
  title: string;
  type: string;
  should_match: boolean;
  description: string | null;
  /** Whether the format actually matched */
  actual_match: boolean | null;
  /** Test result: pass if actual matches expected, fail if not, unknown if parser unavailable */
  result: TestResult;
  /** Parsed info from the title */
  parsed: ParsedInfo | null;
  /** Condition evaluation results */
  conditions: ConditionResult[];
}

export const load: ServerLoad = async ({ params }) => {
  const { databaseId, id } = params;

  if (!databaseId || !id) {
    throw error(400, 'Missing required parameters');
  }

  const currentDatabaseId = parseInt(databaseId, 10);
  if (isNaN(currentDatabaseId)) {
    throw error(400, 'Invalid database ID');
  }

  const formatId = parseInt(id, 10);
  if (isNaN(formatId)) {
    throw error(400, 'Invalid format ID');
  }

  const currentDatabase = pcdManager.getById(currentDatabaseId);
  if (!currentDatabase) {
    throw error(404, 'Database not found');
  }

  const cache = pcdManager.getCache(currentDatabaseId);
  if (!cache) {
    throw error(500, 'Database cache not available');
  }

  const format = await customFormatQueries.getById(cache, formatId);
  if (!format) {
    throw error(404, 'Custom format not found');
  }

  const tests = await customFormatQueries.listTests(cache, format.name);

  const parserAvailable = await isParserHealthy();

  // If no parser or no tests, return early
  if (!parserAvailable || tests.length === 0) {
    const testsWithResults: TestWithResult[] = tests.map((test) => ({
      ...test,
      actual_match: null,
      result: 'unknown' as TestResult,
      parsed: null,
      conditions: [],
    }));

    return {
      currentDatabase,
      format,
      tests: testsWithResults,
      parserAvailable,
      canWriteToBase: canWriteToBase(currentDatabaseId),
    };
  }

  const conditions = await customFormatQueries.getConditionsForEvaluation(cache, format.name);
  const patterns = customFormatQueries.extractAllPatterns([{ name: format.name, conditions }]);
  const patternMatchResults = await matchPatternsBatch(
    tests.map((test) => test.title),
    patterns
  );

  const testsWithResults: TestWithResult[] = await Promise.all(
    tests.map(async (test) => {
      try {
        const parsedResult = await parse(test.title, test.type as MediaType);

        const parsed = customFormatQueries.getParsedInfo(parsedResult);

        const patternMatches = patternMatchResults?.get(test.title);
        const evaluation = customFormatQueries.evaluateCustomFormat(
          conditions,
          parsedResult,
          test.title,
          patternMatches
        );

        // Determine if test passes (actual matches expected)
        const actual_match = evaluation.matches;
        const result: TestResult = actual_match === test.should_match ? 'pass' : 'fail';

        return {
          ...test,
          actual_match,
          result,
          parsed,
          conditions: evaluation.conditions,
        };
      } catch (e) {
        console.error(`Failed to evaluate test "${test.title}":`, e);
        return {
          ...test,
          actual_match: null,
          result: 'unknown' as TestResult,
          parsed: null,
          conditions: [],
        };
      }
    })
  );

  return {
    currentDatabase,
    format,
    tests: testsWithResults,
    parserAvailable,
    canWriteToBase: canWriteToBase(currentDatabaseId),
  };
};

export const actions: Actions = {
  delete: async ({ request, params }) => {
    const { databaseId, id } = params;

    if (!databaseId || !id) {
      return fail(400, { error: 'Missing required parameters' });
    }

    const currentDatabaseId = parseInt(databaseId, 10);
    if (isNaN(currentDatabaseId)) {
      return fail(400, { error: 'Invalid database ID' });
    }
    if (!canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Entity tests are read-only for this database' });
    }

    const cache = pcdManager.getCache(currentDatabaseId);
    if (!cache) {
      return fail(500, { error: 'Database cache not available' });
    }

    const formData = await request.formData();
    const formatName = formData.get('formatName') as string;
    const testTitle = formData.get('testTitle') as string;
    const testType = formData.get('testType') as string;
    const layerResult = parseOperationLayer(formData.get('layer'));
    if ('error' in layerResult) {
      return fail(400, { error: layerResult.error });
    }
    const layer = layerResult.value;

    if (!formatName) {
      return fail(400, { error: 'Format name is required' });
    }

    if (!testTitle || !testType) {
      return fail(400, { error: 'Test title and type are required' });
    }

    const current = await customFormatQueries.getTest(cache, formatName, testTitle, testType);
    if (!current) {
      return fail(404, { error: 'Test not found' });
    }

    if (layer === 'base' && !canWriteToBase(currentDatabaseId)) {
      return fail(403, { error: 'Cannot write to base layer without personal access token' });
    }

    const result = await customFormatQueries.deleteTest({
      databaseId: currentDatabaseId,
      layer,
      formatName,
      current,
    });

    if (!result.success) {
      return internalActionFailure(result.error, {
        message: 'Failed to delete test',
        source: 'custom-formats/[databaseId]/[id]/testing',
      });
    }

    return { success: true };
  },
};
