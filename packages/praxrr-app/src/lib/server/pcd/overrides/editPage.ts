/**
 * Local overrides: what an entity edit page needs to offer "Revert to upstream".
 */

import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import type { ArrAppType } from '#shared/pcd/types.ts';
import type { ResolvedEntityType } from '../resolved/types.ts';
import { entityKeyOf, resolveUserOpEntities } from './identity.ts';
import type { EntityRef } from './types.ts';

export interface EditPageOverride extends EntityRef {
  kind: 'modified' | 'created';
  /**
   * Upstream name the entity goes back to after a full revert (differs from `name` after a local
   * rename). `null` when this page's entity does not survive the revert: it was created locally,
   * or deleted and replaced locally, so the same URL may no longer resolve to it.
   */
  upstreamName: string | null;
}

/**
 * The published user ops of one entity, as an edit-page summary; `null` when it has none.
 * `arrType` is `undefined` for arr-agnostic entity types.
 */
export function getEditPageOverride(
  databaseId: number,
  entityType: ResolvedEntityType,
  arrType: ArrAppType | undefined,
  name: string
): EditPageOverride | null {
  const ops = pcdOpsQueries.listByDatabaseAndOrigin(databaseId, 'user', { states: ['published'] });
  const group = resolveUserOpEntities(ops).entities.get(entityKeyOf(entityType, arrType, name));
  if (!group) return null;
  return {
    ...group.ref,
    kind: group.hasCreate && !group.hasDelete ? 'created' : 'modified',
    upstreamName: group.hasCreate || group.hasDelete ? null : group.originName,
  };
}
