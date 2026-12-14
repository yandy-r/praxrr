import { db } from '#db/db.ts';

/**
 * Shared fixtures for the /api/v1/metrics exposition: the route test asserts on them and
 * `scripts/dump-metrics.ts` feeds the same data to `promtool check metrics` in CI.
 */

export const SECRET_URL = 'http://user:secret@10.0.0.9:7878';
// Plain api_key values are rejected by a DB trigger (keys live encrypted in
// arr_instance_credentials, which metrics never reads); the fingerprint stands in as the
// sensitive per-instance value that must not leak.
export const SECRET_API_KEY = 'super-secret-api-key-fingerprint';
// Instance names flow into label values; quotes and backslashes must be escaped.
export const TRICKY_NAME = 'Radarr "main"\\LAN';

export function seedInstance(): number {
  db.execute(
    `INSERT INTO arr_instances (name, type, url, external_url, api_key, api_key_fingerprint, tags, enabled, source)
     VALUES (?, 'radarr', ?, NULL, '', ?, NULL, 1, 'ui')`,
    TRICKY_NAME,
    SECRET_URL,
    SECRET_API_KEY
  );
  const row = db.queryFirst<{ id: number }>('SELECT last_insert_rowid() AS id');
  return row?.id ?? 0;
}

export function seedHistory(instanceId: number): void {
  const insertJobRun = (jobType: string, status: string, durationMs: number) =>
    db.execute(
      `INSERT INTO job_run_history (queue_id, job_type, status, started_at, finished_at, duration_ms)
       VALUES (NULL, ?, ?, '2026-10-08T10:00:00Z', '2026-10-08T10:00:01Z', ?)`,
      jobType,
      status,
      durationMs
    );
  insertJobRun('backup', 'success', 1500);
  insertJobRun('backup', 'failure', 500);
  insertJobRun('cleanup', 'success', 100);

  const insertSyncRun = (status: string, durationMs: number) =>
    db.execute(
      `INSERT INTO sync_history (
				 arr_instance_id, instance_name, arr_type, job_id, trigger, trigger_event,
				 sections_attempted, status, sections_run, items_synced, failure_count,
				 entity_change_count, entity_outcome_count, section_results, changes, entity_outcomes,
				 preview_id, error, started_at, finished_at, duration_ms
			 ) VALUES (?, ?, 'radarr', NULL, 'manual', NULL, '[]', ?, 1, 0, 0, 0, 0, '[]', '[]', '[]', NULL, NULL,
				 '2026-10-08T10:00:00Z', '2026-10-08T10:00:02Z', ?)`,
      instanceId,
      TRICKY_NAME,
      status,
      durationMs
    );
  insertSyncRun('success', 2000);
  insertSyncRun('success', 3000);
  insertSyncRun('failed', 1000);

  db.execute(
    `INSERT INTO drift_instance_status (
			 arr_instance_id, arr_type, status, reason, drifted_count, missing_count, unmanaged_count,
			 drift_signature, notified_signature, detected_version, changes, checked_at, content_checked_at, duration_ms
		 ) VALUES (?, 'radarr', 'drifted', NULL, 3, 2, 1, NULL, NULL, NULL, '[{"section":"qualityProfiles","entityType":"customFormat","name":"Pending CF","action":"delete","category":"prune","remoteId":9,"fields":[]}]', '2026-10-08T10:00:00Z', NULL, 500)`,
    instanceId
  );

  const insertSnapshot = (score: number, band: string, generatedAt: string) =>
    db.execute(
      `INSERT INTO config_health_snapshots (
				 arr_instance_id, instance_name, arr_type, engine_version, overall_score, band,
				 criteria_scores, profile_scores, generated_at
			 ) VALUES (?, ?, 'radarr', '1', ?, ?, '[]', '[]', ?)`,
      instanceId,
      TRICKY_NAME,
      score,
      band,
      generatedAt
    );
  insertSnapshot(40, 'attention', '2026-10-07T10:00:00Z');
  insertSnapshot(95, 'healthy', '2026-10-08T10:00:00Z');

  // notification_history.service_id has an FK to notification_services.
  for (const id of ['discord', 'email']) {
    db.execute(
      `INSERT INTO notification_services (id, name, service_type, enabled, config, enabled_types)
       VALUES (?, ?, ?, 1, '{}', '[]')`,
      id,
      id,
      id
    );
  }
  const insertNotification = (serviceId: string, status: string) =>
    db.execute(
      `INSERT INTO notification_history (service_id, notification_type, title, message, metadata, status, error, sent_at)
       VALUES (?, 'job.backup.success', 't', 'm', NULL, ?, NULL, '2026-10-08T10:00:00Z')`,
      serviceId,
      status
    );
  insertNotification('discord', 'success');
  insertNotification('discord', 'success');
  insertNotification('email', 'failed');
}
