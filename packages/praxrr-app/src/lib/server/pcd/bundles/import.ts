/**
 * Bundle import: atomic multi-entity import with dry run and collision policies.
 *
 * Flow (all under the per-database override lock):
 *  1. `planBundle` resolves, per entity, create / skip / rename / overwrite against the live cache,
 *     applies rename propagation to referencing payloads and computes unresolved references.
 *  2. Dry run: the plan is executed against an ephemeral writable cache. Entity writers run
 *     unchanged but their `writeOperation` calls are redirected into the sandbox (see
 *     `writerRedirect.ts`), so nothing reaches `pcd_ops` / `pcd_op_history` and the live cache is
 *     untouched.
 *  3. Real apply: a sandbox preflight must be error-free, then the plan is executed live inside an
 *     op-creation recorder. Any failure restores the pre-import `pcd_ops` snapshot (including prior
 *     user ops superseded by overwrites), deletes every op/history row the import created, and
 *     rebuilds the cache (compensating rollback; the async cache compile forbids one SQLite
 *     transaction).
 */

import { withOpCreationRecorder, type CreatedOpRecord } from '#db/opCreationRecorder.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { withDatabaseOverrideLock } from '../conflicts/override.ts';
import { BaseReplayCache } from '../database/baseReplayCache.ts';
import { PCDCache } from '../database/cache.ts';
import { compile, withAutoOverrideSuppressed } from '../database/compiler.ts';
import { getCache, withScopedCache } from '../database/registry.ts';
import { withNewUserOpAction } from '../ops/actionContext.ts';
import { withDeferredBaseCompile, withDeferredCompile } from '../ops/writer.ts';
import type { OperationLayer, WriteOptions, WriteResult } from '../core/types.ts';
import { compiledQueryToSql } from '../utils/sql.ts';
import {
  bundleEntityKey,
  validateBundle,
  type BundleCollisionOptions,
  type PcdBundle,
  type PcdBundleMissingRef,
} from '#shared/pcd/bundle.ts';
import type { EntityType } from '#shared/pcd/portable.ts';
import { createHash } from 'node:crypto';
import { withWriterScope } from './writerRedirect.ts';
import {
  ENTITY_TABLES,
  planBundle,
  readExistingNames,
  validateBundleEntries,
  type BundleOutcomeAction,
  type BundlePlan,
  type PlannedEntity,
} from './importPlan.ts';
import { executeEntity } from './importEntityWrite.ts';
import { describeIncompleteRollback, rollbackLiveImport, SOURCE } from './importRollback.ts';

export {
  planBundle,
  validateBundleEntries,
  type BundleOutcomeAction,
  type ImportedBundleEntity,
} from './importPlan.ts';
export {
  ImportRollbackIncompleteError,
  importEntityWithRollback,
  type BundleRollbackResult,
} from './importRollback.ts';

const ALL_LAYERS = new Set<'schema' | 'base' | 'tweaks' | 'user'>(['schema', 'base', 'tweaks', 'user']);

export interface BundleEntityOutcome {
  entityType: EntityType;
  /** Name as it appears in the bundle. */
  name: string;
  /** Name the entity has (or would have) in the target database. */
  finalName: string;
  action: BundleOutcomeAction;
  error?: string;
}

export interface BundleImportError {
  entityType: EntityType;
  name: string;
  error: string;
}

export interface BundleImportReport {
  /** Hash over the ordered plan outcomes plus the pre-import `pcd_ops` target state. */
  planDigest: string;
  dryRun: boolean;
  /** True only when a non-dry-run import wrote its operations. */
  applied: boolean;
  rolledBack?: boolean;
  outcomes: BundleEntityOutcome[];
  missingReferences: PcdBundleMissingRef[];
  errors: BundleImportError[];
}

export interface BundleImportOptions {
  databaseId: number;
  /**
   * Reject the import with a plan mismatch when the plan computed from the current database
   * state does not match this digest (e.g. another write landed after the dry run).
   */
  expectedPlanDigest?: string;
  layer: OperationLayer;
  bundle: PcdBundle;
  dryRun: boolean;
  collisions: BundleCollisionOptions;
}

/** A bundle entry failed portable-payload validation (route maps to 400). */
export class BundleInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BundleInvalidError';
  }
}

