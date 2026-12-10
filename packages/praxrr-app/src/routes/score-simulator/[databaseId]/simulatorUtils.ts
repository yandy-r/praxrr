import type { components } from '#api/v1.d.ts';
import type { SimulatorProfileOption } from './helpers.ts';

export type SimulateScoreResponse = components['schemas']['SimulateScoreResponse'];
export type SimulateProfileScore = components['schemas']['SimulateProfileScore'];
export type ArrType = components['schemas']['SimulateScoreRequest']['arrType'];

export const SIMULATION_REQUEST_TIMEOUT_MS = 15000;

export function generateReleaseId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `release-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveProfileLabel(
  qualityProfileOptions: SimulatorProfileOption[],
  profileName: string | null
): string | null {
  return profileName === null
    ? null
    : (qualityProfileOptions.find((profile) => profile.value === profileName)?.displayName ?? profileName);
}
