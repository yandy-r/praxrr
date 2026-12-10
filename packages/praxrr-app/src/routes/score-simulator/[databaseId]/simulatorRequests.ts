import type { components } from '#api/v1.d.ts';
import { alertStore } from '#lib/client/alerts/store.ts';

export type SimulateScoreResponse = components['schemas']['SimulateScoreResponse'];
export type SimulateProfileScore = components['schemas']['SimulateProfileScore'];
export type ArrType = components['schemas']['SimulateScoreRequest']['arrType'];

export const SIMULATION_REQUEST_TIMEOUT_MS = 15000;

export interface SimulationRequestContext {
  requestToken: number;
  abortController: AbortController;
  timeout: ReturnType<typeof setTimeout>;
}

export interface ScoreSimulationRequestBody {
  databaseId: number;
  releases: readonly unknown[];
  profileNames: string[];
  arrType: ArrType;
}

/**
 * Tracks the latest in-flight simulation request for one simulator section (single or batch):
 * a monotonically increasing request token plus the abort controller of the active request.
 */
export class SimulationRequestTracker {
  token = 0;
  private activeAbortController: AbortController | null = null;

  cancel() {
    if (!this.activeAbortController) {
      return;
    }

    this.activeAbortController.abort();
    this.activeAbortController = null;
  }

  begin(): SimulationRequestContext {
    this.cancel();
    const requestToken = ++this.token;
    const abortController = new AbortController();
    const timeout = setTimeout(() => {
      abortController.abort();
    }, SIMULATION_REQUEST_TIMEOUT_MS);

    this.activeAbortController = abortController;

    return { requestToken, abortController, timeout };
  }

  /** Clears the request's timeout and active controller; returns true when it is still the latest request. */
  finish(requestToken: number, abortController: AbortController, timeout: ReturnType<typeof setTimeout>): boolean {
    clearTimeout(timeout);
    if (this.activeAbortController === abortController) {
      this.activeAbortController = null;
    }

    return requestToken === this.token;
  }
}

export async function requestScoreSimulation(
  body: ScoreSimulationRequestBody,
  signal: AbortSignal
): Promise<SimulateScoreResponse> {
  const response = await fetch('/api/v1/simulate/score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    const message = errorBody?.error ?? `Simulation failed (HTTP ${response.status})`;
    throw new Error(message);
  }

  return (await response.json()) as SimulateScoreResponse;
}

export function generateReleaseId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `release-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ScoreSimulationRunMessages {
  timedOut: string;
  logLabel: string;
  failed: string;
}

export const SINGLE_SIMULATION_MESSAGES: ScoreSimulationRunMessages = {
  timedOut: 'Simulation timed out. Your input was preserved.',
  logLabel: 'Score simulation failed:',
  failed: 'Failed to run score simulation.',
};

export const BATCH_SIMULATION_MESSAGES: ScoreSimulationRunMessages = {
  timedOut: 'Batch simulation timed out. Your input was preserved.',
  logLabel: 'Batch simulation failed:',
  failed: 'Failed to run batch simulation.',
};

export interface ScoreSimulationRunHandlers {
  /** Called with the response when the request is still the latest one. */
  onResult: (result: SimulateScoreResponse) => void;
  /** Called with the status message for a timeout or failure of the latest request. */
  onError: (status: string) => void;
  /** Called after the latest request settles. */
  onSettled: () => void;
}

/**
 * Runs one score-simulation request for a request context created by `tracker.begin()`, ignoring
 * stale responses and reporting timeouts/failures through alerts and the section status.
 */
export async function runScoreSimulation(
  tracker: SimulationRequestTracker,
  { requestToken, abortController, timeout }: SimulationRequestContext,
  buildBody: () => ScoreSimulationRequestBody,
  messages: ScoreSimulationRunMessages,
  handlers: ScoreSimulationRunHandlers
): Promise<void> {
  try {
    const result = await requestScoreSimulation(buildBody(), abortController.signal);
    if (requestToken !== tracker.token) {
      return;
    }

    handlers.onResult(result);
  } catch (err) {
    if (requestToken !== tracker.token) {
      return;
    }

    if (err instanceof DOMException && err.name === 'AbortError') {
      handlers.onError(messages.timedOut);
      alertStore.add('error', messages.timedOut);
      return;
    }

    console.error(messages.logLabel, err);
    const status = err instanceof Error ? err.message : messages.failed;
    handlers.onError(status);
    alertStore.add('error', status);
  } finally {
    if (tracker.finish(requestToken, abortController, timeout)) {
      handlers.onSettled();
    }
  }
}
