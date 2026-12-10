/**
 * Types for the bounded DNS observation resolver (Security Posture transport grading).
 * Re-exported from `./dnsTransport.ts`; see that module for the report-only contract.
 */

import type { DnsTransportEvidence, IpAddressClass } from '#shared/security/types.ts';

export type DnsRecordType = 'A' | 'AAAA';
export type ResolveDns = (
  hostname: string,
  recordType: DnsRecordType,
  options: { signal: AbortSignal }
) => Promise<readonly string[]>;

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface DnsTransportDependencies {
  readonly resolveDns: ResolveDns;
  readonly now: () => number;
  readonly setTimer: (callback: () => void, delayMs: number) => TimerHandle;
  readonly clearTimer: (handle: TimerHandle) => void;
}

export interface DnsTransportPolicy {
  readonly maxConcurrentHosts: number;
  readonly timeoutMs: number;
  readonly maxResultsPerHost: number;
  readonly positiveCacheMs: number;
  readonly negativeCacheMs: number;
  readonly maxCacheEntries: number;
}

export interface DnsObservationOptions {
  /** Absolute millisecond deadline for the caller, including semaphore queue time. */
  readonly deadlineAt?: number;
}

export interface DnsTransportResolver {
  observe(hostname: string, options?: DnsObservationOptions): Promise<DnsTransportEvidence>;
  /** Test/reset lifecycle only; aborts work and clears cache, history, in-flight state, and slots. */
  reset(): void;
}

export interface AddressFamilyResult {
  readonly family: DnsRecordType;
  readonly ok: boolean;
  readonly answers: readonly string[];
}

export interface MutableAddressClassCounts {
  loopback: number;
  private: number;
  linkLocal: number;
  public: number;
  special: number;
}

export type NonPublicAddressClass = Exclude<IpAddressClass, 'public'>;

export interface ScopeFingerprint {
  readonly public: boolean;
  readonly nonPublic: boolean;
}

export interface CacheEntry {
  readonly evidence: DnsTransportEvidence;
  readonly expiresAt: number;
  /** Latest successful fingerprint, retained across negative cache entries for the next comparison. */
  readonly fingerprint: ScopeFingerprint | null;
}

export interface CacheRead {
  readonly evidence: DnsTransportEvidence | null;
  readonly previousFingerprint: ScopeFingerprint | null;
}

export type ReleaseSlot = () => void;

export interface SlotWaiter {
  readonly generation: number;
  readonly resolve: (release: ReleaseSlot | null) => void;
  timer: TimerHandle | null;
}
