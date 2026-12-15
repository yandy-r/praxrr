/**
 * Reviewed metadata profile deletes, run after the section's own write.
 */

import type { LidarrClient } from '#arr/clients/lidarr.ts';
import { logger } from '#logger/logger.ts';
import type { SyncResult } from '../base.ts';
import { executeMetadataProfilePrunes, metadataPruneOutcome } from '../ownership/metadataProfilePrunes.ts';
import { isSyncHistoryEnabled } from '../syncHistory/record.ts';
import { classifySyncFailure } from '../syncHistoryFailure.ts';
import type { SyncEntityOutcome } from '../types.ts';
import type { MetadataProfilePreparedExecutionContext } from './preparedContext.ts';

const SOURCE = 'Sync:MetadataProfile';

/**
 * Run the reviewed prunes and fold them into the write result. When the write failed every prune is
 * skipped with an explicit outcome. A failed or skipped delete fails the section.
 */
export async function applyReviewedPrunes(
  client: LidarrClient,
  instance: { readonly id: number; readonly name: string },
  context: Readonly<MetadataProfilePreparedExecutionContext>,
  written: SyncResult
): Promise<SyncResult> {
  const { prunes } = context.materialPlan;
  if (prunes.length === 0) return written;
  const meta = { instanceId: instance.id, plannedPrunes: prunes.length };

  if (!written.success) {
    const reason = `Skipped ${prunes.length} reviewed deletion(s) because a write failed`;
    await logger.warn(`Skipping reviewed prunes for "${instance.name}": a write failed in this run`, {
      source: SOURCE,
      meta,
    });
    return {
      ...written,
      error: [written.error, reason].filter(Boolean).join('; '),
      outcomes: [...written.outcomes, ...prunes.map((item) => metadataPruneOutcome(item, 'skipped', reason))],
    };
  }

  if (!isSyncHistoryEnabled()) {
    await logger.warn('Reviewed deletions will have no sync history record because sync history is disabled', {
      source: SOURCE,
      meta,
    });
  }

  let pruneOutcomes: SyncEntityOutcome[];
  try {
    pruneOutcomes = await executeMetadataProfilePrunes(
      client,
      instance.id,
      prunes,
      context.currentGuards.managedProfiles
    );
  } catch (error) {
    // Thrown only before any DELETE. The write already landed, so keep its outcome.
    const failure = classifySyncFailure(error);
    await logger.error(`Failed reviewed metadata profile prunes for "${instance.name}"`, {
      source: SOURCE,
      meta: { instanceId: instance.id, ...failure.protectedDetails },
    });
    return { ...written, success: false, error: failure.message };
  }

  const failed = pruneOutcomes.filter((outcome) => outcome.status === 'failed').length;
  const skipped = pruneOutcomes.filter((outcome) => outcome.status === 'skipped').length;
  const errors: string[] = [];
  if (failed > 0) errors.push(`Failed to delete ${failed} managed metadata profile(s)`);
  if (skipped > 0) errors.push(`Skipped ${skipped} reviewed deletion(s)`);
  const outcomes = [...written.outcomes, ...pruneOutcomes];
  return errors.length > 0
    ? { ...written, success: false, error: errors.join('; '), outcomes }
    : { ...written, outcomes };
}
