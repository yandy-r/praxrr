import type { components } from '#api/v1.d.ts';
import type { EntityRef, RevertTarget } from '#ui/overrides/overrideTarget.ts';

type ErrorResponse = components['schemas']['PcdOverrideErrorResponse'];
type RevertRequest = components['schemas']['PcdOverrideRevertRequest'];
type RevertResult = components['schemas']['PcdOverrideRevertResult'];

export type RevertOutcome =
  | { type: 'reverted'; result: RevertResult }
  /** The ops were saved together with other entities; retry with `cascadeGroup` once the user agrees. */
  | { type: 'group'; entities: EntityRef[]; message: string }
  | { type: 'rejected'; status: number; message: string };

function revertUrl(databaseId: number, entity: EntityRef): string {
  const query = entity.arrType ? `?arrType=${encodeURIComponent(entity.arrType)}` : '';
  return `/api/v1/pcd/${databaseId}/overrides/${entity.entityType}/${encodeURIComponent(entity.name)}/revert${query}`;
}

/** Reverts local overrides to upstream. Rejects only when the request itself fails. */
export async function revertOverrides(databaseId: number, target: RevertTarget): Promise<RevertOutcome> {
  const body: RevertRequest = { cascadeGroup: target.cascadeGroup };
  if (target.opIds) body.opIds = target.opIds;

  const response = await fetch(revertUrl(databaseId, target.entity), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.ok) return { type: 'reverted', result: (await response.json()) as RevertResult };

  const err = (await response.json().catch(() => null)) as ErrorResponse | null;
  if (response.status === 409 && err?.reason === 'group_dependency') {
    return {
      type: 'group',
      entities: err.entities ?? [],
      message: err.error ?? 'These operations are grouped with other entities. Revert the group together to continue.',
    };
  }
  const message = (err?.error ?? `Failed to revert (HTTP ${response.status})`).replace(/\.?$/, '.');
  const blockingOps = err?.blockingOpIds?.length ? ` Blocking operation IDs: ${err.blockingOpIds.join(', ')}.` : '';
  return { type: 'rejected', status: response.status, message: `${message}${blockingOps}` };
}

export function revertedMessage(name: string, result: RevertResult): string {
  const count = result.revertedOpIds.length;
  return `Reverted ${count} operation${count === 1 ? '' : 's'} for "${name}"`;
}
