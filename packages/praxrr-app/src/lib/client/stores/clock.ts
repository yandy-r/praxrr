/**
 * One shared wall-clock ticker for relative-time displays ("in 5m", "3m ago", staleness badges).
 * Every subscriber shares a single interval, which runs only while at least one subscriber exists.
 * This is a display clock, not a data poller: live data refresh comes from the `/api/v1/events` stream.
 */
import { readable, type Readable } from 'svelte/store';

/** Tick period for the shared clock; fine enough for second-level countdowns. */
export const CLOCK_TICK_MS = 1_000;

export interface ClockDeps {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => number;
  clearInterval: (id: number) => void;
}

const defaultDeps: ClockDeps = {
  now: () => Date.now(),
  setInterval: (fn, ms) => setInterval(fn, ms) as unknown as number,
  clearInterval: (id) => clearInterval(id),
};

/**
 * Creates a clock store that emits `now()` on subscribe and every `tickMs` while subscribed.
 * The interval starts with the first subscriber and stops when the last one unsubscribes.
 */
export function createClock(tickMs: number = CLOCK_TICK_MS, deps: ClockDeps = defaultDeps): Readable<number> {
  if (!Number.isFinite(tickMs) || tickMs <= 0) {
    throw new RangeError(`Clock tick must be a positive finite number of ms, got ${tickMs}`);
  }
  return readable(deps.now(), (set) => {
    set(deps.now());
    const id = deps.setInterval(() => set(deps.now()), tickMs);
    return () => deps.clearInterval(id);
  });
}

/** The app-wide shared clock. Subscribe with `$clock` in components instead of a local `setInterval`. */
export const clock: Readable<number> = createClock();
