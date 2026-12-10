import type { components } from '#api/v1.d.ts';
import type { scoring } from '#pcd/entities/qualityProfiles/index.ts';
import type { TrashGuideQualityProfileEntity } from '#lib/server/trashguide/types.ts';

export type SimulateScoreRequest = components['schemas']['SimulateScoreRequest'];
export type SimulateScoreResponse = components['schemas']['SimulateScoreResponse'];
export type SimulateReleaseResult = components['schemas']['SimulateReleaseResult'];
export type SimulateCfMatch = components['schemas']['SimulateCfMatch'];
export type SimulateProfileScore = components['schemas']['SimulateProfileScore'];
export type SimulateScoreContribution = components['schemas']['SimulateScoreContribution'];
export type PcdProfileScoreData = Awaited<ReturnType<typeof scoring>>;

export interface ResolvedPcdProfile {
  kind: 'pcd';
  requestKey: string;
  pcdName: string;
  scoreData: PcdProfileScoreData;
}

export interface ResolvedTrashProfile {
  kind: 'trash';
  requestKey: string;
  sourceId: number;
  trashName: string;
  entity: TrashGuideQualityProfileEntity;
}

export type ResolvedProfile = ResolvedPcdProfile | ResolvedTrashProfile;
