/**
 * PCD Manager - High-level orchestration for PCD lifecycle
 */

import { getStatus, type GitStatus } from '#utils/git/index.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import type { DatabaseInstance } from '#db/queries/databaseInstances.ts';
import { validateDependencies } from '../git/dependencies.ts';
import { scrubStoredGitCredentials } from '../git/credentialScrub.ts';
import { getCache } from '../database/registry.ts';
import { logger } from '#logger/logger.ts';
import { importBaseOps } from '../ops/importBaseOps.ts';
import { reenableDatabase, type ReenableResult } from './reenable.ts';
import { getDecryptedDatabasePersonalAccessToken } from '#server/utils/encryption/database-credentials.ts';
import { PCDManagerSync } from './managerSync.ts';

/**
 * PCD Manager - Manages the lifecycle of Praxrr Compliant Databases
 */
class PCDManager extends PCDManagerSync {
  /**
   * Get git status for a PCD
   */
  async getStatus(id: number): Promise<GitStatus> {
    const instance = databaseInstancesQueries.getById(id);
    if (!instance) {
      throw new Error(`Database instance ${id} not found`);
    }

    return await getStatus(instance.local_path);
  }

  /**
   * Get all PCDs
   */
  getAll(): DatabaseInstance[] {
    return databaseInstancesQueries.getAll();
  }

  /**
   * Re-enable an auto-disabled database after a successful recompile (stays disabled on failure).
   * Throws `ReenableError` (`not_found` | `recompile_failed`).
   */
  reenable(id: number): Promise<ReenableResult> {
    return reenableDatabase(id);
  }

  /**
   * Get PCD by ID
   */
  getById(id: number): DatabaseInstance | undefined {
    return databaseInstancesQueries.getById(id);
  }

  /**
   * Get PCDs that need auto-sync
   */
  getDueForSync(): DatabaseInstance[] {
    return databaseInstancesQueries.getDueForSync();
  }

  /**
   * Initialize PCD caches for all enabled databases
   * Should be called on application startup
   */
  async initialize(): Promise<void> {
    const startTime = performance.now();

    await logger.debug('Initialize caches', { source: 'PCDManager' });

    // Older versions embedded the PAT in clone remote URLs; remove it before any git command runs.
    await scrubStoredGitCredentials();

    const instances = databaseInstancesQueries.getAll();
    const enabledInstances = instances.filter((instance) => instance.enabled);

    // Seed built-in local base ops for all databases so newly linked instances
    // receive migration-backed scaffolding even when migrations are not rerun.
    for (const instance of instances) {
      await this.seedBuiltInBaseOpsWithOrchestration(instance.id, `initialize:${instance.name}`);
    }

    // Validate dependencies for all instances first
    for (const instance of enabledInstances) {
      try {
        const personalAccessToken = await getDecryptedDatabasePersonalAccessToken(instance.id);
        await validateDependencies(instance.local_path, personalAccessToken);
      } catch (error) {
        await logger.error(`Failed to validate dependencies for "${instance.name}"`, {
          source: 'PCDManager',
          meta: { error: String(error), databaseId: instance.id },
        });
      }
    }

    // Import base ops from repo for all enabled instances
    for (const instance of enabledInstances) {
      try {
        await importBaseOps(instance.id, instance.local_path);
      } catch (error) {
        await logger.error(`Failed to import base ops for "${instance.name}"`, {
          source: 'PCDManager',
          meta: { error: String(error), databaseId: instance.id },
        });
      }
    }

    // Collect results for aggregate logging
    const results: Array<{
      name: string;
      schema: number;
      base: number;
      tweaks: number;
      user: number;
      error?: string;
    }> = [];

    // Compile all enabled instances
    for (const instance of enabledInstances) {
      try {
        const stats = await this.compileIfEnabled(instance, instance.local_path, 'initialize', true);

        results.push({
          name: instance.name,
          schema: stats.schema,
          base: stats.base,
          tweaks: stats.tweaks,
          user: stats.user,
        });
      } catch (error) {
        results.push({
          name: instance.name,
          schema: 0,
          base: 0,
          tweaks: 0,
          user: 0,
          error: String(error),
        });

        await logger.error(`Cache failed "${instance.name}"`, {
          source: 'PCDManager',
          meta: { error: String(error), databaseId: instance.id },
        });
      }
    }

    const timing = Math.round(performance.now() - startTime);
    const successful = results.filter((r) => !r.error);

    await logger.info('Caches ready', {
      source: 'PCDManager',
      meta: {
        databases: successful.map((r) => ({
          name: r.name,
          schema: r.schema,
          base: r.base,
          tweaks: r.tweaks,
          user: r.user,
        })),
        timing: `${timing}ms`,
      },
    });
  }

  /**
   * Get the cache for a database instance
   */
  getCache(id: number) {
    return getCache(id);
  }
}

// Export singleton instance
export const pcdManager = new PCDManager();
