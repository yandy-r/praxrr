/**
 * Adaptive backoff for upgrade filters that keep finding nothing.
 *
 * Each filter tracks its own state in its FilterConfig JSON (`backoff`), so
 * round-robin rotation and deleted filters need no extra bookkeeping.
 *
 * - An "empty" run is one where nothing was left to search after cooldown, or
 *   where the search found no upgrade.
 * - After BACKOFF_EMPTY_RUN_THRESHOLD empty runs in a row the filter backs off:
 *   its next turn waits base schedule x multiplier, and the multiplier doubles
 *   on every further empty run, up to BACKOFF_MAX_MULTIPLIER and
 *   BACKOFF_MAX_DELAY_MINUTES.
 * - A productive run resets the state.
 * - While backed off, the filter's turn is a cheap check: it evaluates the
 *   filter against the library without searching, and wakes as soon as more
 *   items match than on its last turn.
 */

import type { FilterBackoffState, FilterConfig } from './filterTypes.ts';

export type { FilterBackoffState } from './filterTypes.ts';

export interface FilterRunOutcome {
  matchedCount: number;
  afterCooldown: number;
  /** Upgrades found (grabbed in live mode, better releases in dry run) */
  upgradesFound: number;
}

export type BackoffGate = { action: 'run'; woke: boolean } | { action: 'skip'; state: FilterBackoffState };

export const BACKOFF_EMPTY_RUN_THRESHOLD = 3;
export const BACKOFF_MAX_MULTIPLIER = 64;
export const BACKOFF_MAX_DELAY_MINUTES = 7 * 24 * 60;

const MINUTE_MS = 60_000;

export function createBackoffState(matchedCount = 0): FilterBackoffState {
  return { lastMatchedCount: matchedCount, emptyRunCount: 0, backoffMultiplier: 1, sleeping: false, nextRunAt: null };
}

/** Normalize possibly missing or malformed persisted state */
export function readBackoffState(state: Partial<FilterBackoffState> | null | undefined): FilterBackoffState {
  const base = createBackoffState();
  if (!state || typeof state !== 'object') return base;
  const num = (v: unknown, fallback: number, min: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
  return {
    lastMatchedCount: num(state.lastMatchedCount, base.lastMatchedCount, 0),
    emptyRunCount: num(state.emptyRunCount, base.emptyRunCount, 0),
    backoffMultiplier: Math.min(num(state.backoffMultiplier, 1, 1), BACKOFF_MAX_MULTIPLIER),
    sleeping: state.sleeping === true,
    nextRunAt: typeof state.nextRunAt === 'string' ? state.nextRunAt : null,
  };
}

/** Delay before a backed-off filter may run again, capped */
export function backoffDelayMinutes(scheduleMinutes: number, multiplier: number): number {
  return Math.min(scheduleMinutes * multiplier, BACKOFF_MAX_DELAY_MINUTES);
}

/**
 * Decide whether a filter's turn runs or is skipped.
 * A sleeping filter runs once its backoff window has passed, or wakes early
 * when more items match than on its last turn.
 */
export function evaluateBackoffGate(
  state: FilterBackoffState,
  matchedCount: number,
  now: Date = new Date()
): BackoffGate {
  if (!state.sleeping) return { action: 'run', woke: false };

  if (matchedCount > state.lastMatchedCount) return { action: 'run', woke: true };

  const nextRunMs = state.nextRunAt ? Date.parse(state.nextRunAt) : NaN;
  if (Number.isNaN(nextRunMs) || now.getTime() >= nextRunMs) return { action: 'run', woke: false };

  // Track drops so a later rise back up still wakes the filter.
  return { action: 'skip', state: { ...state, lastMatchedCount: matchedCount } };
}

export function isEmptyRun(outcome: FilterRunOutcome): boolean {
  return outcome.afterCooldown === 0 || outcome.upgradesFound === 0;
}

/** State after a filter's turn actually ran */
export function recordFilterRun(
  state: FilterBackoffState,
  outcome: FilterRunOutcome,
  scheduleMinutes: number,
  now: Date = new Date()
): FilterBackoffState {
  if (!isEmptyRun(outcome)) return createBackoffState(outcome.matchedCount);

  const emptyRunCount = state.emptyRunCount + 1;
  if (emptyRunCount < BACKOFF_EMPTY_RUN_THRESHOLD) {
    return { ...createBackoffState(outcome.matchedCount), emptyRunCount };
  }

  const backoffMultiplier = Math.min(state.backoffMultiplier * 2, BACKOFF_MAX_MULTIPLIER);
  const delayMs = backoffDelayMinutes(scheduleMinutes, backoffMultiplier) * MINUTE_MS;
  return {
    lastMatchedCount: outcome.matchedCount,
    emptyRunCount,
    backoffMultiplier,
    sleeping: true,
    nextRunAt: new Date(now.getTime() + delayMs).toISOString(),
  };
}

/** The parts of a filter whose change makes old backoff state meaningless */
export function backoffMatchSignature(filter: FilterConfig): string {
  return JSON.stringify([filter.group, filter.cutoff, filter.selector, filter.count]);
}

/**
 * Keep server-owned backoff state when the user saves filters.
 * Client copies of `backoff` are never trusted: state comes from the stored
 * filter with the same id, and is dropped when its matching settings changed.
 * `resetAll` drops every filter's state, e.g. when Dry Run is switched, since
 * dry-run evidence (previewed-item exclusions) says nothing about live runs.
 */
export function carryOverBackoff(
  incoming: FilterConfig[],
  stored: FilterConfig[] | undefined,
  options: { resetAll?: boolean } = {}
): FilterConfig[] {
  const storedById = new Map((stored ?? []).map((f) => [f.id, f]));
  return incoming.map((filter) => {
    const { backoff: _clientState, ...rest } = filter;
    if (options.resetAll) return rest;
    const previous = storedById.get(filter.id);
    if (!previous?.backoff || backoffMatchSignature(previous) !== backoffMatchSignature(filter)) return rest;
    return { ...rest, backoff: previous.backoff };
  });
}

/** Short UI label for a sleeping filter, e.g. "Backed off 4× — next run in 8h" */
export function describeBackoff(
  state: Partial<FilterBackoffState> | null | undefined,
  now: Date = new Date()
): string | null {
  const s = readBackoffState(state);
  if (!s.sleeping) return null;
  const nextMs = s.nextRunAt ? Date.parse(s.nextRunAt) : NaN;
  if (Number.isNaN(nextMs)) return `Backed off ${s.backoffMultiplier}×`;
  const remainingMin = Math.max(0, Math.round((nextMs - now.getTime()) / MINUTE_MS));
  if (remainingMin === 0) return `Backed off ${s.backoffMultiplier}× — runs on its next turn`;
  return `Backed off ${s.backoffMultiplier}× — next run in ${formatMinutes(remainingMin)}`;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}
