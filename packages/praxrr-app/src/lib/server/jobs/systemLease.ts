/**
 * Single-instance guard for the job system.
 *
 * Startup recovery resets every `running` job and every `in_progress` Arr sync claim. It cannot
 * tell a claim left by a crash from one a live process still holds, so only the process holding
 * the `job_system_lease` row may recover and run jobs. A second process sharing the same database
 * (rolling restart, second replica) waits, retrying, until the lease is released or its heartbeat
 * goes stale, and only then recovers and starts. A process that loses the lease stops its
 * dispatcher and goes back to waiting.
 *
 * The dispatcher is gated on `isLeader()` (see `jobs/init.ts`), so a non-holder arms no wake on
 * enqueue and a drain claims no further job once the lease is lost. In-flight work: handlers are
 * async and the heartbeat runs on the same event loop, so the lease keeps renewing while a job
 * awaits. A holder only loses it after being stalled for a full TTL; the job it was running
 * finishes but nothing new is claimed, and the new holder's recovery re-queues that job.
 */

export interface JobSystemLeaseStore {
  tryAcquire(ownerId: string, nowMs: number, ttlMs: number): boolean;
  renew(ownerId: string, nowMs: number): boolean;
  release(ownerId: string): void;
}

export interface JobSystemRunnerDeps {
  lease: JobSystemLeaseStore;
  /** Recover interrupted work and start the dispatcher. Called once per lease acquisition. */
  start(): Promise<void>;
  /** Stop dispatching after the lease is lost. */
  stop(): void;
  /** Called after each successful heartbeat by the holder (picks up work other processes queued). */
  onHeartbeat?(): void;
  log: {
    info(message: string, meta?: Record<string, unknown>): Promise<void>;
    warn(message: string, meta?: Record<string, unknown>): Promise<void>;
    error(message: string, meta?: Record<string, unknown>): Promise<void>;
  };
  ownerId?: string;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => number;
  clearInterval?: (id: number) => void;
  ttlMs?: number;
  intervalMs?: number;
}

/** A lease whose heartbeat is older than this belongs to a dead process. */
export const JOB_SYSTEM_LEASE_TTL_MS = 60_000;
/** Heartbeat and acquisition-retry period; well under the TTL. */
export const JOB_SYSTEM_LEASE_INTERVAL_MS = 15_000;

export interface JobSystemRunner {
  /** Idempotent: every call after the first returns the first call's promise. */
  initialize(): Promise<void>;
  /** Release the lease (process shutdown). */
  shutdown(): void;
  isLeader(): boolean;
}

export function createJobSystemRunner(deps: JobSystemRunnerDeps): JobSystemRunner {
  const ownerId = deps.ownerId ?? crypto.randomUUID();
  const now = deps.now ?? Date.now;
  const setTimer =
    deps.setInterval ??
    ((fn: () => void, ms: number): number => {
      // Background heartbeat: never keeps the process alive on its own.
      const id = setInterval(fn, ms) as unknown as number;
      Deno.unrefTimer(id);
      return id;
    });
  const clearTimer = deps.clearInterval ?? ((id: number) => clearInterval(id));
  const ttlMs = deps.ttlMs ?? JOB_SYSTEM_LEASE_TTL_MS;
  const intervalMs = deps.intervalMs ?? JOB_SYSTEM_LEASE_INTERVAL_MS;

  let initPromise: Promise<void> | null = null;
  let leader = false;
  /** `now()` of the last successful acquire/renew; leadership expires locally from here. */
  let lastRenewedAt = 0;
  let starting = false;
  let timerId: number | null = null;
  let waitingLogged = false;

  /**
   * Local leadership ends one interval before another process could take the lease over (its
   * heartbeat reaching TTL age), so a holder that cannot renew stops dispatching first, even when
   * renewal keeps throwing.
   */
  const leadershipValid = (): boolean => leader && now() - lastRenewedAt < ttlMs - intervalMs;

  const stepDown = (): void => {
    leader = false;
    deps.stop();
  };

  const tryAcquire = (): boolean => {
    try {
      const at = now();
      const acquired = deps.lease.tryAcquire(ownerId, at, ttlMs);
      if (acquired) lastRenewedAt = at;
      return acquired;
    } catch (error) {
      void deps.log.error('Failed to acquire the job system lease', { error: String(error) });
      return false;
    }
  };

  const becomeLeader = async (): Promise<void> => {
    leader = true;
    waitingLogged = false;
    starting = true;
    try {
      await deps.start();
    } catch (error) {
      // Recovery/start failed: give the lease up so this process (next tick) or another one
      // retries the whole recovery, instead of holding the lease with work left stuck.
      stepDown();
      try {
        deps.lease.release(ownerId);
      } catch {
        // The lease then expires after the TTL.
      }
      await deps.log.error('Job system start failed; released the job system lease and will retry', {
        ownerId,
        error: String(error),
      });
    } finally {
      starting = false;
    }
  };

  const tick = async (): Promise<void> => {
    if (starting) return;
    if (leader) {
      let held = false;
      const at = now();
      try {
        held = deps.lease.renew(ownerId, at);
      } catch (error) {
        // A transient write failure is not proof another process took over; retry next tick,
        // unless leadership has already expired locally.
        await deps.log.error('Failed to renew the job system lease', { error: String(error) });
        if (!leadershipValid()) {
          stepDown();
          await deps.log.warn('Job system lease could not be renewed before expiry; job dispatching stopped', {
            ownerId,
          });
        }
        return;
      }
      if (held) {
        lastRenewedAt = at;
        deps.onHeartbeat?.();
        return;
      }
      stepDown();
      await deps.log.warn('Lost the job system lease to another process; job dispatching stopped', { ownerId });
      return;
    }
    if (tryAcquire()) {
      await deps.log.info('Acquired the job system lease', { ownerId });
      await becomeLeader();
    }
  };

  const initialize = async (): Promise<void> => {
    if (tryAcquire()) {
      await becomeLeader();
    } else if (!waitingLogged) {
      waitingLogged = true;
      await deps.log.warn(
        'Another Praxrr process holds the job system lease; jobs will start here once it is released',
        { ownerId, retryMs: intervalMs }
      );
    }
    timerId = setTimer(() => {
      void tick().catch((error) => deps.log.error('Job system lease heartbeat failed', { error: String(error) }));
    }, intervalMs);
  };

  return {
    initialize() {
      initPromise ??= initialize();
      return initPromise;
    },
    shutdown() {
      if (timerId !== null) {
        clearTimer(timerId);
        timerId = null;
      }
      if (!leader) return;
      leader = false;
      try {
        deps.lease.release(ownerId);
      } catch {
        // Best effort at shutdown: a stale lease expires after the TTL.
      }
    },
    isLeader: leadershipValid,
  };
}
