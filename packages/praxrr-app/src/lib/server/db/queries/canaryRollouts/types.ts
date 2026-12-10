import type {
  CanaryArrType,
  CanaryOutcomeStatus,
  CanaryPartialPolicy,
  CanaryRemainingPreviewEvidence,
  CanaryRolloutStatus,
  CanaryTarget,
  CanaryTrigger,
} from '#lib/server/sync/canary/types.ts';
import type { SectionType } from '#sync/types.ts';

/** Fields required to open a rollout in `canary_running` state. */
export interface InsertCanaryRolloutInput {
  arrType: CanaryArrType;
  canaryInstanceId: number | null;
  canaryInstanceName: string;
  sections: SectionType[] | null;
  maxBatchSize: number;
  partialPolicy: CanaryPartialPolicy;
  remainingTargets: CanaryTarget[];
  trigger: CanaryTrigger;
  startedAt: string;
  stateToken: string;
}

/**
 * Fields recorded once the canary sync classifies. `status` is the gate decision
 * (`awaiting_confirmation` to hold, or terminal `aborted`/`failed`); `nextToken`
 * re-issues `state_token` so the token captured before the canary ran can no
 * longer authorize a proceed. `finishedAt` is set only on a terminal transition.
 */
export interface RecordCanaryOutcomeInput {
  status: CanaryRolloutStatus;
  canaryStatus: CanaryOutcomeStatus;
  canaryOutput: string | null;
  canaryError: string | null;
  canarySyncHistoryId: number | null;
  remainingPreview: CanaryRemainingPreviewEvidence | null;
  nextToken: string;
  finishedAt: string | null;
}
