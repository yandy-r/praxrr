/**
 * Pure evidence/fingerprint/count helpers for the bounded DNS observation resolver.
 */

import type { DnsEvidenceSource, DnsOutcome, DnsTransportEvidence, IpAddressClass } from '#shared/security/types.ts';
import type {
  DnsTransportPolicy,
  MutableAddressClassCounts,
  NonPublicAddressClass,
  ScopeFingerprint,
} from './dnsTransportTypes.ts';

export function emptyCounts(): MutableAddressClassCounts {
  return { loopback: 0, private: 0, linkLocal: 0, public: 0, special: 0 };
}

export function closedEvidence(
  outcome: DnsOutcome,
  source: DnsEvidenceSource,
  observedAt: string | null,
  incomplete = true
): DnsTransportEvidence {
  return {
    outcome,
    source,
    ipv4: emptyCounts(),
    ipv6: emptyCounts(),
    retainedCount: 0,
    observedAt,
    incomplete,
    truncated: false,
    addressClassesChanged: false,
  };
}

export function cacheEvidence(evidence: DnsTransportEvidence): DnsTransportEvidence {
  return { ...evidence, source: 'cache' };
}

export function normalizedHostname(hostname: string): string {
  const normalized = hostname.trim().toLowerCase();
  return normalized.endsWith('.') ? normalized.slice(0, -1) : normalized;
}

export function fingerprintFor(evidence: DnsTransportEvidence): ScopeFingerprint | null {
  if (evidence.retainedCount === 0) return null;
  const counts = [evidence.ipv4, evidence.ipv6];
  const publicCount = counts.reduce((sum, count) => sum + count.public, 0);
  return { public: publicCount > 0, nonPublic: evidence.retainedCount > publicCount };
}

export function fingerprintsDiffer(left: ScopeFingerprint | null, right: ScopeFingerprint | null): boolean {
  return left !== null && right !== null && (left.public !== right.public || left.nonPublic !== right.nonPublic);
}

export function cacheLifetime(evidence: DnsTransportEvidence, policy: DnsTransportPolicy): number {
  return evidence.retainedCount > 0 ? policy.positiveCacheMs : policy.negativeCacheMs;
}

export function incrementCount(counts: MutableAddressClassCounts, addressClass: IpAddressClass): void {
  switch (addressClass) {
    case 'loopback':
      counts.loopback += 1;
      break;
    case 'private':
      counts.private += 1;
      break;
    case 'link-local':
      counts.linkLocal += 1;
      break;
    case 'public':
      counts.public += 1;
      break;
    case 'special':
      counts.special += 1;
      break;
  }
}

export function decrementCount(counts: MutableAddressClassCounts, addressClass: NonPublicAddressClass): void {
  switch (addressClass) {
    case 'loopback':
      counts.loopback -= 1;
      break;
    case 'private':
      counts.private -= 1;
      break;
    case 'link-local':
      counts.linkLocal -= 1;
      break;
    case 'special':
      counts.special -= 1;
      break;
  }
}
