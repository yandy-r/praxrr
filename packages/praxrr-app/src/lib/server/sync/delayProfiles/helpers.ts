/**
 * Delay profile syncer helpers
 *
 * Lidarr default delay profile selection and deterministic candidate listing.
 */

import type { ArrDelayProfile } from '#arr/types.ts';

export function selectLidarrTargetProfile(profiles: ArrDelayProfile[]): ArrDelayProfile | null {
  if (profiles.length === 0) {
    return null;
  }

  const untaggedProfiles = profiles.filter((profile) => !Array.isArray(profile.tags) || profile.tags.length === 0);
  const candidates = untaggedProfiles.length > 0 ? untaggedProfiles : profiles;

  return candidates.reduce((winner, current) => (current.order < winner.order ? current : winner));
}

export function toDeterministicLidarrCandidates(
  profiles: ArrDelayProfile[]
): Array<{ id: number; order: number; tags: number[] }> {
  return profiles
    .map((profile) => ({
      id: profile.id,
      order: profile.order,
      tags: Array.isArray(profile.tags) ? [...profile.tags].sort((left, right) => left - right) : [],
    }))
    .sort((left, right) => left.id - right.id);
}
