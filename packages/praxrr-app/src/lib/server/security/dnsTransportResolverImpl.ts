/**
 * Cached, deadline-bounded DNS observation resolver implementation. Constructed only via
 * `createDnsTransportResolver` in `./dnsTransport.ts`.
 */

import { classifyIpAddress, parseIpLiteral } from '#shared/security/ip.ts';
import type { DnsOutcome, DnsTransportEvidence } from '#shared/security/types.ts';
import {
  cacheEvidence,
  cacheLifetime,
  closedEvidence,
  decrementCount,
  emptyCounts,
  fingerprintFor,
  fingerprintsDiffer,
  incrementCount,
  normalizedHostname,
} from './dnsTransportEvidence.ts';
import { HostSemaphore } from './dnsTransportSemaphore.ts';
import type {
  AddressFamilyResult,
  CacheEntry,
  CacheRead,
  DnsObservationOptions,
  DnsRecordType,
  DnsTransportDependencies,
  DnsTransportPolicy,
  DnsTransportResolver,
  MutableAddressClassCounts,
  NonPublicAddressClass,
  ScopeFingerprint,
  TimerHandle,
} from './dnsTransportTypes.ts';

export class DnsTransportResolverImpl implements DnsTransportResolver {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<DnsTransportEvidence>>();
  /** Latest successful scope fingerprint per bounded LRU key, independent of cache expiry/failure. */
  private readonly transitionHistory = new Map<string, ScopeFingerprint>();
  private readonly controllers = new Set<AbortController>();
  private readonly semaphore: HostSemaphore;
  private generation = 0;

  constructor(
    private readonly deps: DnsTransportDependencies,
    private readonly policy: DnsTransportPolicy
  ) {
    this.semaphore = new HostSemaphore(policy.maxConcurrentHosts, deps);
  }

  async observe(hostname: string, options: DnsObservationOptions = {}): Promise<DnsTransportEvidence> {
    const key = normalizedHostname(hostname);
    if (key.length === 0) return closedEvidence('failed', 'fresh', new Date(this.deps.now()).toISOString());

    const read = this.readCache(key);
    if (read.evidence !== null) return read.evidence;

    let work = this.inFlight.get(key);
    if (work === undefined) {
      const generation = this.generation;
      work = this.resolveAndCache(key, read.previousFingerprint, generation, options.deadlineAt);
      this.inFlight.set(key, work);
      void work.finally(() => {
        if (this.inFlight.get(key) === work) this.inFlight.delete(key);
      });
    }

    return await this.awaitForCaller(work, options.deadlineAt);
  }

  reset(): void {
    this.generation += 1;
    for (const controller of this.controllers) controller.abort();
    this.controllers.clear();
    this.cache.clear();
    this.inFlight.clear();
    this.transitionHistory.clear();
    this.semaphore.reset();
  }

  private readCache(key: string): CacheRead {
    const entry = this.cache.get(key);
    if (entry === undefined) {
      return { evidence: null, previousFingerprint: this.transitionHistory.get(key) ?? null };
    }

    if (this.deps.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return { evidence: null, previousFingerprint: entry.fingerprint };
    }

    // Map insertion order is the LRU order. A current hit becomes most-recent without changing time.
    this.cache.delete(key);
    this.cache.set(key, entry);
    return { evidence: cacheEvidence(entry.evidence), previousFingerprint: entry.fingerprint };
  }

  private async resolveAndCache(
    hostname: string,
    previousFingerprint: ScopeFingerprint | null,
    generation: number,
    deadlineAt?: number
  ): Promise<DnsTransportEvidence> {
    const release = await this.semaphore.acquire(deadlineAt);
    if (release === null) return closedEvidence('budget-exceeded', 'none', null);

    try {
      const evidence = await this.resolveHost(hostname, deadlineAt);
      if (generation !== this.generation || evidence.outcome === 'budget-exceeded') return evidence;

      const nextFingerprint = fingerprintFor(evidence);
      const changed = fingerprintsDiffer(previousFingerprint, nextFingerprint);
      const finalEvidence = changed ? { ...evidence, addressClassesChanged: true } : evidence;
      const retainedFingerprint = nextFingerprint ?? previousFingerprint;
      if (nextFingerprint !== null) this.writeTransitionHistory(hostname, nextFingerprint);
      this.writeCache(hostname, finalEvidence, retainedFingerprint);
      return finalEvidence;
    } finally {
      release();
    }
  }

