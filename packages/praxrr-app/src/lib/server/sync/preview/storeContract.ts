/**
 * Sync preview store contract: lifecycle constants, status helpers and public types.
 */

import type {
  SyncPreviewFailureReason,
  SyncPreviewResult,
  SyncPreviewReviewBinding,
  SyncPreviewSection,
  SyncPreviewStatus,
} from './types.ts';

export const DEFAULT_PREVIEW_TTL_MS = 10 * 60 * 1000;
export const PREVIEW_STALE_WARNING_MS = 5 * 60 * 1000;
export const PREVIEW_STALE_BLOCK_MS = 30 * 60 * 1000;

export const PREVIEW_STATUS_GENERATING = 'generating';
export const PREVIEW_STATUS_READY = 'ready';
export const PREVIEW_STATUS_APPLYING = 'applying';
export const PREVIEW_STATUS_APPLIED = 'applied';
export const PREVIEW_STATUS_FAILED = 'failed';
export const PREVIEW_STATUS_EXPIRED = 'expired';

/**
 * Valid status transitions for preview lifecycle.
 *
 * Snapshot matrix:
 * generating -> ready | failed
 * ready     -> applying | failed
 * applying  -> ready (receipt-owned release only) | applied | failed
 * applied   -> (terminal)
 * failed    -> (terminal)
 * expired   -> (terminal)
 */
export const PREVIEW_STATUS_TRANSITIONS: Record<SyncPreviewStatus, readonly SyncPreviewStatus[]> = {
  generating: ['ready', 'failed'],
  ready: ['applying', 'failed'],
  applying: ['ready', 'applied', 'failed'],
  applied: [],
  failed: [],
  expired: [],
};

export function derivePreviewStatus(snapshot: SyncPreviewResult, nowMs: number = Date.now()): SyncPreviewStatus {
  const expiresAtMs = Date.parse(snapshot.expiresAt);

  if (Number.isNaN(expiresAtMs)) {
    throw new Error(`Invalid preview expiresAt value: ${snapshot.expiresAt}`);
  }

  if (nowMs >= expiresAtMs) {
    return PREVIEW_STATUS_EXPIRED;
  }

  return snapshot.status;
}

export interface PreviewStalenessState {
  ageMs: number;
  shouldWarn: boolean;
  shouldBlock: boolean;
}

export function evaluatePreviewStaleness(
  snapshot: SyncPreviewResult,
  nowMs: number = Date.now()
): PreviewStalenessState {
  const ageMs = Math.max(0, nowMs - Date.parse(snapshot.createdAt));
  return {
    ageMs,
    shouldWarn: ageMs >= PREVIEW_STALE_WARNING_MS,
    shouldBlock: ageMs >= PREVIEW_STALE_BLOCK_MS,
  };
}

export type SyncPreviewCreateInput = Omit<SyncPreviewResult, 'createdAt' | 'expiresAt'>;

export type SyncPreviewUpdatePatch = Omit<Partial<SyncPreviewResult>, 'createdAt' | 'expiresAt'>;

export type SyncPreviewGenerationPatch = Omit<SyncPreviewUpdatePatch, 'status'>;

declare const APPLY_CLAIM_RECEIPT_BRAND: unique symbol;

/**
 * Runtime-opaque proof that a caller owns the current apply claim.
 *
 * Receipts intentionally expose no preview id or ownership token. Only the store instance that
 * issued a receipt can resolve it.
 */
export type SyncPreviewApplyClaimReceipt = Readonly<{
  readonly [APPLY_CLAIM_RECEIPT_BRAND]: true;
}>;

export type SyncPreviewApplyClaimFailure =
  | { readonly ok: false; readonly reason: 'not_found' }
  | { readonly ok: false; readonly reason: 'expired' }
  | {
      readonly ok: false;
      readonly reason: 'invalid_state';
      readonly status: SyncPreviewStatus;
    }
  | { readonly ok: false; readonly reason: 'unverifiable_review' }
  | { readonly ok: false; readonly reason: 'scope_drift' };

export interface SyncPreviewApplyClaimSuccess {
  readonly ok: true;
  readonly snapshot: SyncPreviewResult;
  readonly binding: SyncPreviewReviewBinding;
  readonly sections: readonly SyncPreviewSection[];
  readonly receipt: SyncPreviewApplyClaimReceipt;
}

export type SyncPreviewApplyClaimResult = SyncPreviewApplyClaimFailure | SyncPreviewApplyClaimSuccess;

export interface SyncPreviewApplyCompletion {
  readonly status: typeof PREVIEW_STATUS_APPLIED | typeof PREVIEW_STATUS_FAILED;
  readonly failure?: SyncPreviewFailureReason | null;
}

export interface SyncPreviewStoreApi {
  create(input: SyncPreviewCreateInput, nowMs?: number): SyncPreviewResult;
  get(id: string, nowMs?: number): SyncPreviewResult | null;
  updateResult(id: string, patch: SyncPreviewUpdatePatch, nowMs?: number): SyncPreviewResult | null;
  completeGeneration(
    id: string,
    patch: SyncPreviewGenerationPatch,
    binding: SyncPreviewReviewBinding,
    nowMs?: number
  ): SyncPreviewResult | null;
  completeNonApplicableGeneration(
    id: string,
    patch: SyncPreviewGenerationPatch,
    nowMs?: number
  ): SyncPreviewResult | null;
  claimReadyForApply(id: string, sections: readonly SyncPreviewSection[], nowMs?: number): SyncPreviewApplyClaimResult;
  releaseApplyClaim(receipt: SyncPreviewApplyClaimReceipt, nowMs?: number): SyncPreviewResult | null;
  completeApplyClaim(
    receipt: SyncPreviewApplyClaimReceipt,
    completion: SyncPreviewApplyCompletion,
    nowMs?: number
  ): SyncPreviewResult | null;
  /**
   * Returns null when the preview is missing or expired.
   */
  transition(id: string, status: SyncPreviewStatus, nowMs?: number): SyncPreviewResult | null;
  delete(id: string): boolean;
  cleanup(nowMs?: number): number;
  getSize(): number;
}

export interface SyncPreviewStoreOptions {
  ttlMs?: number;
}
