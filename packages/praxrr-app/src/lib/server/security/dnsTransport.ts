/**
 * Bounded DNS observations for Security Posture transport grading.
 *
 * Server-only and report-only: this module resolves A/AAAA through the system resolver, classifies a
 * bounded result set, and returns aggregate evidence. It never connects to an answer and must never
 * participate in Arr authorization, routing, sync, startup, save, or connection-test behavior.
 */

import type { DnsTransportDependencies, DnsTransportPolicy, DnsTransportResolver } from './dnsTransportTypes.ts';
import { DnsTransportResolverImpl } from './dnsTransportResolverImpl.ts';

export type {
  DnsObservationOptions,
  DnsRecordType,
  DnsTransportDependencies,
  DnsTransportPolicy,
  DnsTransportResolver,
  ResolveDns,
} from './dnsTransportTypes.ts';

export const DNS_TRANSPORT_POLICY: DnsTransportPolicy = {
  maxConcurrentHosts: 4,
  timeoutMs: 1_500,
  maxResultsPerHost: 16,
  positiveCacheMs: 60_000,
  negativeCacheMs: 15_000,
  maxCacheEntries: 256,
};

const DEFAULT_DEPENDENCIES: DnsTransportDependencies = {
  resolveDns: (hostname, recordType, options) =>
    Deno.resolveDns(hostname, recordType, options) as Promise<readonly string[]>,
  now: Date.now,
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle),
};

export function createDnsTransportResolver(
  dependencies: Partial<DnsTransportDependencies> = {},
  policy: Partial<DnsTransportPolicy> = {}
): DnsTransportResolver {
  return new DnsTransportResolverImpl(
    { ...DEFAULT_DEPENDENCIES, ...dependencies },
    { ...DNS_TRANSPORT_POLICY, ...policy }
  );
}

/** Process-wide production state shared by the HTTP summary and both MCP consumers. */
export const productionDnsTransportResolver = createDnsTransportResolver();

let activeDnsTransportResolver: DnsTransportResolver = productionDnsTransportResolver;

/** Resolve the current singleton; application consumers use this rather than constructing state. */
export function getDnsTransportResolver(): DnsTransportResolver {
  return activeDnsTransportResolver;
}

/**
 * Narrow boundary-test seam. Installs an isolated resolver and returns an idempotent restore closure;
 * both installation and restoration clear every mutable resolver state.
 */
export function overrideDnsTransportResolverForTest(resolver: DnsTransportResolver): () => void {
  const previous = activeDnsTransportResolver;
  previous.reset();
  resolver.reset();
  activeDnsTransportResolver = resolver;

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    resolver.reset();
    activeDnsTransportResolver = previous;
    previous.reset();
  };
}
