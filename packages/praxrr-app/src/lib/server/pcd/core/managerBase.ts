/**
 * PCD Manager base - shared orchestration helpers (seed, compile, pull-sync trigger)
 */

import type { DatabaseInstance } from '#db/queries/databaseInstances.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { compile } from '../database/compiler.ts';
import { logger } from '#logger/logger.ts';
import { triggerSyncs } from '#sync/processor.ts';
import type { CacheBuildStats } from './types.ts';
import { seedBuiltInBaseOps } from '../ops/seedBuiltInBaseOps.ts';

export abstract class PCDManagerBase {
  protected async seedBuiltInBaseOpsWithOrchestration(databaseId: number, contextLabel = 'operation'): Promise<void> {
    try {
      await seedBuiltInBaseOps(databaseId);
    } catch (error) {
      await logger.error(`Failed to seed built-in base ops during ${contextLabel}`, {
        source: 'PCDManager',
        meta: { error: String(error), databaseId },
      });
      throw error;
    }
  }

  protected async compileIfEnabled(
    instance: DatabaseInstance,
    localPath: string,
    context: string,
    failOnError = true
  ): Promise<CacheBuildStats> {
    // Re-read: a failed import rollback may have disabled the instance since `instance` was loaded.
    if (!instance.enabled || !databaseInstancesQueries.getById(instance.id)?.enabled) {
      return {
        schema: 0,
        base: 0,
        tweaks: 0,
        user: 0,
        timing: 0,
      };
    }

    try {
      const stats = await compile(localPath, instance.id);
      await logger.debug(`Cache compiled for "${instance.name}"`, {
        source: 'PCDManager',
        meta: {
          databaseId: instance.id,
          context,
          schema: stats.schema,
          base: stats.base,
          tweaks: stats.tweaks,
          user: stats.user,
        },
      });
      return stats;
    } catch (error) {
      // Log the error, then either re-throw (failOnError=true) or return zero stats.
      await logger.error(`Failed to compile PCD cache (${context})`, {
        source: 'PCDManager',
        meta: { error: String(error), databaseId: instance.id },
      });
      if (failOnError) {
        throw error;
      }

      return {
        schema: 0,
        base: 0,
        tweaks: 0,
        user: 0,
        timing: 0,
      };
    }
  }

  protected async triggerPullSync(databaseId: number): Promise<void> {
    await triggerSyncs({ event: 'on_pull', databaseId });
  }
}
