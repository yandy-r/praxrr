/**
 * Tests for adaptive upgrade-filter backoff (shared/upgrades/backoff.ts):
 * sleep, wake, cap and reset transitions, plus server-owned state carry-over.
 */

import { BaseTest } from '../base/BaseTest.ts';
import { assertEquals } from '@std/assert';
import {
  BACKOFF_EMPTY_RUN_THRESHOLD,
  BACKOFF_MAX_DELAY_MINUTES,
  BACKOFF_MAX_MULTIPLIER,
  BACKOFF_SETTING_LIMITS,
  carryOverBackoff,
  createBackoffState,
  DEFAULT_BACKOFF_SETTINGS,
  describeBackoff,
  evaluateBackoffGate,
  readBackoffState,
  recordFilterRun,
  resolveBackoffSettings,
  validateBackoffSettings,
  type FilterBackoffSettings,
  type FilterBackoffState,
} from '../../lib/shared/upgrades/backoff.ts';
import { createEmptyFilterConfig, type FilterConfig } from '../../lib/shared/upgrades/filters.ts';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const SCHEDULE = 60;
const empty = { matchedCount: 30, afterCooldown: 0, upgradesFound: 0 };
const productive = { matchedCount: 30, afterCooldown: 10, upgradesFound: 2 };

function runEmpty(times: number, start: FilterBackoffState = createBackoffState()): FilterBackoffState {
  let state = start;
  for (let i = 0; i < times; i++) state = recordFilterRun(state, empty, SCHEDULE, NOW);
  return state;
}

function runEmptyWith(
  times: number,
  overrides: Partial<FilterBackoffSettings>,
  schedule = SCHEDULE
): FilterBackoffState {
  const settings = { ...DEFAULT_BACKOFF_SETTINGS, ...overrides };
  let state = createBackoffState();
  for (let i = 0; i < times; i++) state = recordFilterRun(state, empty, schedule, NOW, settings);
  return state;
}

function minutesFromNow(iso: string | null): number {
  return (Date.parse(iso ?? '') - NOW.getTime()) / 60_000;
}

