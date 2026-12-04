import type { ArrInstance } from '$db/queries/arrInstances.ts';
import type { JobQueueRecord, JobSource, JobType } from '$jobs/queueTypes.ts';

/** Build an in-memory Arr instance row named `<type>-<id>` with a local URL and fake API key. */
export function createInstance(id: number, type: ArrInstance['type']): ArrInstance {
  const now = new Date().toISOString();
  return {
    id,
    name: `${type}-${id}`,
    type,
    external_url: null,
    url: 'http://127.0.0.1:8989',
    api_key: `${type}-key`,
    api_key_fingerprint: null,
    tags: null,
    enabled: 1,
    created_at: now,
    updated_at: now,
  };
}

/** Build a queued job record for `instanceId`, using the instance ID as the job ID. */
export function createJob(jobType: JobType, instanceId: number, source: JobSource): JobQueueRecord {
  const now = new Date().toISOString();
  return {
    id: instanceId,
    jobType,
    status: 'queued',
    runAt: now,
    payload: { instanceId },
    source,
    dedupeKey: null,
    cooldownUntil: null,
    attempts: 0,
    startedAt: null,
    finishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
