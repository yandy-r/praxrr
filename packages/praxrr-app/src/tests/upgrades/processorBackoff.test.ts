/**
 * Processor-level tests for adaptive filter backoff (YAN-586): a sleeping
 * filter's scheduled turn is skipped without searching, wakes when more items
 * match, backs off after repeated empty runs, and manual runs ignore backoff.
 * The Radarr client and the persisted state are stubbed; nothing hits the network.
 */

import { BaseTest } from '../base/BaseTest.ts';
import { assert, assertEquals } from '@std/assert';
import { clearDryRunExclusions, processUpgradeConfig } from '../../lib/server/upgrades/processor.ts';
import {
  BACKOFF_EMPTY_RUN_THRESHOLD,
  createBackoffState,
  DEFAULT_BACKOFF_SETTINGS,
  type FilterBackoffState,
} from '../../lib/shared/upgrades/backoff.ts';
import { createEmptyGroup, type FilterConfig, type UpgradeConfig } from '../../lib/shared/upgrades/filters.ts';
import { RadarrClient } from '../../lib/server/utils/arr/clients/radarr.ts';
import type { RadarrMovie, RadarrRelease } from '../../lib/server/utils/arr/types.ts';
import { arrInstancesQueries, type ArrInstance } from '#db/queries/arrInstances.ts';
import { upgradeConfigsQueries } from '#db/queries/upgradeConfigs.ts';
import { upgradeRunsQueries } from '#db/queries/upgradeRuns.ts';
import { notifications } from '#lib/server/notifications/definitions/index.ts';
import { createInstance } from '../helpers/jobFixtures.ts';
import { getFilterTagLabel } from '../../lib/server/upgrades/cooldown.ts';
import { backoffMatchSignature } from '../../lib/shared/upgrades/backoff.ts';
import { db } from '#db/db.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';

const INSTANCE: ArrInstance = { ...createInstance(9586, 'radarr'), url: 'http://127.0.0.1:7878' };

const FILTER_TAG = { id: 77, label: getFilterTagLabel('Backoff Filter') };

function movie(id: number, tags: number[] = []): RadarrMovie {
  return {
    id,
    title: `Movie ${id}`,
    year: 2024,
    qualityProfileId: 1,
    hasFile: false,
    monitored: true,
    minimumAvailability: 'released',
    tags,
  } as unknown as RadarrMovie;
}

function betterRelease(): RadarrRelease {
  return {
    title: 'Better.Release',
    approved: true,
    rejected: false,
    customFormatScore: 500,
    customFormats: [],
  } as unknown as RadarrRelease;
}

function filterWith(backoff?: FilterBackoffState): FilterConfig {
  return {
    id: 'f-1',
    name: 'Backoff Filter',
    enabled: true,
    group: createEmptyGroup(),
    selector: 'oldest',
    count: 2,
    cutoff: 100,
    backoff,
  };
}

function configWith(filter: FilterConfig): UpgradeConfig {
  return {
    id: 1,
    arrInstanceId: INSTANCE.id,
    enabled: true,
    dryRun: true,
    schedule: 60,
    filterMode: 'round_robin',
    filters: [filter],
    currentFilterIndex: 0,
  };
}

function sleepingState(lastMatchedCount: number): FilterBackoffState {
  return {
    lastMatchedCount,
    emptyRunCount: BACKOFF_EMPTY_RUN_THRESHOLD,
    backoffMultiplier: 2,
    sleeping: true,
    nextRunAt: new Date(Date.now() + 60 * 60_000).toISOString(),
  };
}

interface Harness {
  saved: FilterBackoffState[];
  releaseCalls: number;
  restore: () => void;
}

/** Stub the Radarr client, persistence and notifications; `movies` and `releases` drive each run. */
function harness(movieCount: number, releases: () => RadarrRelease[], opts: { allTagged?: boolean } = {}): Harness {
  const state: Harness = { saved: [], releaseCalls: 0, restore: () => {} };
  const restores: (() => void)[] = [withNoopLogger()];
  const proto = RadarrClient.prototype as unknown as Record<string, unknown>;
  const patch = (target: Record<string, unknown>, key: string, value: unknown) => {
    const original = target[key];
    target[key] = value;
    restores.push(() => {
      target[key] = original;
    });
  };

  patch(arrInstancesQueries as unknown as Record<string, unknown>, 'getById', () => INSTANCE);
  const tags = opts.allTagged ? [FILTER_TAG.id] : [];
  patch(proto, 'getMovies', () => Promise.resolve(Array.from({ length: movieCount }, (_, i) => movie(i + 1, tags))));
  patch(proto, 'updateMovie', () => Promise.reject(new Error('Radarr unavailable')));
  patch(proto, 'getQualityProfiles', () => Promise.resolve([]));
  patch(proto, 'getMovieFiles', () => Promise.resolve([]));
  patch(proto, 'getTags', () => Promise.resolve(opts.allTagged ? [FILTER_TAG] : []));
  patch(proto, 'getReleases', () => {
    state.releaseCalls++;
    return Promise.resolve(releases());
  });
  patch(
    upgradeConfigsQueries as unknown as Record<string, unknown>,
    'updateFilterBackoff',
    (_instanceId: number, _filterId: string, _signature: string, backoff: FilterBackoffState) => {
      state.saved.push(backoff);
      return true;
    }
  );
  patch(upgradeRunsQueries as unknown as Record<string, unknown>, 'insert', () => {});
  patch(notifications as unknown as Record<string, unknown>, 'upgrade', () => ({ send: () => Promise.resolve() }));

  state.restore = () => {
    clearDryRunExclusions(INSTANCE.id);
    for (const restore of restores.reverse()) restore();
  };
  clearDryRunExclusions(INSTANCE.id);
  return state;
}

