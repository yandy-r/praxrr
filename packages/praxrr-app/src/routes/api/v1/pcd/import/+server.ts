import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { ImportRollbackIncompleteError, importEntityWithRollback } from '#pcd/bundles/index.ts';
import { pcdManager, canWriteToBase, parseOperationLayer } from '#pcd/index.ts';
import { type EntityType, validatePortableMigrationMetadata } from '#shared/pcd/portable.ts';
import { BUNDLE_MAX_JSON_BYTES } from '#shared/pcd/bundle.ts';
import { validatePortableData } from '#pcd/entities/validate.ts';
import { logger } from '#logger/logger.ts';
import { handleBundleImport } from './bundleImport.ts';
import { deserializeEntity } from './deserializeEntity.ts';
import {
  IMPORT_FAILED_MESSAGE,
  IMPORT_ROLLBACK_INCOMPLETE_MESSAGE,
  VALID_ENTITY_TYPES,
  concatChunks,
  getErrorMessage,
  isValidationError,
  validateLidarrPayload,
} from './importHelpers.ts';

export { _deserializeDependencies } from './deserializeEntity.ts';

/**
 * Test seam (mirrors `_deserializeDependencies`): the single-entity write runs inside
 * `importEntityWithRollback`, which needs the app database for its `pcd_ops` snapshot. Route tests
 * that stub the deserializer without an app database replace it with a pass-through.
 */
export const _importDependencies = {
  importEntityWithRollback,
};

/**
 * POST /api/v1/pcd/import
 *
 * Import a portable PCD entity into a selected database and operation layer.
 *
 * Body (required):
 * - databaseId: target PCD database ID
 * - layer: 'base' or 'user'
 * - entityType: portable entity type
 * - data: portable entity payload
 * - migration: optional migration metadata
 *
 * Bundle import: a body containing a `bundle` key is handled by `handleBundleImport` instead
 * (`{ databaseId, layer, bundle, dryRun?, collisions? }`); the legacy path below is unchanged.
 */
export const POST: RequestHandler = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength !== null) {
      const declared = parseInt(contentLength, 10);
      if (Number.isFinite(declared) && declared > BUNDLE_MAX_JSON_BYTES) {
        return json({ error: `Bundle request exceeds the ${BUNDLE_MAX_JSON_BYTES} byte limit` }, { status: 400 });
      }
    }
    // Stream the body with a byte counter so an oversized payload is rejected without ever
    // being buffered, then decode only once it is known to fit.
    const reader = (request.body ?? new ReadableStream<Uint8Array>()).getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > BUNDLE_MAX_JSON_BYTES) {
        await reader.cancel().catch(() => {});
        return json({ error: `Bundle request exceeds the ${BUNDLE_MAX_JSON_BYTES} byte limit` }, { status: 400 });
      }
      chunks.push(value);
    }
    const text = new TextDecoder().decode(concatChunks(chunks, received));
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (typeof body === 'object' && body !== null && !Array.isArray(body) && Object.hasOwn(body, 'bundle')) {
    return handleBundleImport(body);
  }

  const { databaseId, layer, entityType, data, migration } = body;

  if (databaseId === undefined || !layer || !entityType || !data) {
    return json({ error: 'Missing required fields: databaseId, layer, entityType, data' }, { status: 400 });
  }

  if (migration !== undefined) {
    const migrationError = validatePortableMigrationMetadata(migration);
    if (migrationError) {
      return json({ error: migrationError }, { status: 400 });
    }
  }

  if (typeof databaseId !== 'number' || !Number.isInteger(databaseId)) {
    return json({ error: 'Invalid databaseId' }, { status: 400 });
  }

  const layerResult = parseOperationLayer(layer);
  if ('error' in layerResult) {
    return json({ error: layerResult.error }, { status: 400 });
  }
  const parsedLayer = layerResult.value;

  if (!VALID_ENTITY_TYPES.has(entityType as string)) {
    return json({ error: `Invalid entityType: ${entityType}` }, { status: 400 });
  }

  const typedEntityType = entityType as EntityType;

  if (parsedLayer === 'base' && !canWriteToBase(databaseId as number)) {
    return json({ error: 'Cannot write to base layer' }, { status: 403 });
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return json({ error: 'Invalid portable payload: data must be an object' }, { status: 400 });
  }

  const lidarrPayloadError = validateLidarrPayload(typedEntityType, data as Record<string, unknown>);
  if (lidarrPayloadError) {
    return json({ error: lidarrPayloadError }, { status: 400 });
  }

  const validationError = validatePortableData(typedEntityType, data as Record<string, unknown>);
  if (validationError) {
    return json({ error: validationError }, { status: 400 });
  }

  if (!pcdManager.getCache(databaseId as number)) {
    return json({ error: 'Database cache not available', code: 'import_failed' }, { status: 500 });
  }

  try {
    // A step that fails after the entity's first write rolls back every op the import created.
    // The cache is read under the lock: a write that finished while waiting swaps it.
    const result = await _importDependencies.importEntityWithRollback(databaseId as number, () => {
      const cache = pcdManager.getCache(databaseId as number);
      if (!cache) throw new Error('Database cache not available');
      return deserializeEntity({
        databaseId: databaseId as number,
        cache,
        layer: parsedLayer,
        entityType: typedEntityType,
        data: data as Record<string, unknown>,
      });
    });

    if (!result?.success) {
      const errorMessage = result?.error ?? 'Import failed';
      await logger.warn('Import route received non-successful deserialize write result', {
        source: 'PCDImport',
        meta: {
          databaseId: databaseId as number,
          layer: parsedLayer,
          entityType,
          error: errorMessage,
        },
      });
      if (isValidationError(errorMessage)) {
        return json({ error: errorMessage }, { status: 400 });
      }
      return json({ error: IMPORT_FAILED_MESSAGE, code: 'import_failed' }, { status: 500 });
    }

    return json({ success: true });
  } catch (err) {
    const message = getErrorMessage(err);
    await logger.error('Import route failed while writing portable entity', {
      source: 'PCDImport',
      meta: {
        databaseId: databaseId as number,
        layer: parsedLayer,
        entityType,
        error: message,
      },
    });
    // Checked before the validation heuristic: the cause may read like a validation error, but the
    // rollback left the database disabled or hybrid, so the client must be told to check its state.
    if (err instanceof ImportRollbackIncompleteError) {
      return json(
        { error: IMPORT_ROLLBACK_INCOMPLETE_MESSAGE, code: 'import_failed', rollback: 'incomplete' },
        { status: 500 }
      );
    }
    if (isValidationError(err)) {
      return json({ error: message }, { status: 400 });
    }
    return json({ error: IMPORT_FAILED_MESSAGE, code: 'import_failed' }, { status: 500 });
  }
};
