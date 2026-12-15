import type { GeneratePreviewResult } from '#sync/preview/orchestrator.ts';
import type { EntityChange, SyncPreviewSummary } from '#sync/preview/types.ts';
import type { CanaryRolloutStatus } from '#sync/canary/types.ts';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

// Lifecycle-status presentation (distinct from the canary OUTCOME status, which reuses the
// shared sync-history helper). Kept inline so this page does not couple to the sibling
// `canaryStatus.ts` badge helper still being authored under $ui/canary.
export const ROLLOUT_STATUS_LABEL: Record<CanaryRolloutStatus, string> = {
  canary_running: 'Canary running',
  awaiting_confirmation: 'Awaiting confirmation',
  rolling_out: 'Rolling out',
  completed: 'Completed',
  aborted: 'Aborted',
  failed: 'Failed',
};

export const ROLLOUT_STATUS_VARIANT: Record<CanaryRolloutStatus, BadgeVariant> = {
  canary_running: 'info',
  awaiting_confirmation: 'warning',
  rolling_out: 'info',
  completed: 'success',
  aborted: 'neutral',
  failed: 'danger',
};

export function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString();
}

// camelCase section key → "Title Case" (e.g. qualityProfiles → "Quality Profiles").
export function formatSection(section: string): string {
  const spaced = section.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function mutationCount(summary: SyncPreviewSummary): number {
  return summary.totalCreates + summary.totalUpdates + summary.totalDeletes;
}

export function sumPreviewTotals(previews: readonly GeneratePreviewResult[]): SyncPreviewSummary {
  return previews.reduce<SyncPreviewSummary>(
    (totals, preview) => ({
      totalCreates: totals.totalCreates + preview.summary.totalCreates,
      totalUpdates: totals.totalUpdates + preview.summary.totalUpdates,
      totalDeletes: totals.totalDeletes + preview.summary.totalDeletes,
      totalUnchanged: totals.totalUnchanged + preview.summary.totalUnchanged,
    }),
    { totalCreates: 0, totalUpdates: 0, totalDeletes: 0, totalUnchanged: 0 }
  );
}

export function previewSummary(preview: GeneratePreviewResult): string {
  const { totalCreates, totalUpdates, totalDeletes, totalUnchanged } = preview.summary;
  return `${totalCreates} create, ${totalUpdates} update, ${totalDeletes} delete, ${totalUnchanged} unchanged`;
}

export function plannedEntities(preview: GeneratePreviewResult): Array<{ section: string; entity: EntityChange }> {
  const entities: Array<{ section: string; entity: EntityChange }> = [];
  const push = (section: string, values: readonly EntityChange[]) => {
    for (const entity of values) entities.push({ section, entity });
  };

  if (preview.qualityProfiles) {
    push('qualityProfiles', preview.qualityProfiles.customFormats);
    push('qualityProfiles', preview.qualityProfiles.qualityProfiles);
  }
  if (preview.delayProfiles?.profile) push('delayProfiles', [preview.delayProfiles.profile]);
  if (preview.mediaManagement) {
    if (preview.mediaManagement.naming) push('mediaManagement', [preview.mediaManagement.naming]);
    push('mediaManagement', preview.mediaManagement.qualityDefinitions);
    if (preview.mediaManagement.mediaSettings) push('mediaManagement', [preview.mediaManagement.mediaSettings]);
  }
  if (preview.metadataProfiles?.profile) push('metadataProfiles', [preview.metadataProfiles.profile]);
  push('metadataProfiles', preview.metadataProfiles?.removedProfiles ?? []);

  return entities;
}

export function actionVariant(action: EntityChange['action']): BadgeVariant {
  if (action === 'create') return 'success';
  if (action === 'update') return 'info';
  if (action === 'delete') return 'danger';
  return 'neutral';
}
