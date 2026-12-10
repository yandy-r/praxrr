/**
 * In-memory TTL store for sync preview snapshots.
 *
 * Previews are intentionally ephemeral. They never touch the database
 * and are cleaned up when expired.
 */

import {
  cloneAndValidateBinding,
  eligibleSections,
  isBindingValidForSnapshot,
  isExactReviewedSubset,
} from './storeBindingValidation.ts';
import {
  DEFAULT_PREVIEW_TTL_MS,
  derivePreviewStatus,
  PREVIEW_STATUS_APPLIED,
  PREVIEW_STATUS_APPLYING,
  PREVIEW_STATUS_EXPIRED,
  PREVIEW_STATUS_FAILED,
  PREVIEW_STATUS_GENERATING,
  PREVIEW_STATUS_READY,
  PREVIEW_STATUS_TRANSITIONS,
  type SyncPreviewApplyClaimReceipt,
  type SyncPreviewApplyClaimResult,
  type SyncPreviewApplyCompletion,
  type SyncPreviewCreateInput,
  type SyncPreviewGenerationPatch,
  type SyncPreviewStoreApi,
  type SyncPreviewStoreOptions,
  type SyncPreviewUpdatePatch,
} from './storeContract.ts';
import type {
  SyncPreviewFailureReason,
  SyncPreviewResult,
  SyncPreviewReviewBinding,
  SyncPreviewSection,
  SyncPreviewStatus,
} from './types.ts';

export {
  DEFAULT_PREVIEW_TTL_MS,
  derivePreviewStatus,
  evaluatePreviewStaleness,
  PREVIEW_STALE_BLOCK_MS,
  PREVIEW_STALE_WARNING_MS,
  PREVIEW_STATUS_APPLIED,
  PREVIEW_STATUS_APPLYING,
  PREVIEW_STATUS_EXPIRED,
  PREVIEW_STATUS_FAILED,
  PREVIEW_STATUS_GENERATING,
  PREVIEW_STATUS_READY,
  PREVIEW_STATUS_TRANSITIONS,
} from './storeContract.ts';
export type {
  PreviewStalenessState,
  SyncPreviewApplyClaimFailure,
  SyncPreviewApplyClaimReceipt,
  SyncPreviewApplyClaimResult,
  SyncPreviewApplyClaimSuccess,
  SyncPreviewApplyCompletion,
  SyncPreviewCreateInput,
  SyncPreviewGenerationPatch,
  SyncPreviewStoreApi,
  SyncPreviewStoreOptions,
  SyncPreviewUpdatePatch,
} from './storeContract.ts';

interface StoredPreview {
  snapshot: SyncPreviewResult;
  createdAtMs: number;
  expiresAtMs: number;
  binding: SyncPreviewReviewBinding | null;
  reviewAuthorization: 'pending' | 'reviewed' | 'non_applicable';
  applyOwnerToken: string | null;
}

interface ApplyClaimOwnership {
  readonly previewId: string;
  readonly ownerToken: string;
}

export class SyncPreviewStore {
  private readonly ttlMs: number;
  private readonly previews = new Map<string, StoredPreview>();
  private readonly applyClaimReceipts = new WeakMap<object, ApplyClaimOwnership>();

  constructor(options: SyncPreviewStoreOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_PREVIEW_TTL_MS;
  }

  static isExpired(expiresAtMs: number, nowMs: number): boolean {
    return nowMs >= expiresAtMs;
  }

  static canTransition(from: SyncPreviewStatus, to: SyncPreviewStatus): boolean {
    return PREVIEW_STATUS_TRANSITIONS[from].includes(to);
  }

  private getCurrentStatus(entry: StoredPreview, nowMs: number): SyncPreviewStatus {
    return derivePreviewStatus(entry.snapshot, nowMs);
  }