class ProcessorBackoffTest extends BaseTest {
  runTests(): void {
    this.test('sleeping filter with unchanged matches is skipped without searching', async () => {
      const h = harness(3, () => [betterRelease()]);
      try {
        const log = await processUpgradeConfig(configWith(filterWith(sleepingState(3))), INSTANCE);
        assertEquals(log.status, 'skipped');
        assertEquals(log.filter.matchedCount, 3);
        assertEquals(log.selection.actualCount, 0);
        assertEquals(h.releaseCalls, 0);
        assertEquals(h.saved.length, 1);
        assertEquals(h.saved[0].sleeping, true);
        assert(log.results.errors[0].includes('backed off 2×'));
      } finally {
        h.restore();
      }
    });

    this.test('sleeping filter wakes when more items match and resets after a productive run', async () => {
      const h = harness(4, () => [betterRelease()]);
      try {
        const log = await processUpgradeConfig(configWith(filterWith(sleepingState(3))), INSTANCE);
        assertEquals(log.status, 'success');
        assert(h.releaseCalls > 0);
        assertEquals(h.saved.at(-1), createBackoffState(4));
      } finally {
        h.restore();
      }
    });

    this.test('repeated empty runs put the filter to sleep', async () => {
      const h = harness(2, () => []);
      try {
        const almost: FilterBackoffState = { ...createBackoffState(2), emptyRunCount: BACKOFF_EMPTY_RUN_THRESHOLD - 1 };
        const log = await processUpgradeConfig(configWith(filterWith(almost)), INSTANCE);
        assertEquals(log.status, 'success');
        assertEquals(log.results.successful, 0);
        const saved = h.saved.at(-1)!;
        assertEquals(saved.sleeping, true);
        assertEquals(saved.backoffMultiplier, 2);
      } finally {
        h.restore();
      }
    });

    this.test('a filter uses its own empty-run threshold and caps', async () => {
      const h = harness(2, () => []);
      try {
        const filter: FilterConfig = {
          ...filterWith(),
          backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, emptyRunThreshold: 1, maxDelayMinutes: 60 },
        };
        const before = Date.now();
        await processUpgradeConfig(configWith(filter), INSTANCE);
        const saved = h.saved.at(-1)!;
        assertEquals(saved.sleeping, true);
        const waitMs = Date.parse(saved.nextRunAt!) - before;
        assert(waitMs >= 60 * 60_000 && waitMs < 61 * 60_000, `unexpected wait ${waitMs}`);
      } finally {
        h.restore();
      }
    });

    this.test('backoff turned off runs a sleeping filter and never puts it to sleep', async () => {
      const h = harness(3, () => []);
      try {
        const filter: FilterConfig = {
          ...filterWith({ ...sleepingState(3), emptyRunCount: 10 }),
          backoffSettings: { ...DEFAULT_BACKOFF_SETTINGS, enabled: false },
        };
        const log = await processUpgradeConfig(configWith(filter), INSTANCE);
        assertEquals(log.status, 'success');
        assert(h.releaseCalls > 0);
        assertEquals(h.saved.at(-1), createBackoffState(3));
      } finally {
        h.restore();
      }
    });

    this.test('a failed cooldown reset leaves backoff state alone', async () => {
      const h = harness(2, () => [], { allTagged: true });
      try {
        const almost: FilterBackoffState = { ...createBackoffState(2), emptyRunCount: BACKOFF_EMPTY_RUN_THRESHOLD - 1 };
        const log = await processUpgradeConfig(configWith(filterWith(almost)), INSTANCE);
        assertEquals(log.filter.afterCooldown, 0);
        assertEquals(h.saved.length, 0);
      } finally {
        h.restore();
      }
    });

    this.test('updateFilterBackoff ignores writes for edited or deleted filters', () => {
      const stored = filterWith();
      const writes: unknown[][] = [];
      const originalGet = upgradeConfigsQueries.getByArrInstanceId;
      const originalExecute = db.execute;
      upgradeConfigsQueries.getByArrInstanceId = () => configWith(stored);
      (db as unknown as { execute: (...args: unknown[]) => number }).execute = (...args: unknown[]) => {
        writes.push(args);
        return 1;
      };
      try {
        const next = createBackoffState(5);
        const edited = { ...stored, cutoff: 50 };
        assertEquals(
          upgradeConfigsQueries.updateFilterBackoff(INSTANCE.id, stored.id, backoffMatchSignature(edited), next),
          false
        );
        assertEquals(
          upgradeConfigsQueries.updateFilterBackoff(INSTANCE.id, 'gone', backoffMatchSignature(stored), next),
          false
        );
        assertEquals(writes.length, 0);
        assertEquals(
          upgradeConfigsQueries.updateFilterBackoff(INSTANCE.id, stored.id, backoffMatchSignature(stored), next),
          true
        );
        const savedFilters = JSON.parse(writes[0][1] as string) as FilterConfig[];
        assertEquals(savedFilters[0].backoff, next);
      } finally {
        upgradeConfigsQueries.getByArrInstanceId = originalGet;
        (db as unknown as { execute: unknown }).execute = originalExecute;
      }
    });

    this.test('manual runs ignore backoff', async () => {
      const h = harness(3, () => [betterRelease()]);
      try {
        const log = await processUpgradeConfig(configWith(filterWith(sleepingState(3))), INSTANCE, true);
        assertEquals(log.status, 'success');
        assert(h.releaseCalls > 0);
        assertEquals(h.saved.at(-1)?.sleeping, false);
      } finally {
        h.restore();
      }
    });
  }
}

const processorBackoffTest = new ProcessorBackoffTest();
processorBackoffTest.runTests();
