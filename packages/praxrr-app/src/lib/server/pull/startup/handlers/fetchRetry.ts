import { HttpError } from '#http/types.ts';

/**
 * Startup snapshot fetches run right after the container starts, when a sibling Arr
 * container or the network may not be ready yet. A request that never reached the Arr
 * instance (HTTP status 0: connection refused, DNS lookup failure, socket reset) is retried
 * a few times before the snapshot gives up. HTTP 5xx/429 are already retried by the Arr
 * client, and timeouts (408) are not retried here so the run stays within its time budget.
 */
export const STARTUP_FETCH_MAX_ATTEMPTS = 3;
export const STARTUP_FETCH_RETRY_BASE_DELAY_MS = 1_000;

/** Diagnostic fields kept from an error's `cause` chain. */
export interface StartupFetchErrorCause {
  name?: string;
  message?: string;
  code?: string;
  errno?: string | number;
  syscall?: string;
  hostname?: string;
  address?: string;
  port?: string | number;
}

const MAX_CAUSE_DEPTH = 4;

function pickString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function pickStringOrNumber(record: Record<string, unknown>, key: string): string | number | undefined {
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return pickString(record, key);
}

function describeCause(cause: unknown): StartupFetchErrorCause | null {
  if (typeof cause !== 'object' || cause === null) {
    return typeof cause === 'string' && cause.length > 0 ? { message: cause } : null;
  }

  const record = cause as Record<string, unknown>;
  const described: StartupFetchErrorCause = {
    name: pickString(record, 'name'),
    message: pickString(record, 'message'),
    code: pickString(record, 'code'),
    errno: pickStringOrNumber(record, 'errno'),
    syscall: pickString(record, 'syscall'),
    hostname: pickString(record, 'hostname'),
    address: pickString(record, 'address'),
    port: pickStringOrNumber(record, 'port'),
  };

  const entries = Object.entries(described).filter(([, value]) => value !== undefined);
  return entries.length > 0 ? (Object.fromEntries(entries) as StartupFetchErrorCause) : null;
}

/**
 * Flatten an error's `cause` chain (outermost first) into plain diagnostic records, so a
 * log keeps the errno/code and target address behind a generic "fetch failed".
 */
export function describeErrorCauses(error: unknown): StartupFetchErrorCause[] {
  const causes: StartupFetchErrorCause[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error instanceof Error ? error.cause : undefined;

  while (current !== undefined && current !== null && causes.length < MAX_CAUSE_DEPTH && !seen.has(current)) {
    seen.add(current);
    const described = describeCause(current);
    if (described) {
      causes.push(described);
    }
    current = current instanceof Error ? current.cause : undefined;
  }

  return causes;
}

/** True when the request never reached the Arr instance (the client wraps these as status 0). */
export function isTransientStartupNetworkError(error: unknown): boolean {
  return error instanceof HttpError && error.status === 0;
}

export interface StartupFetchRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Aborted when the startup pipeline's deadline passes; no further attempt starts after that. */
  signal?: AbortSignal;
  /** Called before each retry with the failed attempt number (1-based) and the delay. */
  onRetry?: (attempt: number, delayMs: number, error: unknown) => Promise<void> | void;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `operation`, retrying transient network failures with exponential backoff
 * (base, 2x base, ...). Any other error, or the last transient one, is rethrown.
 */
export async function retryTransientStartupFetch<T>(
  operation: () => Promise<T>,
  options: StartupFetchRetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? STARTUP_FETCH_MAX_ATTEMPTS);
  const baseDelayMs = options.baseDelayMs ?? STARTUP_FETCH_RETRY_BASE_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || options.signal?.aborted || !isTransientStartupNetworkError(error)) {
        throw error;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      await options.onRetry?.(attempt, delayMs, error);
      await sleep(delayMs);
      if (options.signal?.aborted) {
        throw error;
      }
    }
  }
}
