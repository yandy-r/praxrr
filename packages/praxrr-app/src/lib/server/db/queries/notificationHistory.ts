import { db } from '../db.ts';

/**
 * Types for notification_history table
 */
export interface NotificationHistoryRecord {
  id: number;
  service_id: string;
  notification_type: string;
  title: string;
  message: string;
  metadata: string | null; // JSON string
  status: 'success' | 'failed';
  error: string | null;
  /** Highest delivery attempt reached (1 = first-try success) */
  attempts: number;
  sent_at: string;
}

interface CreateNotificationHistoryInput {
  serviceId: string;
  notificationType: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  status: 'success' | 'failed';
  error?: string;
  attempts?: number;
}

/**
 * All queries for notification_history table
 */
export const notificationHistoryQueries = {
  /**
   * Create a new notification history record
   */
  create(input: CreateNotificationHistoryInput): boolean {
    const affected = db.execute(
      `INSERT INTO notification_history (
				service_id, notification_type, title, message, metadata, status, error, attempts
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      input.serviceId,
      input.notificationType,
      input.title,
      input.message,
      input.metadata ? JSON.stringify(input.metadata) : null,
      input.status,
      input.error ?? null,
      input.attempts ?? 1
    );

    return affected > 0;
  },

  /**
   * Get a single history record by id
   */
  getById(id: number): NotificationHistoryRecord | undefined {
    return db.queryFirst<NotificationHistoryRecord>('SELECT * FROM notification_history WHERE id = ?', id);
  },

  /**
   * Get recent notification history (last 50 by default)
   */
  getRecent(limit: number = 50): NotificationHistoryRecord[] {
    return db.query<NotificationHistoryRecord>(
      'SELECT * FROM notification_history ORDER BY sent_at DESC LIMIT ?',
      limit
    );
  },

  /**
   * Get notification history by type
   */
  getByType(notificationType: string, limit: number = 50): NotificationHistoryRecord[] {
    return db.query<NotificationHistoryRecord>(
      'SELECT * FROM notification_history WHERE notification_type = ? ORDER BY sent_at DESC LIMIT ?',
      notificationType,
      limit
    );
  },

  /**
   * Get statistics for a service
   */
  getStats(serviceId?: string): {
    total: number;
    success: number;
    failed: number;
    successRate: number;
  } {
    const whereClause = serviceId ? 'WHERE service_id = ?' : '';
    const params = serviceId ? [serviceId] : [];

    const result = db.queryFirst<{
      total: number;
      success: number;
      failed: number;
    }>(
      `SELECT
				COUNT(*) as total,
				SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
				SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed
			FROM notification_history ${whereClause}`,
      ...params
    );

    if (!result || result.total === 0) {
      return { total: 0, success: 0, failed: 0, successRate: 0 };
    }

    return {
      total: result.total,
      success: result.success,
      failed: result.failed,
      successRate: (result.success / result.total) * 100,
    };
  },

  /**
   * Delete old notification history records
   */
  deleteOlderThan(days: number): number {
    const affected = db.execute(
      `DELETE FROM notification_history
			WHERE sent_at < datetime('now', '-' || ? || ' days')`,
      days
    );

    return affected;
  },

  /** Delete rows older than `days`. `days <= 0` disables age pruning. Returns rows deleted. */
  pruneOlderThan(days: number): number {
    if (days <= 0) {
      return 0;
    }
    return db.execute(
      `DELETE FROM notification_history WHERE datetime(sent_at) < datetime('now', '-' || ? || ' days')`,
      days
    );
  },

  /** Keep only the newest `max` rows; delete the rest. `max <= 0` disables the cap. Returns rows deleted. */
  pruneBeyondMaxEntries(max: number): number {
    if (max <= 0) {
      return 0;
    }
    return db.execute(
      `DELETE FROM notification_history
			WHERE id NOT IN (SELECT id FROM notification_history ORDER BY sent_at DESC, id DESC LIMIT ?)`,
      max
    );
  },
};
