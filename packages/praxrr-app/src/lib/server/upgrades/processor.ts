/**
 * Main orchestrator for processing upgrade configs
 * Coordinates fetching, filtering, selection, and searching
 */

import type { RadarrClient } from '#lib/server/utils/arr/clients/radarr.ts';
import type { ArrInstance } from '#lib/server/db/queries/arrInstances.ts';
import type { FilterConfig, UpgradeConfig } from '#shared/upgrades/filters.ts';
import { evaluateGroup } from '#shared/upgrades/filters.ts';
import { getSelector } from '#shared/upgrades/selectors.ts';
import type { UpgradeItem, UpgradeJobLog, UpgradeSelectionItem } from './types.ts';
import { normalizeRadarrItems } from './normalize.ts';
import {
  applyFilterTagToMovies,
  clearFilterTagFromItems,
  filterByFilterTag,
  getFilterTagLabel,
  isFilterExhausted,
  resetFilterCooldown,
} from './cooldown.ts';
import { logFilterBackoff, logUpgradeError, logUpgradeRun, logUpgradeSkipped } from './logger.ts';
import {
  backoffMatchSignature,
  createBackoffState,
  describeBackoff,
  evaluateBackoffGate,
  readBackoffState,
  recordFilterRun,
  resolveBackoffSettings,
  type FilterBackoffState,
} from '#shared/upgrades/backoff.ts';
import { upgradeConfigsQueries } from '#db/queries/upgradeConfigs.ts';
import { notifications } from '#lib/server/notifications/definitions/index.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import { logger } from '#logger/logger.ts';

/**
 * In-memory cache for dry run exclusions
 * Tracks items "searched" in dry run mode to avoid selecting the same items repeatedly
 * Map<instanceId, { items: Set<itemId>, timestamp: number }>
 */
const dryRunExclusions = new Map<number, { items: Set<number>; timestamp: number }>();
const DRY_RUN_EXCLUSION_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Get excluded item IDs for dry run, auto-clearing stale entries
 */
function getDryRunExclusions(instanceId: number): Set<number> {
  const entry = dryRunExclusions.get(instanceId);
  if (!entry) return new Set();

  if (Date.now() - entry.timestamp > DRY_RUN_EXCLUSION_TTL_MS) {
    dryRunExclusions.delete(instanceId);
    return new Set();
  }

  return entry.items;
}

/**
 * Add items to dry run exclusion cache
 */
function addDryRunExclusions(instanceId: number, itemIds: number[]): void {
  const existing = getDryRunExclusions(instanceId);
  for (const id of itemIds) {
    existing.add(id);
  }
  dryRunExclusions.set(instanceId, { items: existing, timestamp: Date.now() });
}

/**
 * Clear dry run exclusions for an instance
 * @returns Array of item IDs that were cleared
 */
export function clearDryRunExclusions(instanceId: number): number[] {
  const entry = dryRunExclusions.get(instanceId);
  const clearedIds = entry ? Array.from(entry.items) : [];
  dryRunExclusions.delete(instanceId);
  return clearedIds;
}

/**
 * Send upgrade notification (manager handles service filtering, delivery and history)
 */
async function sendUpgradeNotification(log: UpgradeJobLog, manual: boolean): Promise<void> {
  // Only notify if there were items searched
  if (log.selection.actualCount > 0) {
    await notifications.upgrade({ log, manual }).send();
  }
}

/**
 * Filters to try in this run, in order. Round robin starts at the current
 * filter and goes once around the rest, so a backed-off filter can pass its
 * turn on; random mode picks a single filter.
 */
function getCandidateFilters(config: UpgradeConfig): FilterConfig[] {
  const enabledFilters = config.filters.filter((f) => f.enabled);

  if (enabledFilters.length === 0) {
    return [];
  }

  if (config.filterMode === 'random') {
    const randomIndex = Math.floor(Math.random() * enabledFilters.length);
    return [enabledFilters[randomIndex]];
  }

  // Round robin
  const index = config.currentFilterIndex % enabledFilters.length;
  return [...enabledFilters.slice(index), ...enabledFilters.slice(0, index)];
}

/**
 * Create an empty/skipped job log
 */
