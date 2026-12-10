import { alertStore } from '#lib/client/alerts/store.ts';
import type { PresetCategory, ScoreOverrideMap, SimulatorProfileOption } from './helpers.ts';
import { copyShareLink } from './urlState.ts';
import type { ShareLinkMode, SimulatorUrlState } from './urlState.ts';

export function resolveProfileLabel(
  qualityProfileOptions: SimulatorProfileOption[],
  profileName: string | null
): string | null {
  return profileName === null
    ? null
    : (qualityProfileOptions.find((profile) => profile.value === profileName)?.displayName ?? profileName);
}

/** Simulator state restored from the page URL on mount; unset fields keep their defaults. */
export interface SimulatorUrlHydration {
  hasAnyUrlState: boolean;
  hasTitleFromUrl: boolean;
  hasProfileFromUrl: boolean;
  releaseTitle?: string;
  singleSampleCategory?: PresetCategory;
  selectedProfileName?: string;
  comparisonProfileName?: string;
  batchRawText?: string;
  batchSampleCategory?: PresetCategory;
  scoreOverrides?: ScoreOverrideMap;
}

export function resolveUrlStateHydration(
  urlState: SimulatorUrlState,
  hasQualityProfile: (profileName: string) => boolean
): SimulatorUrlHydration {
  const hydration: SimulatorUrlHydration = { hasAnyUrlState: false, hasTitleFromUrl: false, hasProfileFromUrl: false };

  if (urlState.title) {
    hydration.releaseTitle = urlState.title;
    hydration.hasAnyUrlState = true;
    hydration.hasTitleFromUrl = true;
  }

  if (urlState.mediaType) {
    hydration.singleSampleCategory = urlState.mediaType;
    hydration.hasAnyUrlState = true;
  }

  if (urlState.profile) {
    hydration.hasAnyUrlState = true;
    if (hasQualityProfile(urlState.profile)) {
      hydration.selectedProfileName = urlState.profile;
      hydration.hasProfileFromUrl = true;
    } else {
      alertStore.add('warning', 'Profile from URL not found in this database.');
    }
  }

  if (urlState.compare) {
    hydration.hasAnyUrlState = true;
    if (hasQualityProfile(urlState.compare)) {
      hydration.comparisonProfileName = urlState.compare;
    } else {
      alertStore.add('warning', 'Comparison profile from URL not found in this database.');
    }
  }

  if (urlState.batch) {
    hydration.hasAnyUrlState = true;
    hydration.batchRawText = urlState.batch.join('\n');
  }

  if (urlState.batchMediaType) {
    hydration.hasAnyUrlState = true;
    hydration.batchSampleCategory = urlState.batchMediaType;
  }

  if (urlState.overrides) {
    hydration.hasAnyUrlState = true;
    hydration.scoreOverrides = { ...urlState.overrides };
  }

  return hydration;
}

/** Returns the parser's availability from the health endpoint, or undefined when it cannot be determined. */
export async function fetchParserAvailability(): Promise<boolean | undefined> {
  try {
    const response = await fetch('/api/v1/parser/health');
    if (!response.ok) {
      return undefined;
    }

    const payload = (await response.json()) as { parserAvailable?: boolean };
    if (typeof payload.parserAvailable === 'boolean') {
      return payload.parserAvailable;
    }
  } catch (err) {
    console.debug('Parser health check failed:', err);
  }

  return undefined;
}

export async function copySimulatorShareLink(
  mode: ShareLinkMode,
  buildShareState: () => SimulatorUrlState,
  resolveBaseUrl: () => string
) {
  const copyLabel = mode === 'safe' ? 'Safe link' : 'Full link';
  try {
    const shareState: SimulatorUrlState = {
      ...buildShareState(),
    };

    const { success, truncated } = await copyShareLink(shareState, resolveBaseUrl(), {
      mode,
    });
    if (!success) {
      alertStore.add('info', 'Could not copy to clipboard. Copy URL from the address bar.');
      return;
    }

    if (truncated) {
      alertStore.add('warning', `${copyLabel} copied. Some state was omitted to fit URL limits.`);
      return;
    }

    alertStore.add('success', `${copyLabel} copied to clipboard.`);
  } catch {
    alertStore.add('error', `Failed to generate ${copyLabel.toLowerCase()}.`);
  }
}