/** The plan changed since the dry run the caller based `expectedPlanDigest` on (route maps to 409). */
export class BundlePlanMismatchError extends Error {
  readonly report: BundleImportReport;
  constructor(report: BundleImportReport) {
    super('The import plan no longer matches the database; run a new dry run');
    this.name = 'BundlePlanMismatchError';
    this.report = report;
  }
}

/** A failure mid-apply; every write was rolled back. Carries the report to return. */
export class BundleImportFailedError extends Error {
  readonly report: BundleImportReport;
  constructor(message: string, report: BundleImportReport, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'BundleImportFailedError';
    this.report = report;
  }
}

/**
 * Deterministic digest of the layer, the ordered plan outcomes and the target state they were
 * computed from (each op's id, state and content hash). A changed digest means the dry-run
 * preview no longer reflects the database.
 */
function computeBundlePlanDigest(
  plan: BundlePlan,
  snapshot: ReadonlyArray<PcdOp>,
  databaseId: number,
  layer: OperationLayer
): string {
  const outcomes = planOutcomes(plan).map((outcome) =>
    [outcome.entityType, outcome.name.toLowerCase(), outcome.finalName, outcome.action].join(' ')
  );
  const ops = snapshot
    .filter((op) => op.database_id === databaseId)
    .map((op) => [op.id, op.state, op.content_hash].join(':'))
    .sort();
  return createHash('sha256')
    .update(JSON.stringify([layer, outcomes, ops]))
    .digest('hex')
    .slice(0, 16);
}

function planOutcomes(plan: BundlePlan): BundleEntityOutcome[] {
  return plan.entities.map((entity) => ({
    entityType: entity.entityType,
    name: entity.name,
    finalName: entity.finalName,
    action: entity.action,
  }));
}

/**
 * Precheck that the deferred-apply SQL updates are visible in the live cache. When deferring the
 * full recompile, `writeOperation` execs each op's SQL directly on the live cache (the writer's
 * fast path), so a later entity reads the earlier ones without a recompile. Fail loudly when the
 * cache does not reflect an entity's rows.
 */
function assertCacheReflected(databaseId: number, plan: BundlePlan, justApplied: PlannedEntity): void {
  if (plan.entities.length === 0) return;
  const cache = getCache(databaseId);
  if (!cache) throw new Error('Database cache not available');
  // A cheap probe: the just-applied entity must be visible by name.
  const table = ENTITY_TABLES[justApplied.entityType];
  const rows = cache.query<{ name: string }>(
    `SELECT name FROM ${table} WHERE lower(name) = lower(?)`,
    justApplied.finalName
  );
  if (rows.length === 0) {
    throw new Error(
      `${justApplied.entityType} "${justApplied.finalName}" is not visible in the live cache after deferred apply`
    );
  }
}

/**
 * Execute the plan against an ephemeral writable cache. Each entity runs in its own SAVEPOINT so a
 * failing entity leaves no partial writes behind. Entities with unresolved references or `skip`
 * are not executed. Returns per-entity errors.
 */
