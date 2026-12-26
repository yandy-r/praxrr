/**
 * Deterministic private bindings for reviewed sync previews.
 *
 * Only bounded canonical values enter the hash boundary. Object keys are sorted, ordinary
 * arrays retain their semantic order, unsupported values fail closed, and true sets may be
 * sorted only through the explicit comparator helper below. The returned binding retains no
 * raw PCD, Arr, or plan evidence.
 */

import type {
  SyncPreviewArrType,
  SyncPreviewEvidenceClass,
  SyncPreviewReviewBinding,
  SyncPreviewReviewTargetInput,
  SyncPreviewSection,
  SyncPreviewSectionEvidenceHash,
} from './types.ts';
import type { ArrInstance } from '#db/queries/arrInstances.ts';
import type { ArrInstanceCredentialIdentity } from '#arr/arrInstanceClients.ts';
import { sha256Hex } from '#pcd/snapshots/fingerprint.ts';
import { isPlainObject } from '#shared/utils/isRecord.ts';
import { type CanonicalValue, canonicalClone, canonicalizeReviewValue, fail } from './reviewCanonical.ts';
import {
  isReviewArrType,
  isReviewSection,
  SYNC_PREVIEW_REVIEW_BINDING_VERSION,
  validateSections,
} from './reviewScope.ts';

export {
  canonicalizeReviewValue,
  omitUndefinedReviewProperties,
  REVIEW_CANONICAL_LIMITS,
  sortReviewEvidenceSet,
} from './reviewCanonical.ts';
export { SYNC_PREVIEW_REVIEW_BINDING_VERSION } from './reviewScope.ts';
export { compareReviewedEvidence } from './reviewComparison.ts';

const HASH_DOMAIN = 'praxrr.sync-preview.review-binding';
type ReviewHashClass = SyncPreviewEvidenceClass | 'plan';

export interface SyncPreviewSectionReviewEvidenceInput {
  readonly section: SyncPreviewSection;
  readonly pcd: unknown;
  readonly arr: unknown;
  readonly plan: unknown;
}

interface BuildSyncPreviewReviewBindingInput {
  readonly instanceId: number;
  readonly arrType: SyncPreviewArrType;
  readonly target: SyncPreviewReviewTargetInput;
  readonly sections: readonly SyncPreviewSection[];
  readonly sectionConfigs?: Readonly<Partial<Record<SyncPreviewSection, unknown>>>;
  readonly evidence: readonly SyncPreviewSectionReviewEvidenceInput[];
}

/** Build the exact private target projection from authoritative instance/credential rows. */
export function syncPreviewReviewTarget(
  instance: ArrInstance,
  credentialIdentity?: ArrInstanceCredentialIdentity
): SyncPreviewReviewTargetInput {
  const credentialFingerprint = credentialIdentity?.fingerprint ?? instance.api_key_fingerprint;
  if (!credentialFingerprint) {
    fail('credential identity is unavailable');
  }
  return Object.freeze({
    url: instance.url,
    credentialFingerprint,
    credentialKeyVersion: credentialIdentity?.keyVersion ?? 'legacy',
    credentialRevision: credentialIdentity?.revision ?? instance.updated_at,
  });
}

function normalizeTargetUrl(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    fail('target URL must be absolute');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    fail('target URL must use HTTP(S) without embedded credentials');
  }
  if (url.search || url.hash) {
    fail('target URL may not contain a query or fragment');
  }
  const pathname = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
  return `${url.origin}${pathname}`;
}

function validateTarget(target: SyncPreviewReviewTargetInput): void {
  if (!target || typeof target !== 'object') {
    fail('target identity is required');
  }
  for (const value of [target.credentialFingerprint, target.credentialKeyVersion, target.credentialRevision]) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 1_000) {
      fail('credential identity fields must be non-empty bounded strings');
    }
  }
}

function hashEvidence(
  input: Pick<BuildSyncPreviewReviewBindingInput, 'instanceId' | 'arrType'>,
  section: SyncPreviewSection,
  evidenceClass: ReviewHashClass,
  value: unknown
): Promise<string> {
  return sha256Hex(
    canonicalizeReviewValue({
      domain: HASH_DOMAIN,
      version: SYNC_PREVIEW_REVIEW_BINDING_VERSION,
      instanceId: input.instanceId,
      arrType: input.arrType,
      section,
      evidenceClass,
      value,
    })
  );
}

