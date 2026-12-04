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

export class PullJobWatcher {
  private readonly buffered = new Map<number, LiveJobFinishedEvent>();
  private tracked: { jobId: number; onFinished: (e: LiveJobFinishedEvent) => void } | null = null;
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

  /**
   * Delivers the first finished run of `jobId` (already buffered or still to come), then disposes.
   * While waiting, `onResync` runs after each stream resync, because the run's `job.finished` event
   * may have been dropped in the gap; the watcher keeps waiting in case the job is still running.
   */
  track(jobId: number, onFinished: (e: LiveJobFinishedEvent) => void, onResync?: () => void): void {
    if (!this.active) return;
    const early = this.buffered.get(jobId);
    this.buffered.clear();
    if (early) {
      this.dispose();
      onFinished(early);
      return;
    }
    this.tracked = { jobId, onFinished };
    if (onResync && this.resyncSource) this.offResync = this.resyncSource(onResync);
  }

  dispose(): void {
    this.off?.();
    this.off = null;
    this.offResync?.();
    this.offResync = null;
    this.tracked = null;
    this.buffered.clear();
  }

  private handle(e: LiveJobFinishedEvent): void {
    if (e.jobType !== 'pcd.sync' || e.databaseId !== this.databaseId) return;

    const tracked = this.tracked;
    if (tracked) {
      if (e.jobId !== tracked.jobId) return;
      this.dispose();
      tracked.onFinished(e);
      return;
    }

    // Keep only the first run per job: a later run of a reused (scheduled) job ID is not ours.
    if (this.buffered.has(e.jobId)) return;
    this.buffered.set(e.jobId, e);
    while (this.buffered.size > BUFFER_MAX) {
      const oldest = this.buffered.keys().next().value;
      if (oldest === undefined) break;
      this.buffered.delete(oldest);
    }
  }
}