  private async resolveHost(hostname: string, deadlineAt?: number): Promise<DnsTransportEvidence> {
    const startedAt = this.deps.now();
    const remaining = deadlineAt === undefined ? this.policy.timeoutMs : deadlineAt - startedAt;
    if (remaining <= 0) return closedEvidence('budget-exceeded', 'none', null);

    const deadlineOwnsAbort = deadlineAt !== undefined && remaining < this.policy.timeoutMs;
    const controller = new AbortController();
    this.controllers.add(controller);
    let aborted = false;
    const timer = this.deps.setTimer(
      () => {
        aborted = true;
        controller.abort();
      },
      Math.min(this.policy.timeoutMs, remaining)
    );

    const query = async (family: DnsRecordType): Promise<AddressFamilyResult> => {
      try {
        const answers = await this.deps.resolveDns(hostname, family, { signal: controller.signal });
        return Array.isArray(answers) ? { family, ok: true, answers } : { family, ok: false, answers: [] };
      } catch {
        return { family, ok: false, answers: [] };
      }
    };

    let families: readonly AddressFamilyResult[];
    try {
      families = await Promise.all([query('A'), query('AAAA')]);
    } finally {
      this.deps.clearTimer(timer);
      this.controllers.delete(controller);
    }

    const observedAt = new Date(startedAt).toISOString();
    if (families.every((family) => !family.ok)) {
      if (aborted) {
        return closedEvidence(deadlineOwnsAbort ? 'budget-exceeded' : 'timeout', 'fresh', observedAt);
      }
      return closedEvidence('failed', 'fresh', observedAt);
    }

    return this.aggregateFamilies(families, observedAt);
  }

  private aggregateFamilies(families: readonly AddressFamilyResult[], observedAt: string): DnsTransportEvidence {
    const ipv4 = emptyCounts();
    const ipv6 = emptyCounts();
    const seen = new Set<string>();
    let retainedCount = 0;
    let retainedPublic = false;
    let replaceable: { counts: MutableAddressClassCounts; addressClass: NonPublicAddressClass } | null = null;
    let truncated = false;
    let malformed = false;

    for (const family of families) {
      if (!family.ok) continue;
      for (const raw of family.answers) {
        const normalized = raw.trim().toLowerCase();
        const key = `${family.family}:${normalized}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const addressClass = classifyIpAddress(raw);
        if (parseIpLiteral(raw) === null) malformed = true;
        const counts = family.family === 'A' ? ipv4 : ipv6;
        if (retainedCount >= this.policy.maxResultsPerHost) {
          truncated = true;
          if (addressClass === 'public' && !retainedPublic && replaceable !== null) {
            decrementCount(replaceable.counts, replaceable.addressClass);
            incrementCount(counts, addressClass);
            retainedPublic = true;
          }
          continue;
        }

        incrementCount(counts, addressClass);
        retainedCount += 1;
        if (addressClass === 'public') retainedPublic = true;
        else replaceable = { counts, addressClass };
      }
    }

    const failedFamilies = families.filter((family) => !family.ok).length;
    let outcome: DnsOutcome;
    if (failedFamilies > 0) outcome = 'partial';
    else if (retainedCount === 0) outcome = 'empty';
    else outcome = 'resolved';

    return {
      outcome,
      source: 'fresh',
      ipv4,
      ipv6,
      retainedCount,
      observedAt,
      incomplete: failedFamilies > 0 || retainedCount === 0 || truncated || malformed,
      truncated,
      addressClassesChanged: false,
    };
  }

  private writeCache(key: string, evidence: DnsTransportEvidence, fingerprint: ScopeFingerprint | null): void {
    const now = this.deps.now();
    for (const [cachedKey, entry] of this.cache) {
      if (now >= entry.expiresAt) this.cache.delete(cachedKey);
    }
    while (this.cache.size >= this.policy.maxCacheEntries) {
      const oldest = this.cache.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.cache.delete(key);
    this.cache.set(key, {
      evidence,
      expiresAt: now + cacheLifetime(evidence, this.policy),
      fingerprint,
    });
  }

  private writeTransitionHistory(key: string, fingerprint: ScopeFingerprint): void {
    this.transitionHistory.delete(key);
    while (this.transitionHistory.size >= this.policy.maxCacheEntries) {
      const oldest = this.transitionHistory.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.transitionHistory.delete(oldest);
    }
    this.transitionHistory.set(key, fingerprint);
  }

  private async awaitForCaller(
    work: Promise<DnsTransportEvidence>,
    deadlineAt?: number
  ): Promise<DnsTransportEvidence> {
    if (deadlineAt === undefined) return await work;
    const remaining = deadlineAt - this.deps.now();
    if (remaining <= 0) return closedEvidence('budget-exceeded', 'none', null);

    let timer: TimerHandle | null = null;
    const deadline = new Promise<DnsTransportEvidence>((resolve) => {
      timer = this.deps.setTimer(() => resolve(closedEvidence('budget-exceeded', 'none', null)), remaining);
    });
    try {
      return await Promise.race([work, deadline]);
    } finally {
      if (timer !== null) this.deps.clearTimer(timer);
    }
  }
}
