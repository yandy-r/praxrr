/**
 * Waits for the `pcd.sync` job queued by the Changes page "Pull" button to finish (YAN-1688).
 *
 * The watcher starts listening to live `job.finished` events before the pull request is sent, so a
 * run that finishes before the form action responds is buffered instead of lost. Once the queued
 * job ID is known, `track` delivers the matching run exactly once and stops listening.
 */
import type { LiveJobFinishedEvent } from '$shared/events/types.ts';

/** Subscribes to live `job.finished` events and returns an unsubscribe function. */
export type PullJobEventSource = (fn: (e: LiveJobFinishedEvent) => void) => () => void;

/** Subscribes to stream resyncs (a gap or server restart may have dropped events). */
export type PullJobResyncSource = (fn: () => void) => () => void;

export type PullJobOutcome = 'success' | 'failure' | 'ended';

/** Only a successful run refreshes the Incoming list; failures and skips leave it unchanged. */
export function classifyPullJobOutcome(e: LiveJobFinishedEvent): PullJobOutcome {
  if (e.runStatus === 'success') return 'success';
  if (e.runStatus === 'failure') return 'failure';
  return 'ended';
}

const BUFFER_MAX = 20;

/** True when the run finished at or after the server-side request time (ISO timestamps). */
function finishedSince(e: LiveJobFinishedEvent, notBefore: number | null): boolean {
  if (notBefore === null) return true;
  const finishedAt = Date.parse(e.finishedAt);
  return Number.isFinite(finishedAt) && finishedAt >= notBefore;
}

interface TrackedPull {
  jobId: number;
  notBefore: number | null;
  onFinished: (e: LiveJobFinishedEvent) => void;
}

export interface TrackOptions {
  /**
   * Server time (ISO) taken before the pull was queued. Queue IDs are reused across pulls, so a
   * replayed `job.finished` from an earlier run of the same job finished before this and is ignored.
   */
  requestedAt?: string | null;
  /**
   * Runs after each stream resync while waiting, because the run's `job.finished` event may have
   * been dropped in the gap. The watcher keeps waiting in case the job is still running.
   */
  onResync?: () => void;
}

export class PullJobWatcher {
  private buffered: LiveJobFinishedEvent[] = [];
  private tracked: TrackedPull | null = null;
  private off: (() => void) | null;
  private offResync: (() => void) | null = null;

  constructor(
    source: PullJobEventSource,
    private readonly databaseId: number,
    private readonly resyncSource: PullJobResyncSource | null = null
  ) {
    this.off = source((e) => this.handle(e));
  }

  get active(): boolean {
    return this.off !== null;
  }

  /** Delivers the first matching finished run of `jobId` (already buffered or still to come), then disposes. */
  track(jobId: number, onFinished: (e: LiveJobFinishedEvent) => void, options: TrackOptions = {}): void {
    if (!this.active) return;
    const parsed = options.requestedAt ? Date.parse(options.requestedAt) : NaN;
    const tracked: TrackedPull = { jobId, notBefore: Number.isFinite(parsed) ? parsed : null, onFinished };
    const early = this.buffered.find((e) => this.matches(tracked, e));
    this.buffered = [];
    if (early) {
      this.dispose();
      onFinished(early);
      return;
    }
    this.tracked = tracked;
    if (options.onResync && this.resyncSource) this.offResync = this.resyncSource(options.onResync);
  }

  dispose(): void {
    this.off?.();
    this.off = null;
    this.offResync?.();
    this.offResync = null;
    this.tracked = null;
    this.buffered = [];
  }

  private matches(tracked: TrackedPull, e: LiveJobFinishedEvent): boolean {
    return e.jobId === tracked.jobId && finishedSince(e, tracked.notBefore);
  }

  private handle(e: LiveJobFinishedEvent): void {
    if (e.jobType !== 'pcd.sync' || e.databaseId !== this.databaseId) return;

    const tracked = this.tracked;
    if (tracked) {
      if (!this.matches(tracked, e)) return;
      this.dispose();
      tracked.onFinished(e);
      return;
    }

    this.buffered.push(e);
    if (this.buffered.length > BUFFER_MAX) this.buffered.shift();
  }
}
