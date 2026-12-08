import { db } from '../db.ts';
import type { JobQueueRecord, JobSource, JobStatus, JobType, JobPayload } from '#jobs/queueTypes.ts';

interface JobQueueRow {
  id: number;
  job_type: JobType;
  status: JobStatus;
  run_at: string;
  payload: string;
  source: JobSource;
  dedupe_key: string | null;
  cooldown_until: string | null;
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

function rowToRecord(row: JobQueueRow): JobQueueRecord {
  return {
    id: row.id,
    jobType: row.job_type,
    status: row.status,
    runAt: row.run_at,
    payload: parsePayload(row.payload) as JobPayload<JobType> & Record<string, unknown>,
    source: row.source,
    dedupeKey: row.dedupe_key,
    cooldownUntil: row.cooldown_until,
    attempts: row.attempts,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateJobQueueInput<T extends JobType = JobType> {
  jobType: T;
  runAt: string;
  payload?: JobPayload<T>;
  source?: JobSource;
  dedupeKey?: string | null;
  cooldownUntil?: string | null;
}

/**
 * Running, or queued and due now, for every source. Uses the same `run_at` comparison as
 * `getNextDueQueued`/`claimNextDue`, so "active" matches what the dispatcher would pick up.
 */
const ACTIVE_DUE_PREDICATE = `(status = 'running'
  OR (status = 'queued' AND datetime(replace(replace(run_at, 'T', ' '), 'Z', '')) <= datetime('now')))`;

export const jobQueueQueries = {
  create(input: CreateJobQueueInput): number {
    const payload = JSON.stringify(input.payload ?? {});
    const source = input.source ?? 'system';
    const dedupeKey = input.dedupeKey ?? null;
    const cooldownUntil = input.cooldownUntil ?? null;

    db.execute(
      `INSERT INTO job_queue (job_type, status, run_at, payload, source, dedupe_key, cooldown_until)
			 VALUES (?, 'queued', ?, ?, ?, ?, ?)`,
      input.jobType,
      input.runAt,
      payload,
      source,
      dedupeKey,
      cooldownUntil
    );

    const result = db.queryFirst<{ id: number }>('SELECT last_insert_rowid() as id');
    return result?.id ?? 0;
  },

  upsertScheduled(input: CreateJobQueueInput): JobQueueRecord {
    if (!input.dedupeKey) {
      throw new Error('dedupeKey is required for scheduled jobs');
    }

    const existing = this.getByDedupeKey(input.dedupeKey);
    if (!existing) {
      const id = this.create({
        ...input,
        source: input.source ?? 'schedule',
      });
      const created = this.getById(id);
      if (!created) {
        throw new Error('Failed to create scheduled job');
      }
      return created;
    }

    // Don't override a running job; leave it to finish
    if (existing.status === 'running') {
      return existing;
    }

    const payload = JSON.stringify(input.payload ?? {});
    const source = input.source ?? 'schedule';
    const cooldownUntil = input.cooldownUntil ?? null;

    // Re-arming the slot starts a new run, so its retry budget (`attempts`) starts over too.
    db.execute(
      `UPDATE job_queue
			 SET run_at = ?, payload = ?, source = ?, cooldown_until = ?, status = 'queued', attempts = 0, updated_at = CURRENT_TIMESTAMP
			 WHERE dedupe_key = ?`,
      input.runAt,
      payload,
      source,
      cooldownUntil,
      input.dedupeKey
    );

    return this.getByDedupeKey(input.dedupeKey)!;
  },

  getById(id: number): JobQueueRecord | undefined {
    const row = db.queryFirst<JobQueueRow>('SELECT * FROM job_queue WHERE id = ?', id);
    return row ? rowToRecord(row) : undefined;
  },

  getByDedupeKey(dedupeKey: string): JobQueueRecord | undefined {
    const row = db.queryFirst<JobQueueRow>('SELECT * FROM job_queue WHERE dedupe_key = ?', dedupeKey);
    return row ? rowToRecord(row) : undefined;
  },

  listRecent(limit: number = 50): JobQueueRecord[] {
    const rows = db.query<JobQueueRow>(`SELECT * FROM job_queue ORDER BY run_at DESC LIMIT ?`, limit);
    return rows.map(rowToRecord);
  },

  /** Running jobs plus queued jobs that are due now (any source); future-dated rows are excluded. */
  listActive(limit: number = 50): JobQueueRecord[] {
    const rows = db.query<JobQueueRow>(
      `SELECT * FROM job_queue
       WHERE ${ACTIVE_DUE_PREDICATE}
       ORDER BY CASE status WHEN 'running' THEN 0 ELSE 1 END, run_at ASC
       LIMIT ?`,
      limit
    );
    return rows.map(rowToRecord);
  },

  listScheduled(): JobQueueRecord[] {
    const rows = db.query<JobQueueRow>(
      `SELECT * FROM job_queue WHERE dedupe_key IS NOT NULL AND source = 'schedule' ORDER BY job_type`
    );
    return rows.map(rowToRecord);
  },

  listByJobTypes(jobTypes: JobType[]): JobQueueRecord[] {
    if (jobTypes.length === 0) return [];
    const placeholders = jobTypes.map(() => '?').join(', ');
    const rows = db.query<JobQueueRow>(`SELECT * FROM job_queue WHERE job_type IN (${placeholders})`, ...jobTypes);
    return rows.map(rowToRecord);
  },

  listQueuedByJobTypeAndInstanceId(jobType: JobType, instanceId: number): JobQueueRecord[] {
    const rows = db.query<JobQueueRow>(
      `SELECT * FROM job_queue
			 WHERE job_type = ? AND status = 'queued'
			 AND (json_extract(payload, '$.instanceId') = ? OR json_extract(payload, '$.instanceId') = ?)`,
      jobType,
      instanceId,
      String(instanceId)
    );
    return rows.map(rowToRecord);
  },

  /**
   * Active jobs of the given types for one instance (`payload.instanceId`): running jobs plus
   * queued jobs that are due now. Future-dated rows are excluded, matching `listActive`.
   */
  listActiveByJobTypesAndInstanceId(jobTypes: readonly JobType[], instanceId: number): JobQueueRecord[] {
    if (jobTypes.length === 0) return [];
    const placeholders = jobTypes.map(() => '?').join(', ');
    const rows = db.query<JobQueueRow>(
      `SELECT * FROM job_queue
       WHERE job_type IN (${placeholders})
       AND (json_extract(payload, '$.instanceId') = ? OR json_extract(payload, '$.instanceId') = ?)
       AND ${ACTIVE_DUE_PREDICATE}`,
      ...jobTypes,
      instanceId,
      String(instanceId)
    );
    return rows.map(rowToRecord);
  },

  getNextQueued(): JobQueueRecord | undefined {
    const row = db.queryFirst<JobQueueRow>(
      `SELECT * FROM job_queue WHERE status = 'queued' ORDER BY run_at ASC LIMIT 1`
    );
    return row ? rowToRecord(row) : undefined;
  },

  getOldestQueuedRunAt(): string | null {
    const row = db.queryFirst<{ run_at: string }>(
      `SELECT run_at FROM job_queue WHERE status = 'queued' ORDER BY run_at ASC LIMIT 1`
    );
    return row?.run_at ?? null;
  },

  getNextDueQueued(): JobQueueRecord | undefined {
    const row = db.queryFirst<JobQueueRow>(
      `SELECT * FROM job_queue
			 WHERE status = 'queued'
			 AND datetime(replace(replace(run_at, 'T', ' '), 'Z', '')) <= datetime('now')
			 ORDER BY run_at ASC
			 LIMIT 1`
    );
    return row ? rowToRecord(row) : undefined;
  },

  claimNextDue(): JobQueueRecord | undefined {
    const next = this.getNextDueQueued();
    if (!next) return undefined;

    const updated = db.execute(
      `UPDATE job_queue
			 SET status = 'running', started_at = CURRENT_TIMESTAMP, attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
			 WHERE id = ? AND status = 'queued'`,
      next.id
    );

    if (updated === 0) return undefined;
    return this.getById(next.id);
  },

  /**
   * Re-queue a finished handler-driven job. `options.payload` / `options.source`, when provided,
   * replace the stored payload / source; when omitted the row keeps its existing values.
   *
   * `attempts` counts claims of the current run. It resets to 0 unless `options.keepAttempts` is
   * set: only a bounded retry of the same run keeps counting, so a reused (deduped) slot starts
   * every new run with a fresh retry budget.
   */
  reschedule(
    id: number,
    runAt: string,
    cooldownUntil?: string | null,
    options: { payload?: Record<string, unknown>; source?: JobSource; keepAttempts?: boolean } = {}
  ): void {
    db.execute(
      `UPDATE job_queue
			 SET status = 'queued', run_at = ?, payload = COALESCE(?, payload), source = COALESCE(?, source), cooldown_until = ?, attempts = CASE WHEN ? THEN attempts ELSE 0 END, started_at = NULL, finished_at = NULL, updated_at = CURRENT_TIMESTAMP
			 WHERE id = ?`,
      runAt,
      options.payload === undefined ? null : JSON.stringify(options.payload),
      options.source ?? null,
      cooldownUntil ?? null,
      options.keepAttempts ? 1 : 0,
      id
    );
  },

  markFinished(id: number, status: JobStatus): void {
    db.execute(
      `UPDATE job_queue
			 SET status = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
			 WHERE id = ?`,
      status,
      id
    );
  },

  setStatus(id: number, status: JobStatus): void {
    db.execute(`UPDATE job_queue SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, status, id);
  },

  /**
   * Cancels every row with `dedupeKey`; returns the rows that were queued beforehand (a running row's
   * terminal event comes from the dispatcher).
   */
  cancelByDedupeKey(dedupeKey: string): JobQueueRecord[] {
    const affected = db
      .query<JobQueueRow>(`SELECT * FROM job_queue WHERE dedupe_key = ? AND status = 'queued'`, dedupeKey)
      .map(rowToRecord);
    db.execute(
      `UPDATE job_queue SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE dedupe_key = ?`,
      dedupeKey
    );
    return affected;
  },

  deleteByIds(ids: number[]): number {
    if (ids.length === 0) return 0;
    const placeholders = ids.map(() => '?').join(', ');
    return db.execute(`DELETE FROM job_queue WHERE id IN (${placeholders})`, ...ids);
  },

  /** Detaches the `dedupeKey` slot; returns the queued rows it cancelled (running rows keep running). */
  unscheduleByDedupeKey(dedupeKey: string): JobQueueRecord[] {
    const affected = db
      .query<JobQueueRow>(`SELECT * FROM job_queue WHERE dedupe_key = ? AND status = 'queued'`, dedupeKey)
      .map(rowToRecord);
    db.execute(
      `UPDATE job_queue
			 SET status = CASE WHEN status = 'running' THEN status ELSE 'cancelled' END,
			     dedupe_key = NULL,
			     source = 'system',
			     updated_at = CURRENT_TIMESTAMP
			 WHERE dedupe_key = ?`,
      dedupeKey
    );
    return affected;
  },

  recoverRunning(): number {
    return db.execute(
      `UPDATE job_queue
			 SET status = 'queued', started_at = NULL, updated_at = CURRENT_TIMESTAMP
			 WHERE status = 'running'`
    );
  },
};
