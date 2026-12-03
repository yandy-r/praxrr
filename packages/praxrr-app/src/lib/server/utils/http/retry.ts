/**
 * Retry-delay policy shared by HTTP clients that honor `Retry-After`.
 */

export interface RetryDelayInput {
  /** Zero-based index of the attempt that just failed. */
  attempt: number;
  /** Initial exponential-backoff delay in ms; attempt `n` waits `baseDelayMs * 2^n`. */
  baseDelayMs: number;
  /** Server-requested delay from `Retry-After`, in ms. */
  retryAfterMs?: number;
  /** Fraction of the computed delay added as random jitter (default 0.2). */
  jitterRatio?: number;
  /** Random source in [0, 1); injectable for tests. */
  random?: () => number;
}

/**
 * Delay before the next attempt: the larger of exponential backoff and the server's
 * `Retry-After`, plus additive jitter so a fleet of clients does not retry in lockstep. Jitter
 * only ever lengthens the wait, so a `Retry-After` is never undercut. Callers cap
 * `retryAfterMs` (or decline to retry) before calling.
 */
export function computeRetryDelayMs(input: RetryDelayInput): number {
  const backoffMs = input.baseDelayMs * Math.pow(2, input.attempt);
  const delayMs = Math.max(backoffMs, input.retryAfterMs ?? 0);
  const jitterRatio = input.jitterRatio ?? 0.2;
  const random = input.random ?? Math.random;
  return Math.round(delayMs + delayMs * jitterRatio * random());
}