  private sanitizePatch(entry: StoredPreview, patch: SyncPreviewUpdatePatch, nowMs: number): SyncPreviewResult {
    const currentStatus = this.getCurrentStatus(entry, nowMs);
    const nextStatus = patch.status ?? currentStatus;

    if (patch.status === PREVIEW_STATUS_APPLYING || currentStatus === PREVIEW_STATUS_APPLYING) {
      throw new Error('Applying preview state requires an apply claim receipt');
    }

    if (patch.status && !SyncPreviewStore.canTransition(currentStatus, patch.status)) {
      throw new Error(`Invalid preview status transition ${currentStatus} -> ${patch.status}`);
    }

    return {
      ...entry.snapshot,
      ...patch,
      status: nextStatus,
      createdAt: entry.snapshot.createdAt,
      expiresAt: entry.snapshot.expiresAt,
      // Server-owned drift link is fixed at create; no later patch can attach or rewrite it.
      driftRemediation: entry.snapshot.driftRemediation ?? null,
    };
  }

  /**
   * Create and store a new preview snapshot.
   * Returns the snapshot persisted with explicit createdAt/expiresAt values.
   */
  create(input: SyncPreviewCreateInput, nowMs: number = Date.now()): SyncPreviewResult {
    const driftRemediation = input.driftRemediation ?? null;
    if (driftRemediation !== null && driftRemediation.instanceId !== input.instanceId) {
      throw new TypeError('Drift remediation link must target the preview instance');
    }
    const createdAt = new Date(nowMs);
    const preview: SyncPreviewResult = {
      ...input,
      driftRemediation: driftRemediation === null ? null : Object.freeze({ ...driftRemediation }),
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(nowMs + this.ttlMs).toISOString(),
    };

    this.previews.set(preview.id, {
      snapshot: preview,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
      binding: null,
      reviewAuthorization: 'pending',
      applyOwnerToken: null,
    });

    return preview;
  }

  /**
   * Persist full preview snapshot updates.
   * Preserves createdAt/expiresAt from the original snapshot.
   */
  updateResult(id: string, patch: SyncPreviewUpdatePatch, nowMs: number = Date.now()): SyncPreviewResult | null {
    const entry = this.previews.get(id);
    if (!entry) {
      this.cleanup(nowMs);
      return null;
    }

    if (SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs)) {
      this.previews.delete(id);
      return null;
    }

    const snapshot = this.sanitizePatch(entry, patch, nowMs);

    const updated = {
      snapshot,
      createdAtMs: entry.createdAtMs,
      expiresAtMs: entry.expiresAtMs,
      binding: entry.binding,
      reviewAuthorization: entry.reviewAuthorization,
      applyOwnerToken: entry.applyOwnerToken,
    };

    this.previews.set(id, updated);

