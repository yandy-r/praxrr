import { db } from '../db.ts';
import type { JobRunHistoryRecord, JobRunStatus, JobType } from '#jobs/queueTypes.ts';
import { parseSafeJobEvidence, type SafeJobEvidence } from '#shared/jobs/evidence.ts';

interface JobRunHistoryRow {
  id: number;
  queue_id: number | null;
  job_type: JobType;
  status: JobRunStatus;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  error: string | null;
  output: string | null;
  evidence: string | null;
  created_at: string;
}

function rowToRecord(row: JobRunHistoryRow): JobRunHistoryRecord {
  return {
    id: row.id,
    queueId: row.queue_id,
    jobType: row.job_type,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms,
    error: row.error,
    output: row.output,
    // Tolerant parse: legacy/malformed/wrong-version blobs degrade to null, never throw.
    evidence: parseSafeJobEvidence(row.evidence),
    createdAt: row.created_at,
  };
}

/**
 * Ids of the newest run of each recurring queue slot (a queue row with a `dedupe_key`, which
 * scheduled jobs re-arm in place). Retention never deletes these, so a rare scheduled job keeps its
 * last-run evidence. One-shot rows (manual runs get a fresh queue row each time) are not protected,
 * so their history stays bounded.
 */
const LATEST_RUN_PER_QUEUE_SQL = `SELECT MAX(h.id) FROM job_run_history h
			JOIN job_queue q ON q.id = h.queue_id
			WHERE q.dedupe_key IS NOT NULL
			GROUP BY h.queue_id`;

export const jobRunHistoryQueries = {
  /**
   * Persist one job run. `evidence` is the structured safe durable record; the
   * `error`/`output` columns are written as safe back-compat summaries derived from it, so
   * existing consumers (last-run error, per-queue latest run) keep working.
   */
  create(
    queueId: number | null,
    jobType: JobType,
    status: JobRunStatus,
    startedAt: string,
    finishedAt: string,
    durationMs: number,
    evidence: SafeJobEvidence
  ): number {
    const errorSummary = evidence.failure?.message ?? null;
    const outputSummary = evidence.output ?? evidence.decision ?? null;

    db.execute(
      `INSERT INTO job_run_history
			 (queue_id, job_type, status, started_at, finished_at, duration_ms, error, output, evidence)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      queueId,
      jobType,
      status,
      startedAt,
      finishedAt,
      durationMs,
      errorSummary,
      outputSummary,
      JSON.stringify(evidence)
    );

    const result = db.queryFirst<{ id: number }>('SELECT last_insert_rowid() as id');
    return result?.id ?? 0;
  },

  getRecent(limit: number = 100): JobRunHistoryRecord[] {
    const rows = db.query<JobRunHistoryRow>(`SELECT * FROM job_run_history ORDER BY started_at DESC LIMIT ?`, limit);
    return rows.map(rowToRecord);
  },

  getById(id: number): JobRunHistoryRecord | undefined {
    const row = db.queryFirst<JobRunHistoryRow>(`SELECT * FROM job_run_history WHERE id = ?`, id);
    return row ? rowToRecord(row) : undefined;
  },

  getByQueueId(queueId: number, limit: number = 1): JobRunHistoryRecord[] {
    const rows = db.query<JobRunHistoryRow>(
      `SELECT * FROM job_run_history WHERE queue_id = ? ORDER BY started_at DESC LIMIT ?`,
      queueId,
      limit
    );
    return rows.map(rowToRecord);
  },

  /**
   * Delete runs older than `days`. `days <= 0` disables age pruning. The newest run of each
   * recurring queue slot is always kept, so a scheduled job's "last run" evidence survives even when
   * it runs rarely.
   * Returns rows deleted.
   */
  pruneOlderThan(days: number): number {
    if (days <= 0) {
      return 0;
    }
    return db.execute(
      `DELETE FROM job_run_history
			WHERE datetime(started_at) < datetime('now', '-' || ? || ' days')
			AND id NOT IN (${LATEST_RUN_PER_QUEUE_SQL})`,
      days
    );
  },

  /**
   * Keep only the newest `max` runs; delete the rest. `max <= 0` disables the cap. The newest run
   * of each recurring queue slot is always kept, so the table can sit slightly above `max`.
   * Returns rows deleted.
   */
  pruneBeyondMaxEntries(max: number): number {
    if (max <= 0) {
      return 0;
    }
    return db.execute(
      `DELETE FROM job_run_history
			WHERE id NOT IN (SELECT id FROM job_run_history ORDER BY started_at DESC, id DESC LIMIT ?)
			AND id NOT IN (${LATEST_RUN_PER_QUEUE_SQL})`,
      max
    );
  },
};
