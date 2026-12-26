/**
 * Adaptive backoff for upgrade filters that keep finding nothing.
 *
 * Each filter tracks its own state in its FilterConfig JSON (`backoff`), so
 * round-robin rotation and deleted filters need no extra bookkeeping.
 *
 * - An "empty" run is one where nothing was left to search after cooldown, or
 *   where the search found no upgrade.
 * - After `emptyRunThreshold` empty runs in a row the filter backs off: its next
 *   turn waits base schedule x multiplier, and the multiplier doubles on every
 *   further empty run, up to `maxMultiplier` and `maxDelayMinutes`, whichever
 *   gives the shorter wait.
 * - Those limits are per filter (`backoffSettings`), and backoff can be turned
 *   off there. Filters without settings use DEFAULT_BACKOFF_SETTINGS.
 * - A productive run resets the state.
 * - While backed off, the filter's turn is a cheap check: it evaluates the
 *   filter against the library without searching, and wakes as soon as more
 *   items match than on its last turn. Under round-robin the run then goes to
 *   the next enabled filter that is not backed off.
 */

import type { FilterBackoffSettings, FilterBackoffState, FilterConfig } from './filterTypes.ts';

export type { FilterBackoffSettings, FilterBackoffState } from './filterTypes.ts';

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

export const DEFAULT_BACKOFF_SETTINGS: Readonly<FilterBackoffSettings> = {
  enabled: true,
  emptyRunThreshold: BACKOFF_EMPTY_RUN_THRESHOLD,
  maxMultiplier: BACKOFF_MAX_MULTIPLIER,
  maxDelayMinutes: BACKOFF_MAX_DELAY_MINUTES,
};

/** Accepted range of each numeric setting (inclusive, whole numbers) */
export const BACKOFF_SETTING_LIMITS = {
  emptyRunThreshold: { min: 1, max: 100 },
  // 1440x is 30 days on the shortest schedule (30 min), so either cap can be the binding one.
  maxMultiplier: { min: 2, max: 1440 },
  maxDelayMinutes: { min: 60, max: 30 * 24 * 60 },
} as const;

type NumericBackoffSetting = keyof typeof BACKOFF_SETTING_LIMITS;

const NUMERIC_SETTING_LABELS: Record<NumericBackoffSetting, string> = {
  emptyRunThreshold: 'Empty runs before backoff',
  maxMultiplier: 'Max backoff multiplier',
  maxDelayMinutes: 'Max backoff wait (minutes)',
};
const NUMERIC_SETTINGS = Object.keys(BACKOFF_SETTING_LIMITS) as NumericBackoffSetting[];

function isValidSetting(key: NumericBackoffSetting, value: unknown): value is number {
  const { min, max } = BACKOFF_SETTING_LIMITS[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Effective settings: missing or unusable values fall back to their default */
export function resolveBackoffSettings(
  settings: Partial<FilterBackoffSettings> | null | undefined
): FilterBackoffSettings {
  const resolved: FilterBackoffSettings = { ...DEFAULT_BACKOFF_SETTINGS };
  if (!settings || typeof settings !== 'object') return resolved;
  if (typeof settings.enabled === 'boolean') resolved.enabled = settings.enabled;
  for (const key of NUMERIC_SETTINGS) {
    const value = settings[key];
    if (isValidSetting(key, value)) resolved[key] = value;
  }
  return resolved;
}

/** Why submitted settings must be rejected, or null when they are valid or absent */
export function validateBackoffSettings(settings: unknown): string | null {
  if (settings === undefined) return null;
  if (settings === null || typeof settings !== 'object') return 'Backoff settings must be an object';
  const values = settings as Record<string, unknown>;
  if (typeof values.enabled !== 'boolean') return 'Backoff must be on or off';
  for (const key of NUMERIC_SETTINGS) {
    if (!isValidSetting(key, values[key])) {
      const { min, max } = BACKOFF_SETTING_LIMITS[key];
      return `${NUMERIC_SETTING_LABELS[key]} must be a whole number from ${min} to ${max}`;
    }
  }
  return null;
}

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
    backoffMultiplier: Math.min(num(state.backoffMultiplier, 1, 1), BACKOFF_SETTING_LIMITS.maxMultiplier.max),
    sleeping: state.sleeping === true,
    nextRunAt: typeof state.nextRunAt === 'string' ? state.nextRunAt : null,
  };
}

/** Delay before a backed-off filter may run again, capped */
export function backoffDelayMinutes(
  scheduleMinutes: number,
  multiplier: number,
  maxDelayMinutes: number = BACKOFF_MAX_DELAY_MINUTES
): number {
  return Math.min(scheduleMinutes * multiplier, maxDelayMinutes);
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
  now: Date = new Date(),
  settings: FilterBackoffSettings = DEFAULT_BACKOFF_SETTINGS
): FilterBackoffState {
  if (!settings.enabled || !isEmptyRun(outcome)) return createBackoffState(outcome.matchedCount);

  const emptyRunCount = state.emptyRunCount + 1;
  if (emptyRunCount < settings.emptyRunThreshold) {
    return { ...createBackoffState(outcome.matchedCount), emptyRunCount };
  }

  const backoffMultiplier = Math.min(state.backoffMultiplier * 2, settings.maxMultiplier);
  const delayMs = backoffDelayMinutes(scheduleMinutes, backoffMultiplier, settings.maxDelayMinutes) * MINUTE_MS;
  return {
    lastMatchedCount: outcome.matchedCount,
    emptyRunCount,
    backoffMultiplier,
    sleeping: true,
    nextRunAt: new Date(now.getTime() + delayMs).toISOString(),
  };
}

/**
 * The parts of a filter whose change makes old backoff state meaningless.
 * Backoff settings are compared resolved, so saving explicit defaults on a
 * filter that had none keeps its state.
 */
export function backoffMatchSignature(filter: FilterConfig): string {
  const s = resolveBackoffSettings(filter.backoffSettings);
  return JSON.stringify([
    filter.group,
    filter.cutoff,
    filter.selector,
    filter.count,
    [s.enabled, s.emptyRunThreshold, s.maxMultiplier, s.maxDelayMinutes],
  ]);
}

/**
 * Keep server-owned backoff state when the user saves filters.
 * Client copies of `backoff` are never trusted: state comes from the stored
 * filter with the same id, and is dropped when its matching or backoff settings changed.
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