function createSkippedLog(config: UpgradeConfig, instance: ArrInstance, reason: string): UpgradeJobLog {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    configId: config.id ?? 0,
    instanceId: instance.id,
    instanceName: instance.name,
    startedAt: now,
    completedAt: now,
    status: 'skipped',
    config: {
      schedule: config.schedule,
      filterMode: config.filterMode,
      selectedFilter: '',
      dryRun: config.dryRun,
    },
    library: {
      totalItems: 0,
      fetchDurationMs: 0,
    },
    filter: {
      id: '',
      name: '',
      rules: { type: 'group', match: 'all', children: [] },
      matchedCount: 0,
      afterCooldown: 0,
      dryRunExcluded: 0,
    },
    selection: {
      method: '',
      requestedCount: 0,
      actualCount: 0,
      items: [] as UpgradeSelectionItem[],
    },
    results: {
      searchesTriggered: 0,
      successful: 0,
      failed: 0,
      errors: [reason],
    },
  };
}

/**
 * Persist a filter's backoff state; a failure here must not fail the run.
 */
async function saveFilterBackoff(
  config: UpgradeConfig,
  filter: FilterConfig,
  state: FilterBackoffState
): Promise<void> {
  try {
    upgradeConfigsQueries.updateFilterBackoff(config.arrInstanceId, filter.id, backoffMatchSignature(filter), state, {
      dryRun: config.dryRun,
      backoff: filter.backoff,
    });
  } catch (error) {
    // Best effort: losing one update only delays backoff by a run.
    await logger.warn(`Failed to save backoff state for filter "${filter.name}"`, {
      source: 'UpgradeProcessor',
      meta: { instanceId: config.arrInstanceId, filterId: filter.id, error },
    });
  }
}

/**
 * Process a single upgrade config for an arr instance
 */
