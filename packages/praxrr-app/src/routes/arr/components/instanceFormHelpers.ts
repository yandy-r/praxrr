import { alertStore } from '#alerts/store.ts';
import {
  ARR_APP_OPTIONS,
  type ArrAppType,
  type ArrSyncSurface,
  type ArrWorkflowSurface,
} from '#shared/arr/capabilities.ts';

// Parse persisted tag values from either JSON array payloads or legacy comma-separated strings.
export const parseTags = (tagsValue: string | string[] | null | undefined): string[] => {
  if (!tagsValue) return [];
  if (Array.isArray(tagsValue)) {
    return tagsValue
      .filter((tag): tag is string => typeof tag === 'string')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
  }

  if (typeof tagsValue !== 'string') {
    return [];
  }

  const trimmed = tagsValue.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0);
    }
  } catch {
    // Fall back to legacy comma-separated representation.
  }

  return trimmed
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
};

// Options for dropdowns
export const typeOptions = ARR_APP_OPTIONS.map((option) => ({ value: option.value, label: option.label }));

export const enabledOptions = [
  { value: 'true', label: 'Enabled' },
  { value: 'false', label: 'Disabled' },
];

export const downstreamWorkflowSurfaces: ArrWorkflowSurface[] = ['library', 'releases', 'rename', 'upgrades'];
export const downstreamSyncSurfaces: ArrSyncSurface[] = [
  'quality_profiles',
  'custom_formats',
  'delay_profiles',
  'media_management',
];
export const workflowLabels: Record<ArrWorkflowSurface, string> = {
  instances: 'Settings',
  library: 'Library',
  releases: 'Releases',
  rename: 'Rename',
  upgrades: 'Upgrades',
};
export const syncLabels: Record<ArrSyncSurface, string> = {
  quality_profiles: 'Quality Profiles',
  custom_formats: 'Custom Formats',
  delay_profiles: 'Delay Profiles',
  metadata_profiles: 'Metadata Profiles',
  media_management: 'Media Management',
};
export const appPorts: Record<ArrAppType, number> = {
  radarr: 7878,
  sonarr: 8989,
  lidarr: 8686,
};
export const defaultAppType = ARR_APP_OPTIONS[0]!.value;
export const defaultUrlHint = `Use container name if on the same Docker network, e.g. http://${defaultAppType}:${appPorts[defaultAppType]}`;
export const externalUrlHints: Record<ArrAppType, string> = {
  radarr: 'https://radarr.example.com',
  sonarr: 'https://sonarr.example.com',
  lidarr: 'https://lidarr.example.com',
};

export function joinLabels(labels: string[]): string {
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export async function copyApiKeyToClipboard(apiKey: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(apiKey);
      alertStore.add('success', 'API key copied to clipboard');
      return;
    }

    // Fallback for non-secure contexts (e.g. http://custom-host:port)
    const textArea = document.createElement('textarea');
    textArea.value = apiKey;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.top = '-9999px';
    textArea.style.left = '-9999px';
    document.body.appendChild(textArea);
    textArea.select();
    textArea.setSelectionRange(0, textArea.value.length);

    const copied = document.execCommand('copy');
    document.body.removeChild(textArea);
    if (!copied) {
      throw new Error('Copy command failed');
    }

    alertStore.add('success', 'API key copied to clipboard');
  } catch {
    alertStore.add('error', 'Could not copy API key');
  }
}
