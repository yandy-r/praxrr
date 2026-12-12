import { db } from '../db.ts';

/**
 * Queries for the single-row `job_system_lease`. Times are epoch milliseconds.
 */
export const jobSystemLeaseQueries = {
  /**
   * Take the lease for `ownerId` when it is free, already ours, or its heartbeat is at or before
   * `nowMs - ttlMs` (owner presumed dead). One atomic statement. Returns true when held.
   */
  tryAcquire(ownerId: string, nowMs: number, ttlMs: number): boolean {
    const changes = db.execute(
      `INSERT INTO job_system_lease (id, owner_id, acquired_at, heartbeat_at) VALUES (1, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET
			   acquired_at = CASE WHEN job_system_lease.owner_id = excluded.owner_id
			                      THEN job_system_lease.acquired_at ELSE excluded.acquired_at END,
			   owner_id = excluded.owner_id,
			   heartbeat_at = excluded.heartbeat_at
			 WHERE job_system_lease.owner_id = excluded.owner_id OR job_system_lease.heartbeat_at <= ?`,
      ownerId,
      nowMs,
      nowMs,
      nowMs - ttlMs
    );
    return changes > 0;
  },

  /** Refresh the heartbeat. Returns false when `ownerId` no longer holds the lease. */
  renew(ownerId: string, nowMs: number): boolean {
    return db.execute('UPDATE job_system_lease SET heartbeat_at = ? WHERE id = 1 AND owner_id = ?', nowMs, ownerId) > 0;
  },

  /** Give the lease up if `ownerId` holds it. */
  release(ownerId: string): void {
    db.execute('DELETE FROM job_system_lease WHERE id = 1 AND owner_id = ?', ownerId);
  },
};