/** Hash the exact canonical endpoint and non-secret credential identity for private storage. */
export function buildSyncPreviewTargetHash(
  input: Pick<BuildSyncPreviewReviewBindingInput, 'instanceId' | 'arrType' | 'target'>
): Promise<string> {
  validateTarget(input.target);
  return sha256Hex(
    canonicalizeReviewValue({
      domain: HASH_DOMAIN,
      version: SYNC_PREVIEW_REVIEW_BINDING_VERSION,
      instanceId: input.instanceId,
      arrType: input.arrType,
      evidenceClass: 'target',
      target: {
        url: normalizeTargetUrl(input.target.url),
        credentialFingerprint: input.target.credentialFingerprint,
        credentialKeyVersion: input.target.credentialKeyVersion,
        credentialRevision: input.target.credentialRevision,
      },
    })
  );
}

function cloneSectionConfigs(
  sections: readonly SyncPreviewSection[],
  sectionConfigs: BuildSyncPreviewReviewBindingInput['sectionConfigs']
): Readonly<Partial<Record<SyncPreviewSection, CanonicalValue>>> {
  if (sectionConfigs === undefined) {
    return Object.freeze({});
  }
  if (!isPlainObject(sectionConfigs)) {
    fail('section configs must be a plain object');
  }

  const canonicalConfigs = canonicalClone(sectionConfigs);
  if (!isPlainObject(canonicalConfigs)) {
    fail('section configs must be a plain object');
  }
  const allowed = new Set(sections);
  const cloned: Partial<Record<SyncPreviewSection, CanonicalValue>> = {};
  for (const key of Object.keys(canonicalConfigs)) {
    if (!isReviewSection(key) || !allowed.has(key)) {
      fail('section config does not belong to the reviewed scope');
    }
    cloned[key] = canonicalConfigs[key] as CanonicalValue;
  }
  return Object.freeze(cloned);
}

/** Build an immutable private binding from exact raw PCD, Arr, and material-plan evidence. */
export async function buildSyncPreviewReviewBinding(
  input: BuildSyncPreviewReviewBindingInput
): Promise<SyncPreviewReviewBinding> {
  if (!Number.isSafeInteger(input.instanceId) || input.instanceId <= 0) {
    fail('instance id must be a positive safe integer');
  }
  if (!isReviewArrType(input.arrType)) {
    fail('Arr type is unsupported');
  }
  validateSections(input.sections, input.arrType);
  const targetHash = await buildSyncPreviewTargetHash(input);

  const sections = Object.freeze([...input.sections]);
  const sectionConfigs = cloneSectionConfigs(sections, input.sectionConfigs);
  const inputsBySection = new Map<SyncPreviewSection, SyncPreviewSectionReviewEvidenceInput>();
  for (const rawEvidence of input.evidence) {
    if (!rawEvidence || !isReviewSection(rawEvidence.section) || inputsBySection.has(rawEvidence.section)) {
      fail('section evidence is missing, duplicated, or unsupported');
    }
    if (
      !Object.prototype.hasOwnProperty.call(rawEvidence, 'pcd') ||
      !Object.prototype.hasOwnProperty.call(rawEvidence, 'arr') ||
      !Object.prototype.hasOwnProperty.call(rawEvidence, 'plan')
    ) {
      fail('section evidence classes are incomplete');
    }
    inputsBySection.set(rawEvidence.section, rawEvidence);
  }

  if (inputsBySection.size !== sections.length) {
    fail('section evidence must exactly cover the reviewed scope');
  }

  const evidence: Partial<Record<SyncPreviewSection, SyncPreviewSectionEvidenceHash>> = {};
  for (const section of sections) {
    const rawEvidence = inputsBySection.get(section);
    if (!rawEvidence) {
      fail('section evidence must exactly cover the reviewed scope');
    }

    const hasConfig = Object.prototype.hasOwnProperty.call(sectionConfigs, section);
    const pcdValue = {
      configPresent: hasConfig,
      config: hasConfig ? sectionConfigs[section] : null,
      evidence: rawEvidence.pcd,
    };
    evidence[section] = Object.freeze({
      section,
      pcdHash: await hashEvidence(input, section, 'pcd', pcdValue),
      arrHash: await hashEvidence(input, section, 'arr', rawEvidence.arr),
      planHash: await hashEvidence(input, section, 'plan', rawEvidence.plan),
    });
  }

  return Object.freeze({
    version: SYNC_PREVIEW_REVIEW_BINDING_VERSION,
    instanceId: input.instanceId,
    arrType: input.arrType,
    targetHash,
    sections,
    sectionConfigs,
    evidence: Object.freeze(evidence),
  });
}