async function runPlanInSandbox(
  databaseId: number,
  layer: OperationLayer,
  plan: BundlePlan
): Promise<BundleImportError[]> {
  const instance = databaseInstancesQueries.getById(databaseId);
  if (!instance) throw new Error(`Database ${databaseId} not found`);

  const sandbox = new PCDCache(instance.local_path, databaseId);
  const errors: BundleImportError[] = [];
  try {
    await sandbox.buildReadOnly({ layers: ALL_LAYERS });
    const raw = sandbox.getRawDb();
    if (!raw) throw new Error('Bundle import sandbox database is unavailable');

    const apply = (options: WriteOptions): Promise<WriteResult> => {
      try {
        raw.exec(`${options.queries.map(compiledQueryToSql).join(';\n\n')};`);
        return Promise.resolve({ success: true });
      } catch (error) {
        return Promise.resolve({ success: false, error: `Validation failed: ${String(error)}` });
      }
    };

    await withScopedCache(databaseId, sandbox, async () => {
      for (const [index, planned] of plan.entities.entries()) {
        if (planned.action === 'skip' || planned.hasMissingRefs) continue;
        // One savepoint per entity: a failing multi-write entity (e.g. a CF whose second op
        // fails) leaves the sandbox exactly as it was before the entity started, so later
        // entities — and the report — never see its partial rows.
        const savepoint = `bundle_sp_${index}`;
        raw.exec(`SAVEPOINT ${savepoint}`);
        try {
          await withWriterScope(apply, () => executeEntity(databaseId, layer, planned));
          raw.exec(`RELEASE ${savepoint}`);
        } catch (error) {
          raw.exec(`ROLLBACK TO ${savepoint}`);
          raw.exec(`RELEASE ${savepoint}`);
          errors.push({
            entityType: planned.entityType,
            name: planned.name,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    });
  } finally {
    sandbox.close();
  }
  return errors;
}

function withErrors(outcomes: BundleEntityOutcome[], errors: readonly BundleImportError[]): BundleEntityOutcome[] {
  const byKey = new Map(errors.map((error) => [bundleEntityKey(error.entityType, error.name), error]));
  return outcomes.map((outcome) => {
    const error = byKey.get(bundleEntityKey(outcome.entityType, outcome.name));
    return error ? { ...outcome, action: 'error' as const, error: error.error } : outcome;
  });
}

/**
 * Test seam (mirrors `_serializeDependencies` / `_deserializeDependencies` in the pcd routes):
 * `afterLiveEntity` runs after each live-applied entity so tests can inject a mid-bundle failure.
 */
export const _bundleImportDependencies: {
  afterLiveEntity?: (index: number, planned: { entityType: EntityType; name: string }) => void | Promise<void>;
} = {};

/**
 * Import a bundle. Dry runs and failed preflights return a report (`applied: false`); a real
 * apply returns `applied: true` on success, or throws `BundleImportFailedError` after a full
 * rollback. Callers must validate the bundle (`validateBundle`) and the caller's layer permission
 * first; payload shapes are re-validated here.
 */
export function importBundle(options: BundleImportOptions): Promise<BundleImportReport> {
  const validated = validateBundle(options.bundle);
  if ('error' in validated) throw new BundleInvalidError(validated.error);
  const entryError = validateBundleEntries(validated.bundle);
  if (entryError) throw new BundleInvalidError(entryError);

  return withDatabaseOverrideLock(options.databaseId, () =>
    importBundleLocked({ ...options, bundle: validated.bundle })
  );
}

async function importBundleLocked(options: BundleImportOptions): Promise<BundleImportReport> {
  const { databaseId, layer, bundle, dryRun, collisions } = options;

  const liveCache = getCache(databaseId);
  if (!liveCache) throw new Error('Database cache not available');

  const snapshot = pcdOpsQueries.listByDatabase(databaseId);
  const plan = planBundle(liveCache, bundle, collisions);
  const instance = databaseInstancesQueries.getById(databaseId);
  if (!instance) throw new Error(`Database ${databaseId} not found`);
  const planDigest = computeBundlePlanDigest(plan, snapshot, databaseId, layer);
  const baseReport: BundleImportReport = {
    planDigest,
    dryRun,
    applied: false,
    outcomes: planOutcomes(plan),
    missingReferences: plan.missingReferences,
    errors: [],
  };

  if (options.expectedPlanDigest !== undefined && options.expectedPlanDigest !== planDigest) {
    throw new BundlePlanMismatchError(baseReport);
  }

  if (!dryRun && plan.missingReferences.length > 0) {
    return baseReport;
  }

  // Dry run and real-apply preflight share the sandbox execution.
  const sandboxErrors = await runPlanInSandbox(databaseId, layer, plan);
  const reportWithSandbox: BundleImportReport = {
    ...baseReport,
    outcomes: withErrors(baseReport.outcomes, sandboxErrors),
    errors: sandboxErrors,
  };
  if (dryRun || sandboxErrors.length > 0) {
    return reportWithSandbox;
  }

  return applyPlanLive(databaseId, layer, plan, baseReport, snapshot, instance);
}

async function applyPlanLive(
  databaseId: number,
  layer: OperationLayer,
  plan: BundlePlan,
  baseReport: BundleImportReport,
  snapshot: ReadonlyArray<PcdOp>,
  instance: { local_path: string; enabled: number }
): Promise<BundleImportReport> {
  const wasEnabled = instance.enabled === 1;
  const created: CreatedOpRecord = { opIds: [], historyIds: [], updatedOpIds: [] };
  let current: PlannedEntity | null = null;

  try {
    // Defer the per-write compile. User ops replay last, so they apply on top of the live cache;
    // base drafts replay before tweaks and user ops, so they go through a scoped replay cache.
    const runPlan = () =>
      withOpCreationRecorder(created, () =>
        withNewUserOpAction(async () => {
          for (const [index, planned] of plan.entities.entries()) {
            if (planned.action === 'skip') continue;
            current = planned;
            await executeEntity(databaseId, layer, planned);
            await _bundleImportDependencies.afterLiveEntity?.(index, planned);
            // Cache-state precheck: the deferred-apply SQL exec updates the live cache, so the
            // next entity's deserializer sees this entity's rows.
            assertCacheReflected(databaseId, plan, planned);
          }
        })
      );
    await withAutoOverrideSuppressed(databaseId, () =>
      layer === 'user'
        ? withDeferredCompile(runPlan)
        : withDeferredBaseCompile(databaseId, new BaseReplayCache(instance.local_path, databaseId), runPlan)
    );
  } catch (error) {
    const failed = current as PlannedEntity | null;
    const cause = error instanceof Error ? error.message : String(error);
    await logger.error('Bundle import failed; rolling back', {
      source: SOURCE,
      meta: {
        databaseId,
        entityType: failed?.entityType,
        name: failed?.name,
        error: cause,
        createdOps: created.opIds.length,
      },
    });
    const rollback = await rollbackLiveImport(databaseId, instance.local_path, snapshot, created, wasEnabled);
    const rolledBack = rollback.restored && rollback.recompiled && !rollback.cleanupFailed;

    const errors: BundleImportError[] = failed
      ? [{ entityType: failed.entityType, name: failed.name, error: cause }]
      : [];
    throw new BundleImportFailedError(
      rolledBack ? cause : `${cause} — ${describeIncompleteRollback(rollback)}`,
      {
        ...baseReport,
        applied: false,
        rolledBack,
        outcomes: withErrors(baseReport.outcomes, errors),
        errors,
      },
      { cause: error }
    );
  }

  // One final compile outside the auto-override suppression so remaining pre-existing conflicts
  // resolve normally. The writes above ran with it suppressed; this one does not. A failure to
  // compile — or any entity missing from the rebuilt cache — means the ops the import persisted do
  // not hold together, so roll back the whole import and surface the real rollback outcome.
  let finalCache: PCDCache | undefined;
  let compileFailed = false;
  let compileFailureMessage = '';
  let verifyErrors: BundleImportError[] = [];
  try {
    // Record the final compile's own history (and any auto-override ops it triggers) so a rollback
    // removes them along with the import's writes.
    await withOpCreationRecorder(created, () => compile(instance.local_path, databaseId));
    finalCache = getCache(databaseId);
    const namesByType = new Map<EntityType, Map<string, string>>();
    const missingAfter = finalCache
      ? plan.imported.filter((imported) => {
          let names = namesByType.get(imported.entityType);
          if (!names) {
            names = readExistingNames(finalCache as PCDCache, imported.entityType);
            namesByType.set(imported.entityType, names);
          }
          return names.get(imported.name.toLowerCase()) === undefined;
        })
      : plan.imported;
    verifyErrors = missingAfter.map((imported) => ({ ...imported, error: 'Entity missing after import' }));
  } catch (compileError) {
    // Tracked separately: even an all-skip apply (no imported entity to blame) must roll back and
    // throw instead of reporting applied.
    compileFailed = true;
    compileFailureMessage = String(compileError);
  }

  if (compileFailed || verifyErrors.length > 0) {
    await logger.error('Bundle import failed final compile/verify; rolling back', {
      source: SOURCE,
      meta: { databaseId, createdOps: created.opIds.length, verifyErrors: verifyErrors.length },
    });
    const rollback = await rollbackLiveImport(databaseId, instance.local_path, snapshot, created, wasEnabled);
    const rolledBack = rollback.restored && rollback.recompiled && !rollback.cleanupFailed;
    throw new BundleImportFailedError(
      rolledBack
        ? `Bundle import failed final compile/verify: ${compileFailed ? compileFailureMessage : verifyErrors[0].error}`
        : `Bundle import failed final compile/verify (${compileFailed ? compileFailureMessage : verifyErrors[0].error}) — ${describeIncompleteRollback(rollback)}`,
      {
        ...baseReport,
        applied: false,
        rolledBack,
        outcomes: withErrors(baseReport.outcomes, verifyErrors),
        errors: verifyErrors,
      }
    );
  }

  await logger.info('Bundle import applied', {
    source: SOURCE,
    meta: { databaseId, layer, entities: plan.entities.length, createdOps: created.opIds.length },
  });
  return { ...baseReport, applied: true };
}