class BackoffTest extends BaseTest {
  runTests(): void {
    this.test('stays awake below the empty-run threshold', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD - 1);
      assertEquals(state.sleeping, false);
      assertEquals(state.emptyRunCount, BACKOFF_EMPTY_RUN_THRESHOLD - 1);
      assertEquals(state.backoffMultiplier, 1);
    });

    this.test('sleeps at the threshold with a 2x window', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD);
      assertEquals(state.sleeping, true);
      assertEquals(state.backoffMultiplier, 2);
      assertEquals(minutesFromNow(state.nextRunAt), SCHEDULE * 2);
      assertEquals(state.lastMatchedCount, 30);
    });

    this.test('searched-but-no-upgrade counts as empty', () => {
      let state = createBackoffState();
      for (let i = 0; i < BACKOFF_EMPTY_RUN_THRESHOLD; i++) {
        state = recordFilterRun(state, { matchedCount: 5, afterCooldown: 5, upgradesFound: 0 }, SCHEDULE, NOW);
      }
      assertEquals(state.sleeping, true);
    });

    this.test('doubles on each further empty run', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD + 2);
      assertEquals(state.backoffMultiplier, 8);
      assertEquals(minutesFromNow(state.nextRunAt), SCHEDULE * 8);
    });

    this.test('caps the multiplier', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD + 20);
      assertEquals(state.backoffMultiplier, BACKOFF_MAX_MULTIPLIER);
    });

    this.test('caps the delay for long base schedules', () => {
      let state = createBackoffState();
      for (let i = 0; i < BACKOFF_EMPTY_RUN_THRESHOLD + 5; i++) state = recordFilterRun(state, empty, 1440, NOW);
      assertEquals(minutesFromNow(state.nextRunAt), BACKOFF_MAX_DELAY_MINUTES);
    });

    this.test('a productive run resets everything', () => {
      const state = recordFilterRun(runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD + 3), productive, SCHEDULE, NOW);
      assertEquals(state, createBackoffState(30));
    });

    this.test('gate runs awake filters', () => {
      assertEquals(evaluateBackoffGate(createBackoffState(10), 10, NOW), { action: 'run', woke: false });
    });

    this.test('gate skips a sleeping filter inside its window', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD);
      const gate = evaluateBackoffGate(state, 30, NOW);
      assertEquals(gate.action, 'skip');
    });

    this.test('gate wakes a sleeping filter when more items match', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD);
      assertEquals(evaluateBackoffGate(state, 31, NOW), { action: 'run', woke: true });
    });

    this.test('gate tracks drops so a later rise still wakes', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD);
      const gate = evaluateBackoffGate(state, 25, NOW);
      if (gate.action !== 'skip') throw new Error('expected skip');
      assertEquals(gate.state.lastMatchedCount, 25);
      assertEquals(evaluateBackoffGate(gate.state, 26, NOW), { action: 'run', woke: true });
    });

    this.test('gate runs once the window has passed', () => {
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD);
      const later = new Date(NOW.getTime() + SCHEDULE * 2 * 60_000);
      assertEquals(evaluateBackoffGate(state, 30, later), { action: 'run', woke: false });
    });

    this.test('readBackoffState tolerates missing and malformed state', () => {
      assertEquals(readBackoffState(undefined), createBackoffState());
      const bad = { emptyRunCount: -1, backoffMultiplier: 9999, sleeping: 'yes', nextRunAt: 5 } as unknown;
      const state = readBackoffState(bad as Partial<FilterBackoffState>);
      assertEquals(state.emptyRunCount, 0);
      assertEquals(state.backoffMultiplier, BACKOFF_SETTING_LIMITS.maxMultiplier.max);
      assertEquals(state.sleeping, false);
      assertEquals(state.nextRunAt, null);
    });

    this.test('carryOverBackoff keeps stored state and ignores client copies', () => {
      const stored: FilterConfig = { ...createEmptyFilterConfig('A'), backoff: runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD) };
      const forged = { ...createBackoffState(), emptyRunCount: 99 };
      const incoming: FilterConfig[] = [
        { ...stored, name: 'A renamed', backoff: forged },
        { ...createEmptyFilterConfig('New'), backoff: forged },
      ];
      const [kept, fresh] = carryOverBackoff(incoming, [stored]);
      assertEquals(kept.name, 'A renamed');
      assertEquals(kept.backoff, stored.backoff);
      assertEquals(fresh.backoff, undefined);
    });

    this.test('carryOverBackoff drops state when matching settings change', () => {
      const stored: FilterConfig = { ...createEmptyFilterConfig('A'), backoff: runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD) };
      const [edited] = carryOverBackoff([{ ...stored, cutoff: 50 }], [stored]);
      assertEquals(edited.backoff, undefined);
    });

    this.test('carryOverBackoff resetAll drops every state', () => {
      const stored: FilterConfig = { ...createEmptyFilterConfig('A'), backoff: runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD) };
      const [kept] = carryOverBackoff([stored], [stored], { resetAll: true });
      assertEquals(kept.backoff, undefined);
    });

    this.test('defaults are 3 empty runs, 64x and 7 days', () => {
      assertEquals(resolveBackoffSettings(undefined), {
        enabled: true,
        emptyRunThreshold: 3,
        maxMultiplier: 64,
        maxDelayMinutes: 10_080,
      });
    });

    this.test('a custom threshold decides when the filter sleeps', () => {
      assertEquals(runEmptyWith(1, { emptyRunThreshold: 1 }).sleeping, true);
      assertEquals(runEmptyWith(4, { emptyRunThreshold: 5 }).sleeping, false);
      const state = runEmptyWith(5, { emptyRunThreshold: 5 });
      assertEquals(state.sleeping, true);
      assertEquals(state.backoffMultiplier, 2);
    });

    this.test('custom caps bound the multiplier and the wait', () => {
      assertEquals(runEmptyWith(20, { maxMultiplier: 10 }).backoffMultiplier, 10);
      assertEquals(minutesFromNow(runEmptyWith(20, { maxMultiplier: 10 }).nextRunAt), SCHEDULE * 10);
      assertEquals(minutesFromNow(runEmptyWith(20, { maxDelayMinutes: 180 }).nextRunAt), 180);
    });

    this.test('caps above the defaults are honored and survive a re-read', () => {
      const state = runEmptyWith(20, { maxMultiplier: 1440, maxDelayMinutes: 43_200 }, 30);
      assertEquals(state.backoffMultiplier, 1440);
      assertEquals(minutesFromNow(state.nextRunAt), 43_200);
      assertEquals(readBackoffState(state), state);
    });

    this.test('backoff turned off never sleeps', () => {
      assertEquals(runEmptyWith(20, { enabled: false }), createBackoffState(30));
    });

    this.test('resolveBackoffSettings replaces only unusable values', () => {
      const bad = { enabled: false, emptyRunThreshold: 0, maxMultiplier: 'x', maxDelayMinutes: 120 } as unknown;
      assertEquals(resolveBackoffSettings(bad as Partial<FilterBackoffSettings>), {
        ...DEFAULT_BACKOFF_SETTINGS,
        enabled: false,
        maxDelayMinutes: 120,
      });
    });

    this.test('validateBackoffSettings accepts absent and in-range settings', () => {
      assertEquals(validateBackoffSettings(undefined), null);
      assertEquals(validateBackoffSettings(DEFAULT_BACKOFF_SETTINGS), null);
      for (const bound of ['min', 'max'] as const) {
        assertEquals(
          validateBackoffSettings({
            enabled: true,
            emptyRunThreshold: BACKOFF_SETTING_LIMITS.emptyRunThreshold[bound],
            maxMultiplier: BACKOFF_SETTING_LIMITS.maxMultiplier[bound],
            maxDelayMinutes: BACKOFF_SETTING_LIMITS.maxDelayMinutes[bound],
          }),
          null
        );
      }
    });

    this.test('validateBackoffSettings rejects bad shapes and out-of-range values', () => {
      const rejected: unknown[] = [
        null,
        'off',
        {},
        { ...DEFAULT_BACKOFF_SETTINGS, enabled: 'yes' },
        { ...DEFAULT_BACKOFF_SETTINGS, emptyRunThreshold: 0 },
        { ...DEFAULT_BACKOFF_SETTINGS, emptyRunThreshold: 2.5 },
        { ...DEFAULT_BACKOFF_SETTINGS, maxMultiplier: 1 },
        { ...DEFAULT_BACKOFF_SETTINGS, maxDelayMinutes: 43_201 },
        { ...DEFAULT_BACKOFF_SETTINGS, maxDelayMinutes: undefined },
      ];
      for (const settings of rejected) assertEquals(typeof validateBackoffSettings(settings), 'string');
    });

    this.test('carryOverBackoff keeps state for explicit defaults, drops it when backoff settings change', () => {
      const stored: FilterConfig = { ...createEmptyFilterConfig('A'), backoff: runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD) };
      const [same] = carryOverBackoff([{ ...stored, backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS } }], [stored]);
      assertEquals(same.backoff, stored.backoff);
      for (const change of [
        { enabled: false },
        { emptyRunThreshold: 4 },
        { maxMultiplier: 8 },
        { maxDelayMinutes: 60 },
      ]) {
        const backoffSettings = { ...DEFAULT_BACKOFF_SETTINGS, ...change };
        const [edited] = carryOverBackoff([{ ...stored, backoffSettings }], [stored]);
        assertEquals(edited.backoff, undefined);
        assertEquals(edited.backoffSettings, backoffSettings);
      }
    });

    this.test('describeBackoff labels sleeping filters only', () => {
      assertEquals(describeBackoff(createBackoffState(), NOW), null);
      const state = runEmpty(BACKOFF_EMPTY_RUN_THRESHOLD + 2);
      assertEquals(describeBackoff(state, NOW), 'Backed off 8× — next run in 8h');
    });
  }
}

const backoffTest = new BackoffTest();
backoffTest.runTests();
