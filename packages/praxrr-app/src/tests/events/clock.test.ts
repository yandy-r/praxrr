/**
 * YAN-1284: one shared clock store drives relative-time displays instead of per-component
 * `setInterval`s, and only ticks while something is subscribed.
 */
import { assertEquals, assertThrows } from '@std/assert';
import { get } from 'svelte/store';
import { CLOCK_TICK_MS, createClock, type ClockDeps } from '#lib/client/stores/clock.ts';

class FakeTimers implements ClockDeps {
  time = 1_000;
  private nextId = 1;
  readonly active = new Map<number, { fn: () => void; ms: number }>();
  started = 0;

  now = (): number => this.time;
  setInterval = (fn: () => void, ms: number): number => {
    const id = this.nextId++;
    this.active.set(id, { fn, ms });
    this.started++;
    return id;
  };
  clearInterval = (id: number): void => {
    this.active.delete(id);
  };

  advance(ms: number): void {
    this.time += ms;
    for (const { fn } of [...this.active.values()]) fn();
  }
}

Deno.test('clock does not start an interval until subscribed', () => {
  const timers = new FakeTimers();
  createClock(CLOCK_TICK_MS, timers);
  assertEquals(timers.active.size, 0);
});

Deno.test('clock emits the current time on subscribe and on every tick', () => {
  const timers = new FakeTimers();
  const clock = createClock(500, timers);
  const seen: number[] = [];
  const unsubscribe = clock.subscribe((v) => seen.push(v));

  assertEquals(seen.at(-1), 1_000);
  assertEquals(
    [...timers.active.values()].map((t) => t.ms),
    [500]
  );

  timers.advance(500);
  timers.advance(500);
  assertEquals(seen.at(-1), 2_000);
  unsubscribe();
});

Deno.test('clock shares one interval across subscribers and stops after the last unsubscribes', () => {
  const timers = new FakeTimers();
  const clock = createClock(CLOCK_TICK_MS, timers);
  const a: number[] = [];
  const b: number[] = [];

  const offA = clock.subscribe((v) => a.push(v));
  const offB = clock.subscribe((v) => b.push(v));
  assertEquals(timers.active.size, 1);
  assertEquals(timers.started, 1);

  timers.advance(CLOCK_TICK_MS);
  assertEquals(a.at(-1), 2_000);
  assertEquals(b.at(-1), 2_000);

  offA();
  assertEquals(timers.active.size, 1);
  offB();
  assertEquals(timers.active.size, 0);
});

Deno.test('clock restarts with a fresh time after going idle', () => {
  const timers = new FakeTimers();
  const clock = createClock(CLOCK_TICK_MS, timers);

  clock.subscribe(() => {})();
  timers.time = 9_000;
  assertEquals(get(clock), 9_000);
  assertEquals(timers.active.size, 0);
  assertEquals(timers.started, 2);
});

Deno.test('clock rejects a non-positive or non-finite tick', () => {
  const timers = new FakeTimers();
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assertThrows(() => createClock(bad, timers), RangeError);
  }
});
