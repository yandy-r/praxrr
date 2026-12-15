import { jobQueueQueries, type CreateJobQueueInput } from '#db/queries/jobQueue.ts';
import { publishJobQueued } from '#lib/server/events/publish.ts';
import type { JobQueueRecord } from '#jobs/queueTypes.ts';
import { jobDispatcher } from './dispatcher.ts';
import { rememberJobRequest } from './requestOrigin.ts';

export function enqueueJob(input: CreateJobQueueInput): JobQueueRecord {
  const id = jobQueueQueries.create(input);
  const record = jobQueueQueries.getById(id);
  if (!record) {
    throw new Error('Failed to enqueue job');
  }
  rememberJobRequest(record);
  jobDispatcher.notifyJobEnqueued(record.runAt);
  publishJobQueued(record, { onlyIfDue: false });
  return record;
}

export function upsertScheduledJob(input: CreateJobQueueInput): JobQueueRecord {
  const record = jobQueueQueries.upsertScheduled(input);
  rememberJobRequest(record);
  jobDispatcher.notifyJobEnqueued(record.runAt);
  publishJobQueued(record, { onlyIfDue: true });
  return record;
}