    return snapshot;
  }

  /**
   * Transition a preview snapshot through the lifecycle matrix.
   */
  transition(id: string, status: SyncPreviewStatus, nowMs: number = Date.now()): SyncPreviewResult | null {
    return this.updateResult(id, { status }, nowMs);
  }

  /**
   * Atomically install the completed public result and its private immutable review binding.
   * Any validation failure leaves the original generating entry untouched.
   */
  completeGeneration(
    id: string,
    patch: SyncPreviewGenerationPatch,
    binding: SyncPreviewReviewBinding,
    nowMs: number = Date.now()
  ): SyncPreviewResult | null {
    const entry = this.previews.get(id);
    if (!entry) {
      this.cleanup(nowMs);
      return null;
    }
    if (SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs)) {
      this.previews.delete(id);
      return null;
    }
    if (entry.snapshot.status !== PREVIEW_STATUS_GENERATING) {
      throw new Error(`Invalid preview status transition ${entry.snapshot.status} -> ${PREVIEW_STATUS_READY}`);
    }

    const snapshot = this.sanitizePatch(
      entry,
      {
        ...patch,
        status: PREVIEW_STATUS_READY,
      },
      nowMs
    );
    const immutableBinding = cloneAndValidateBinding(binding, snapshot);
    if (!immutableBinding) {
      throw new TypeError('Invalid sync preview review binding');
    }

    this.previews.set(id, {
      snapshot,
      createdAtMs: entry.createdAtMs,
      expiresAtMs: entry.expiresAtMs,
      binding: immutableBinding,
      reviewAuthorization: 'reviewed',
      applyOwnerToken: null,
    });
    return snapshot;
  }

  /** Complete a valid preview whose requested sections produced no applicable review scope. */
  completeNonApplicableGeneration(
    id: string,
    patch: SyncPreviewGenerationPatch,
    nowMs: number = Date.now()
  ): SyncPreviewResult | null {
    const entry = this.previews.get(id);
    if (!entry) {
      this.cleanup(nowMs);
      return null;
    }
    if (SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs)) {
      this.previews.delete(id);
      return null;
    }
    if (entry.snapshot.status !== PREVIEW_STATUS_GENERATING) {
      throw new Error(`Invalid preview status transition ${entry.snapshot.status} -> ${PREVIEW_STATUS_READY}`);
    }

    const snapshot = this.sanitizePatch(entry, { ...patch, status: PREVIEW_STATUS_READY }, nowMs);
    const hasExactSkippedOutcomes =
      snapshot.sectionOutcomes.length === snapshot.sections.length &&
      snapshot.sections.every((section, index) => {
        const outcome = snapshot.sectionOutcomes[index];
        return outcome?.section === section && outcome.failure === null && outcome.skipped;
      });
    if (snapshot.failure !== null || eligibleSections(snapshot).length !== 0 || !hasExactSkippedOutcomes) {
      throw new TypeError('Non-applicable preview generation must contain only clean skipped sections');
    }

    this.previews.set(id, {
      snapshot,
      createdAtMs: entry.createdAtMs,
      expiresAtMs: entry.expiresAtMs,
      binding: null,
      reviewAuthorization: 'non_applicable',
      applyOwnerToken: null,
    });
    return snapshot;
  }

  /**
   * Atomically validate the private binding and claim an exact reviewed subset for apply.
   */
  claimReadyForApply(
    id: string,
    sections: readonly SyncPreviewSection[],
    nowMs: number = Date.now()
  ): SyncPreviewApplyClaimResult {
    const entry = this.previews.get(id);
    if (!entry) {
      return { ok: false, reason: 'not_found' };
    }
    if (SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs)) {
      this.previews.delete(id);
      return { ok: false, reason: 'expired' };
    }
    if (entry.snapshot.status !== PREVIEW_STATUS_READY) {
      return {
        ok: false,
        reason: 'invalid_state',
        status: entry.snapshot.status,
      };
    }
    if (entry.reviewAuthorization === 'non_applicable') {
      return { ok: false, reason: 'scope_drift' };
    }
    if (
      entry.reviewAuthorization !== 'reviewed' ||
      !entry.binding ||
      !isBindingValidForSnapshot(entry.binding, entry.snapshot)
    ) {
      return { ok: false, reason: 'unverifiable_review' };
    }
    if (!isExactReviewedSubset(sections, entry.binding, entry.snapshot)) {
      return { ok: false, reason: 'scope_drift' };
    }

    const ownerToken = crypto.randomUUID();
    const snapshot: SyncPreviewResult = {
      ...entry.snapshot,
      status: PREVIEW_STATUS_APPLYING,
    };
    const receipt = Object.freeze({}) as SyncPreviewApplyClaimReceipt;
    const selectedSections = Object.freeze([...sections]);

    this.previews.set(id, {
      ...entry,
      snapshot,
      applyOwnerToken: ownerToken,
    });
    this.applyClaimReceipts.set(receipt, { previewId: id, ownerToken });

    return {
      ok: true,
      snapshot,
      binding: entry.binding,
      sections: selectedSections,
      receipt,
    };
  }

  /** Release a pre-write claim conflict back to ready, only for the current owner. */
  releaseApplyClaim(receipt: SyncPreviewApplyClaimReceipt, nowMs: number = Date.now()): SyncPreviewResult | null {
    return this.finishOwnedApplyClaim(receipt, PREVIEW_STATUS_READY, undefined, nowMs);
  }

  /** Complete or terminally invalidate an apply claim, only for the current owner. */
  completeApplyClaim(
    receipt: SyncPreviewApplyClaimReceipt,
    completion: SyncPreviewApplyCompletion,
    nowMs: number = Date.now()
  ): SyncPreviewResult | null {
    return this.finishOwnedApplyClaim(receipt, completion.status, completion.failure, nowMs);
  }

  private finishOwnedApplyClaim(
    receipt: SyncPreviewApplyClaimReceipt,
    status: typeof PREVIEW_STATUS_READY | typeof PREVIEW_STATUS_APPLIED | typeof PREVIEW_STATUS_FAILED,
    failure: SyncPreviewFailureReason | null | undefined,
    nowMs: number
  ): SyncPreviewResult | null {
    const ownership = this.applyClaimReceipts.get(receipt);
    if (!ownership) {
      return null;
    }

    const entry = this.previews.get(ownership.previewId);
    if (!entry) {
      this.applyClaimReceipts.delete(receipt);
      return null;
    }
    if (SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs)) {
      this.previews.delete(ownership.previewId);
      this.applyClaimReceipts.delete(receipt);
      return null;
    }
    if (entry.snapshot.status !== PREVIEW_STATUS_APPLYING || entry.applyOwnerToken !== ownership.ownerToken) {
      this.applyClaimReceipts.delete(receipt);
      return null;
    }
    if (!SyncPreviewStore.canTransition(entry.snapshot.status, status)) {
      this.applyClaimReceipts.delete(receipt);
      return null;
    }

    const snapshot: SyncPreviewResult = {
      ...entry.snapshot,
      status,
      ...(failure === undefined ? {} : { failure }),
    };
    this.previews.set(ownership.previewId, {
      ...entry,
      snapshot,
      applyOwnerToken: null,
    });
    this.applyClaimReceipts.delete(receipt);
    return snapshot;
  }

  /**
   * Get a preview snapshot by id.
   * Expired previews return null and are removed.
   */
  get(id: string, nowMs: number = Date.now()): SyncPreviewResult | null {
    const entry = this.previews.get(id);
    if (!entry) {
      return null;
    }

    const currentStatus = this.getCurrentStatus(entry, nowMs);
    if (currentStatus === PREVIEW_STATUS_EXPIRED) {
      this.previews.delete(id);
      return null;
    }

    if (currentStatus !== entry.snapshot.status) {
      const snapshot = {
        ...entry.snapshot,
        status: currentStatus,
      };

      this.previews.set(id, {
        snapshot,
        createdAtMs: entry.createdAtMs,
        expiresAtMs: entry.expiresAtMs,
        binding: entry.binding,
        reviewAuthorization: entry.reviewAuthorization,
        applyOwnerToken: entry.applyOwnerToken,
      });

      return snapshot;
    }

    return entry.snapshot;
  }

  /**
   * Delete a preview snapshot by id.
   */
  delete(id: string): boolean {
    return this.previews.delete(id);
  }

  /**
   * Remove expired snapshots from memory.
   * Deterministic cleanup sorts ids before deletion.
   */
  cleanup(nowMs: number = Date.now()): number {
    let removed = 0;
    const expiredIds = [...this.previews.entries()]
      .filter(([, entry]) => this.isExpired(entry, nowMs))
      .map(([id]) => id)
      .sort();

    for (const id of expiredIds) {
      this.previews.delete(id);
      removed++;
    }

    return removed;
  }

  private isExpired(entry: StoredPreview, nowMs: number): boolean {
    return SyncPreviewStore.isExpired(entry.expiresAtMs, nowMs);
  }

  getSize(): number {
    return this.previews.size;
  }
}

export const previewStore: SyncPreviewStoreApi = new SyncPreviewStore();
