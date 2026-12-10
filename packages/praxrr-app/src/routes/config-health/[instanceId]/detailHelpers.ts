import type { components } from '#api/v1.d.ts';
import type { WireCriterion } from '#server/health/responses.ts';
import type { TrendFilterSelection } from './components/TrendFilters.svelte';

export type ConfigHealthTrendsResponse = components['schemas']['ConfigHealthTrendsResponse'];
export type ErrorResponse = { error: string };

export const TREND_TIME_ZONE = 'UTC';
export const DEFAULT_TREND_FILTER: TrendFilterSelection = {
  range: '30',
  days: 30,
  from: null,
  to: null,
  profile: null,
};

export function formatWhen(iso: string | null): string {
  if (!iso) return 'Never';
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? 'Never' : parsed.toLocaleString();
}

export function formatScore(score: number | null): string {
  return score === null ? '—' : String(score);
}

export function formatContribution(criterion: WireCriterion): string {
  if (criterion.score === null) return 'Not evaluated';
  return `+${criterion.contribution} pts`;
}

export function trendRequestUrl(instanceId: number, filter: TrendFilterSelection): string {
  const params = new URLSearchParams();
  if (filter.days !== null) params.set('days', String(filter.days));
  if (filter.range === 'custom' && filter.from !== null) params.set('from', filter.from);
  if (filter.range === 'custom' && filter.to !== null) params.set('to', filter.to);
  if (filter.profile !== null) params.set('profile', filter.profile);
  const query = params.toString();
  return `/api/v1/config-health/${instanceId}/trends${query ? `?${query}` : ''}`;
}

export function appliedRangeText(result: ConfigHealthTrendsResponse, filter: TrendFilterSelection): string {
  const from = result.normalizedFilter.from ?? 'earliest retained evidence';
  const to = result.normalizedFilter.to;
  if (filter.range === 'all') return `All retained history through ${to}`;
  if (filter.days !== null) return `Last ${filter.days} days (${from} through ${to})`;
  return `${from} through ${to}`;
}

export function retentionText(result: ConfigHealthTrendsResponse): string {
  const countPolicy =
    result.retention.maxEntries > 0
      ? `${result.retention.maxEntries} snapshots across all instances`
      : 'no configured snapshot-count cap';
  const earliest = result.retention.oldestAvailableAt ?? 'none in this selection';
  return `Current policy retains up to ${result.retention.days} days and ${countPolicy}. Earliest evidence shown here: ${earliest}. Older evidence may have been pruned; this view cannot identify which policy removed it.`;
}

export function engineContextText(result: ConfigHealthTrendsResponse): string {
  const storedVersions = [...new Set(result.engineBoundaries.map((boundary) => boundary.engineVersion))];
  const history = storedVersions.length > 0 ? storedVersions.map((version) => `v${version}`).join(', ') : 'none';
  return `Current engine v${result.currentEngineVersion}. Stored versions in this selection: ${history}. Engine boundaries separate comparable runs; no cross-version delta is inferred.`;
}
