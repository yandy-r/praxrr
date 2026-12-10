import { json } from '@sveltejs/kit';
import {
  BundleImportFailedError,
  BundleInvalidError,
  BundlePlanMismatchError,
  importBundle,
  pcdManager,
  canWriteToBase,
  parseOperationLayer,
} from '#pcd/index.ts';
import { validateBundle, validateCollisionOptions } from '#shared/pcd/bundle.ts';
import { logger } from '#logger/logger.ts';
import {
  BUNDLE_IMPORT_FAILED_MESSAGE,
  BUNDLE_IMPORT_INCOMPLETE_MESSAGE,
  BUNDLE_IMPORT_ROLLED_BACK_MESSAGE,
  getErrorMessage,
  isValidationError,
  redactFailedBundleReport,
} from './importHelpers.ts';

/**
 * Bundle import: validates the request, then delegates to `importBundle`.
 * - 200: report (dry run, or a successful apply)
 * - 400: invalid request / caps / unresolved references / entities failing preflight (report attached)
 * - 403: base layer not writable
 * - 500: mid-apply failure (report attached; `rolledBack` is true only when the restore and recompile succeeded)
 */
export async function handleBundleImport(body: Record<string, unknown>): Promise<Response> {
  const { databaseId, layer, bundle, dryRun, collisions, expectedPlanDigest } = body;

  if (databaseId === undefined || !layer) {
    return json({ error: 'Missing required fields: databaseId, layer, bundle' }, { status: 400 });
  }
  if (typeof databaseId !== 'number' || !Number.isInteger(databaseId)) {
    return json({ error: 'Invalid databaseId' }, { status: 400 });
  }

  const layerResult = parseOperationLayer(layer);
  if ('error' in layerResult) {
    return json({ error: layerResult.error }, { status: 400 });
  }
  const parsedLayer = layerResult.value;

  if (parsedLayer === 'base' && !canWriteToBase(databaseId)) {
    return json({ error: 'Cannot write to base layer' }, { status: 403 });
  }

  if (dryRun !== undefined && typeof dryRun !== 'boolean') {
    return json({ error: 'dryRun must be a boolean' }, { status: 400 });
  }
  if (expectedPlanDigest !== undefined && typeof expectedPlanDigest !== 'string') {
    return json({ error: 'expectedPlanDigest must be a string' }, { status: 400 });
  }

  const bundleResult = validateBundle(bundle);
  if ('error' in bundleResult) {
    return json({ error: bundleResult.error }, { status: 400 });
  }

  const collisionResult = validateCollisionOptions(collisions);
  if ('error' in collisionResult) {
    return json({ error: collisionResult.error }, { status: 400 });
  }

  if (!pcdManager.getCache(databaseId)) {
    return json({ error: 'Database cache not available', code: 'import_failed' }, { status: 500 });
  }

  const isDryRun = dryRun === true;
  try {
    const report = await importBundle({
      databaseId,
      layer: parsedLayer,
      bundle: bundleResult.bundle,
      dryRun: isDryRun,
      collisions: collisionResult.options,
      expectedPlanDigest: expectedPlanDigest as string | undefined,
    });

    if (!isDryRun && !report.applied) {
      const error =
        report.missingReferences.length > 0
          ? 'Bundle references entities that exist neither in the bundle nor in the target database'
          : 'Bundle import failed validation; nothing was written';
      return json({ error, report, missingReferences: report.missingReferences }, { status: 400 });
    }

    return json(report);
  } catch (err) {
    if (err instanceof BundleImportFailedError) {
      await logger.error('Bundle import failed and was rolled back', {
        source: 'PCDImport',
        meta: { databaseId, layer: parsedLayer, error: err.message },
      });
      return json(
        {
          error: err.report.rolledBack === true ? BUNDLE_IMPORT_ROLLED_BACK_MESSAGE : BUNDLE_IMPORT_INCOMPLETE_MESSAGE,
          code: 'bundle_import_failed',
          report: redactFailedBundleReport(err.report),
          rolledBack: err.report.rolledBack === true,
        },
        { status: 500 }
      );
    }
    if (err instanceof BundlePlanMismatchError) {
      return json({ error: err.message, report: err.report }, { status: 409 });
    }
    if (err instanceof BundleInvalidError) {
      return json({ error: err.message }, { status: 400 });
    }
    const message = getErrorMessage(err);
    await logger.error('Bundle import failed', {
      source: 'PCDImport',
      meta: { databaseId, layer: parsedLayer, error: message },
    });
    if (isValidationError(err)) {
      return json({ error: message }, { status: 400 });
    }
    return json({ error: BUNDLE_IMPORT_FAILED_MESSAGE, code: 'bundle_import_failed' }, { status: 500 });
  }
}