export async function processUpgradeConfig(
  config: UpgradeConfig,
  instance: ArrInstance,
  manual: boolean = false
): Promise<UpgradeJobLog> {
  const startedAt = new Date();
  const logId = crypto.randomUUID();

  const candidates = getCandidateFilters(config);

  if (candidates.length === 0) {
    const log = createSkippedLog(config, instance, 'No enabled filters');
    await logUpgradeSkipped(instance.id, instance.name, 'No enabled filters');
    return log;
  }

  let filter = candidates[0];
  const client = (await getArrInstanceClient('radarr', instance.id, instance.url)) as RadarrClient;

  try {
    const fetchStart = Date.now();
    const [movies, profiles] = await Promise.all([client.getMovies(), client.getQualityProfiles()]);

    const movieIdsWithFiles = movies.filter((m) => m.hasFile).map((m) => m.id);
    const movieFiles = await client.getMovieFiles(movieIdsWithFiles);
    const fetchDurationMs = Date.now() - fetchStart;

    const movieFileMap = new Map(movieFiles.map((mf) => [mf.movieId, mf]));
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    const tags = await client.getTags();
    const tagMap = new Map(tags.map((t) => [t.id, t.label]));

    const matchItems = (candidate: FilterConfig): UpgradeItem[] =>
      normalizeRadarrItems(movies, movieFileMap, profileMap, candidate.cutoff, tagMap).filter((item) =>
        evaluateGroup(item as unknown as Record<string, unknown>, candidate.group)
      );
    const readState = (candidate: FilterConfig): FilterBackoffState =>
      resolveBackoffSettings(candidate.backoffSettings).enabled
        ? readBackoffState(candidate.backoff)
        : createBackoffState();

    let matchedItems = matchItems(filter);
    let backoffState = readState(filter);

    // Adaptive backoff: a sleeping filter's scheduled turn only checks whether
    // more items match now, then passes to the next candidate. Manual runs
    // always go ahead, and so does a filter with backoff turned off.
    if (!manual) {
      const skipReasons: string[] = [];
      const firstMatchedCount = matchedItems.length;
      let gate = evaluateBackoffGate(backoffState, matchedItems.length);

      while (gate.action === 'skip') {
        await saveFilterBackoff(config, filter, gate.state);
        const reason = `Filter "${filter.name}" ${describeBackoff(gate.state)?.toLowerCase() ?? 'is backed off'}`;
        await logUpgradeSkipped(instance.id, instance.name, reason);
        skipReasons.push(reason);

        const next = candidates[skipReasons.length];
        if (!next) {
          // Every candidate is asleep: report the filter whose turn it was.
          const [first] = candidates;
          const log = createSkippedLog(config, instance, reason);
          log.id = logId;
          log.startedAt = startedAt.toISOString();
          log.config.selectedFilter = first.name;
          log.library = { totalItems: movies.length, fetchDurationMs };
          log.filter = { ...log.filter, id: first.id, name: first.name, rules: first.group };
          log.filter.matchedCount = firstMatchedCount;
          log.results.errors = skipReasons;
          return log;
        }

        filter = next;
        matchedItems = matchItems(filter);
        backoffState = readState(filter);
        gate = evaluateBackoffGate(backoffState, matchedItems.length);
      }

      if (gate.woke) {
        await logFilterBackoff(
          instance.name,
          `Filter "${filter.name}" woke up: ${matchedItems.length} items match (was ${backoffState.lastMatchedCount})`
        );
        backoffState = createBackoffState(backoffState.lastMatchedCount);
      }
    }

    // Filter by filter-level tag (items already searched by this filter)
    // First check if filter is exhausted - if so, reset the cooldown
    let cooldownResetFailed = false;
    if (isFilterExhausted(matchedItems, tags, filter.name)) {
      const resetResult = await resetFilterCooldown(client, filter.name);
      cooldownResetFailed = resetResult.failed > 0;
      if (resetResult.reset > 0 && resetResult.tagId !== undefined) {
        // The reset untagged movies in Radarr, but matchedItems still hold the
        // pre-reset snapshot. Strip the tag in memory so this run can select them.
        clearFilterTagFromItems(matchedItems, resetResult.tagId, resetResult.resetMovieIds);
      }
    }

    const afterCooldownItems = filterByFilterTag(matchedItems, tags, filter.name);
    const afterCooldownCount = afterCooldownItems.length;

    // If dry run, also exclude items from previous dry runs
    let availableItems = afterCooldownItems;
    let dryRunExcludedCount = 0;
    if (config.dryRun) {
      const excluded = getDryRunExclusions(instance.id);
      if (excluded.size > 0) {
        availableItems = afterCooldownItems.filter((item) => !excluded.has(item.id));
        dryRunExcludedCount = afterCooldownCount - availableItems.length;
      }
    }

    const selector = getSelector<UpgradeItem>(filter.selector);
    const selectedItems: UpgradeItem[] = selector
      ? selector.select(availableItems, filter.count)
      : availableItems.slice(0, filter.count);

    // Trigger search if we have items (skip if dry run)
    let searchesTriggered = 0;
    let successful = 0;
    let failed = 0;
    const errors: string[] = [];
    const isDryRun = config.dryRun;
    const selectionItems: UpgradeSelectionItem[] = [];

    // Helper to get original file info
    const getOriginalFile = (item: UpgradeItem) => {
      const movieFile = movieFileMap.get(item.id);
      return {
        fileName: movieFile?.relativePath?.split('/').pop() ?? 'Unknown',
        formats: movieFile?.customFormats.map((cf) => cf.name) ?? [],
        score: item.score,
      };
    };

    if (selectedItems.length > 0) {
      if (isDryRun) {
        // Dry run - use interactive search to preview what WOULD be grabbed

        // Track selected items to exclude from future dry runs
        addDryRunExclusions(
          instance.id,
          selectedItems.map((item) => item.id)
        );

        // Get score comparisons using interactive search (dry run preview)
        for (const item of selectedItems) {
          const original = getOriginalFile(item);
          try {
            const releases = await client.getReleases(item.id);
            // Find best approved release (not rejected)
            const bestRelease = releases.find((r) => r.approved && !r.rejected);

            if (bestRelease && bestRelease.customFormatScore > item.score) {
              selectionItems.push({
                id: item.id,
                title: item.title,
                original,
                upgrade: {
                  release: bestRelease.title,
                  formats: bestRelease.customFormats.map((cf) => cf.name),
                  score: bestRelease.customFormatScore,
                },
                scoreDelta: bestRelease.customFormatScore - item.score,
              });
              successful++;
            } else {
              // No upgrade available
              selectionItems.push({
                id: item.id,
                title: item.title,
                original,
                upgrade: null,
                scoreDelta: null,
              });
            }
            searchesTriggered++;
          } catch (error) {
            // If getReleases fails for an item, still record it without upgrade info
            selectionItems.push({
              id: item.id,
              title: item.title,
              original,
              upgrade: null,
              scoreDelta: null,
            });
            failed++;
            errors.push(
              `Failed to get releases for ${item.title}: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
      } else {
        // Live mode - trigger search, wait for completion, check queue
        try {
          const movieIds = selectedItems.map((item) => item.id);

          const searchCommand = await client.searchMovies(movieIds);
          await client.waitForCommand(searchCommand.id);
          searchesTriggered = movieIds.length;

          // Small delay for queue to populate
          await new Promise((r) => setTimeout(r, 2000));

          const queue = await client.getQueue(movieIds);
          const queueMap = new Map(queue.map((q) => [q.movieId, q]));

          for (const item of selectedItems) {
            const original = getOriginalFile(item);
            const grabbed = queueMap.get(item.id);
            if (grabbed) {
              selectionItems.push({
                id: item.id,
                title: item.title,
                original,
                upgrade: {
                  release: grabbed.title,
                  formats: grabbed.customFormats.map((cf) => cf.name),
                  score: grabbed.customFormatScore,
                },
                scoreDelta: grabbed.customFormatScore - original.score,
              });
              successful++;
            } else {
              selectionItems.push({
                id: item.id,
                title: item.title,
                original,
                upgrade: null,
                scoreDelta: null,
              });
            }
          }

          const tagLabel = getFilterTagLabel(filter.name);
          const filterTag = await client.getOrCreateTag(tagLabel);
          const tagResult = await applyFilterTagToMovies(
            client,
            selectedItems.map((item) => item._raw),
            filterTag.id
          );

          failed = tagResult.failed;
          errors.push(...tagResult.errors);
        } catch (error) {
          failed = selectedItems.length;
          errors.push(`Search failed: ${error instanceof Error ? error.message : String(error)}`);

          // Still populate selection items even on failure
          for (const item of selectedItems) {
            selectionItems.push({
              id: item.id,
              title: item.title,
              original: getOriginalFile(item),
              upgrade: null,
              scoreDelta: null,
            });
          }
        }
      }
    }

    const completedAt = new Date();
    const log: UpgradeJobLog = {
      id: logId,
      configId: config.id ?? 0,
      instanceId: instance.id,
      instanceName: instance.name,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      status: failed > 0 && successful === 0 ? 'failed' : failed > 0 ? 'partial' : 'success',
      config: {
        schedule: config.schedule,
        filterMode: config.filterMode,
        selectedFilter: filter.name,
        dryRun: isDryRun,
      },
      library: {
        totalItems: movies.length,
        fetchDurationMs,
      },
      filter: {
        id: filter.id,
        name: filter.name,
        rules: filter.group,
        matchedCount: matchedItems.length,
        afterCooldown: afterCooldownCount,
        dryRunExcluded: dryRunExcludedCount,
      },
      selection: {
        method: filter.selector,
        requestedCount: filter.count,
        actualCount: selectedItems.length,
        items: selectionItems,
      },
      results: {
        searchesTriggered,
        successful,
        failed,
        errors,
      },
    };

    await logUpgradeRun(log);

    // Errors (including a failed cooldown reset) are not evidence of an empty
    // filter, so they leave backoff state alone.
    if (log.status === 'success' && !cooldownResetFailed) {
      const next = recordFilterRun(
        backoffState,
        { matchedCount: matchedItems.length, afterCooldown: afterCooldownCount, upgradesFound: successful },
        config.schedule,
        new Date(),
        resolveBackoffSettings(filter.backoffSettings)
      );
      await saveFilterBackoff(config, filter, next);
      if (next.sleeping && next.backoffMultiplier !== backoffState.backoffMultiplier) {
        await logFilterBackoff(
          instance.name,
          `Filter "${filter.name}" backing off: ${backoffState.backoffMultiplier}× → ${next.backoffMultiplier}× (${next.emptyRunCount} empty runs)`
        );
      } else if (backoffState.backoffMultiplier > 1 && !next.sleeping) {
        await logFilterBackoff(instance.name, `Filter "${filter.name}" found upgrades; backoff reset`);
      }
    }

    await sendUpgradeNotification(log, manual);

    return log;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await logUpgradeError(instance.id, instance.name, errorMessage);

    const log = createSkippedLog(config, instance, errorMessage);
    log.id = logId;
    log.startedAt = startedAt.toISOString();
    log.completedAt = new Date().toISOString();
    log.status = 'failed';
    log.config.selectedFilter = filter.name;
    log.filter.id = filter.id;
    log.filter.name = filter.name;

    return log;
  } finally {
    client.close();
  }
}
