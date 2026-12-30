/**
 * PCD Public API
 * Re-exports for external consumers
 */

export { pcdManager } from './core/manager.ts';
export { ReenableError } from './core/reenable.ts';

export { PCDCache } from './database/cache.ts';
export { getCache, getCachedDatabaseIds } from './database/registry.ts';
export { compile, invalidate } from './database/compiler.ts';

import { writeOperation as persistOperation, canWriteToBase, withDeferredCompile } from './ops/writer.ts';
import { currentWriterApply } from './bundles/writerRedirect.ts';
import type { WriteOptions, WriteResult } from './core/types.ts';

export { canWriteToBase, withDeferredCompile };
export { parseOperationLayer } from './utils/operationLayer.ts';

/**
 * Persist an operation. Identical to `ops/writer.ts#writeOperation` unless a bundle-import writer
 * scope redirects it to an ephemeral sandbox (see `bundles/writerRedirect.ts`).
 */
export async function writeOperation(options: WriteOptions): Promise<WriteResult> {
  const apply = currentWriterApply();
  return apply ? apply(options) : persistOperation(options);
}

export { readManifest, validateManifest, writeManifest, readReadme, writeReadme } from './manifest/manifest.ts';
export type { Manifest } from './manifest/manifest.ts';

export { syncDependencies } from './git/dependencies.ts';

export type { OperationLayer, OperationMetadata, WriteOptions, WriteResult } from './core/types.ts';

export { snapshotService } from './snapshots/service.ts';
export type { SnapshotType } from './snapshots/types.ts';

export { ValidationError, ManifestValidationError } from './core/errors.ts';

export {
  ARR_AGNOSTIC_READERS,
  PER_ARR_READERS,
  isReaderNotFoundMessage,
  isResolvedConfigValidationError,
  isResolvedEntityNotFoundError,
  listResolvedEntityNames,
  readResolvedEntity,
} from './resolved/readers.ts';
export type { ResolvedEntityPayload, ResolvedEntityType } from './resolved/types.ts';
export { computeLiveDiff } from './resolved/liveDiff.ts';
export { COMPARE_MAX_INSTANCES, isInstanceCountWithinCap, registerCompareAttempt } from './resolved/limits.ts';
export { ResolvedConfigDatabaseNotFoundError, withBaseOnlyCache } from './resolved/layers.ts';
export {
  buildPendingConflictIndex,
  computeUserOverrides,
  readEntityOrNull,
  resolveLayerState,
} from './resolved/layerDiff.ts';
export { resolveEntityLineage } from './resolved/lineage/engine.ts';
export { compareAcrossInstances } from './resolved/compare.ts';
export type {
  CompareAcrossInstancesInput,
  CompareAcrossInstancesResult,
  CompareInstanceResult,
} from './resolved/compare.ts';

export {
  buildLocallyModifiedLookup,
  getEditPageOverride,
  isOverrideRevertError,
  listOverrides,
  revertEntityOverrides,
  undoLastAction,
} from './overrides/index.ts';
export type { LastAction, OverrideEntity, OverridesSnapshot } from './overrides/index.ts';

export { buildDependencyGraph, getImpact } from './graph/resolver.ts';
export { getCustomFormatDependentScores, getRegularExpressionDependentConditions } from './graph/references.ts';
export {
  isGraphDatabaseNotFoundError,
  isGraphNodeNotFoundError,
  isGraphValidationError,
  isNodeKind,
} from './graph/types.ts';
export type { GraphArrType, ImpactDirection, NodeKind } from './graph/types.ts';

export {
  BundleExportLimitError,
  BundleImportFailedError,
  BundleInvalidError,
  BundlePlanMismatchError,
  exportBundle,
  importBundle,
} from './bundles/index.ts';
