/**
 * Entity Deserialization: shared option and handler types.
 */

import type { OperationLayer, PCDCache } from '#pcd/index.ts';
import type { EntityType } from '#shared/pcd/portable.ts';

export interface DeserializeOptions<T> {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  portable: T;
  skippedNames?: SkippedEntityNames;
  dropLogLevel?: DropLogLevel;
}

/**
 * Exact names of upstream entities a repo base import skipped because a user entity already holds
 * the name, per referenced table. Only the tables CF/QP references can point at are tracked.
 */
export interface SkippedEntityNames {
  regular_expressions: Set<string>;
  custom_formats: Set<string>;
}

/** `warn` for a real import; `debug` for the read-only incoming preview, which replays it. */
export type DropLogLevel = 'warn' | 'debug';

export interface EntityDeserializerOptions {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  data: unknown;
  /**
   * Repo base import only: names the import skipped because a user entity already holds them. A
   * reference to one of these exact names cannot be written in the base layer, so it is dropped
   * and logged instead of failing the whole import. Omit everywhere else.
   */
  skippedNames?: SkippedEntityNames;
  /** Log level for dropped references (default `warn`). */
  dropLogLevel?: DropLogLevel;
}

export type EntityDeserializer = (options: EntityDeserializerOptions) => Promise<unknown>;

export interface DeserializeByEntityTypeOptions extends EntityDeserializerOptions {
  entityType: EntityType;
}
