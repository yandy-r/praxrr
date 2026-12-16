/**
 * PCD writer serialization: SQL normalization and metadata/desired-state JSON encoding.
 */

import type { PcdOpSource } from '#db/queries/pcdOps.ts';
import type { OperationLayer, OperationMetadata } from '../core/types.ts';

export function buildMetadataJson(
  metadata?: OperationMetadata,
  actionId: string | null = metadata?.actionId ?? null
): string | null {
  if (!metadata) return actionId === null ? null : JSON.stringify({ action_id: actionId });
  const payload: Record<string, unknown> = {
    operation: metadata.operation,
    entity: metadata.entity,
    name: metadata.name,
  };
  if (metadata.previousName) {
    payload.previousName = metadata.previousName;
  }
  if (metadata.summary) {
    payload.summary = metadata.summary;
  }
  if (metadata.title) {
    payload.title = metadata.title;
  }
  if (metadata.changedFields && metadata.changedFields.length > 0) {
    payload.changed_fields = metadata.changedFields;
  }
  if (metadata.stableKey) {
    payload.stable_key = metadata.stableKey;
  }
  if (metadata.originOpId !== undefined) {
    payload.origin_op_id = metadata.originOpId;
  }
  if (metadata.groupId) {
    payload.group_id = metadata.groupId;
  }
  if (actionId !== null) {
    payload.action_id = actionId;
  }
  if (metadata.generated) {
    payload.generated = true;
  }
  if (metadata.dependsOn && metadata.dependsOn.length > 0) {
    payload.depends_on = metadata.dependsOn;
  }
  return JSON.stringify(payload);
}

export function serializeDesiredState(desiredState?: Record<string, unknown> | null): string | null {
  if (!desiredState) return null;
  return JSON.stringify(desiredState);
}

export interface MigrationSqlOperation {
  sql: string;
  metadata?: OperationMetadata;
  desiredState?: Record<string, unknown> | null;
  source?: PcdOpSource;
}

export interface WriteSqlOperationsOptions {
  databaseId: number;
  layer: OperationLayer;
  description: string;
  operations: MigrationSqlOperation[];
  source?: PcdOpSource;
  runValueGuardGate?: boolean;
}

export function normalizeSql(sql: string): string {
  const trimmed = sql.trim();
  if (trimmed.length === 0) {
    return '';
  }
  return trimmed.endsWith(';') ? trimmed : `${trimmed};`;
}

export function serializeMigrationSqlOperation(
  operation: MigrationSqlOperation,
  actionId: string | null
): {
  sql: string;
  metadataJson: string | null;
  desiredStateJson: string | null;
} {
  return {
    sql: normalizeSql(operation.sql),
    metadataJson: buildMetadataJson(
      operation.metadata,
      actionId === null ? null : (operation.metadata?.actionId ?? actionId)
    ),
    desiredStateJson: serializeDesiredState(operation.desiredState),
  };
}
