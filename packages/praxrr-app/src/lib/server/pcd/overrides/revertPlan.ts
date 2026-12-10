/**
 * Local overrides revert: selection, group and dependents planning for an entity revert.
 */

import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import { inverseOpMetadataEntity } from '../resolved/layerDiff.ts';
import {
  isCustomFormatTestOp,
  entityKeyOf,
  parseUserOpMetadata,
  resolveUserOpEntities,
  type ParsedUserOpMetadata,
} from './identity.ts';
import { buildOpRefIndex, distinctRefs, sortedUnique } from './revertHelpers.ts';
import { OverrideRevertError, type RevertEntityOverridesInput } from './revertTypes.ts';
import type { EntityGroup, EntityRef } from './types.ts';

function isRenameMetadata(metadata: ParsedUserOpMetadata): boolean {
  return (
    metadata.changedFields.includes('name') ||
    (metadata.previousName !== null && metadata.previousName !== metadata.name)
  );
}

/** Whether a (non-published) op addressed `group`'s entity, by entity vocabulary and name. */
function opAddressesEntity(op: PcdOp, group: EntityGroup): boolean {
  const metadata = parseUserOpMetadata(op.metadata);
  if (!metadata.entity) return false;
  const mapped = inverseOpMetadataEntity(metadata.entity);
  if (!mapped || mapped.entityType !== group.ref.entityType || mapped.arrType !== group.ref.arrType) return false;
  const names = new Set([group.ref.name, group.originName]);
  return [metadata.name, metadata.previousName, metadata.stableKeyValue].some(
    (candidate) => candidate !== null && names.has(candidate)
  );
}

export interface RevertPlan {
  group: EntityGroup;
  dropIds: number[];
  cascadedEntities: EntityRef[];
  remainingOpIds: number[];
}

export function planRevert(
  databaseId: number,
  input: RevertEntityOverridesInput,
  userOps: readonly PcdOp[]
): RevertPlan {
  const { entityType, arrType, name } = input;
  const { entities } = resolveUserOpEntities(userOps);
  const targetKey = entityKeyOf(entityType, arrType ?? null, name);
  const group = entities.get(targetKey);
  if (!group) {
    throw new OverrideRevertError(404, 'entity_not_found', `No local overrides found for ${entityType} "${name}"`);
  }

  const groupOpIds = new Set(group.ops.map((op) => op.id));
  let selectedIds: Set<number>;
  if (input.opIds === undefined) {
    selectedIds = new Set(groupOpIds);
  } else {
    if (input.opIds.length === 0) throw new Error('opIds must not be empty');
    selectedIds = new Set(input.opIds);
    for (const id of selectedIds) {
      if (groupOpIds.has(id)) continue;
      const op = pcdOpsQueries.getById(id);
      if (op && op.database_id === databaseId && op.origin === 'user' && op.state !== 'published') {
        if (opAddressesEntity(op, group)) {
          throw new OverrideRevertError(
            409,
            'op_not_revertible',
            `Operation ${id} is ${op.state} and cannot be reverted`,
            { blockingOpIds: [id] }
          );
        }
      }
      throw new OverrideRevertError(404, 'op_not_found', `Operation ${id} is not a local override of this entity`);
    }
  }

  // Closed-set rule for partial selections: later ops' SQL guards were built against the result
  // of earlier ones, so only a disjoint, plain field edit may be taken out from under them.
  const remainingInGroup = group.ops.filter((op) => !selectedIds.has(op.id));
  if (remainingInGroup.length > 0) {
    const blocking = new Set<number>();
    for (const selected of group.ops.filter((op) => selectedIds.has(op.id))) {
      const selectedMeta = parseUserOpMetadata(selected.metadata);
      const selectedIsTest = isCustomFormatTestOp(selected);
      const structural =
        !selectedIsTest &&
        (selectedMeta.operation === 'create' || selectedMeta.operation === 'delete' || isRenameMetadata(selectedMeta));
      const selectedFields = new Set(selectedIsTest ? ['tests'] : selectedMeta.changedFields);
      for (const later of remainingInGroup) {
        if (later.id <= selected.id) continue;
        const laterMeta = parseUserOpMetadata(later.metadata);
        const laterFields = isCustomFormatTestOp(later) ? ['tests'] : laterMeta.changedFields;
        if (
          structural ||
          selectedFields.size === 0 ||
          laterFields.length === 0 ||
          laterFields.some((field) => selectedFields.has(field))
        ) {
          blocking.add(later.id);
        }
      }
    }
    if (blocking.size > 0) {
      throw new OverrideRevertError(
        409,
        'selection_blocked',
        'The selected operations cannot be reverted without the later operations that build on them',
        { blockingOpIds: sortedUnique(blocking) }
      );
    }
  }

  // Group rule: ops sharing an explicit group_id with the selection are one logical change.
  const opRefs = buildOpRefIndex(entities);
  const selectedGroupIds = new Set<string>();
  for (const op of userOps) {
    if (!selectedIds.has(op.id)) continue;
    const groupId = parseUserOpMetadata(op.metadata).groupId;
    if (groupId) selectedGroupIds.add(groupId);
  }
  const dropIds = new Set(selectedIds);
  const cascaded: PcdOp[] = [];
  if (selectedGroupIds.size > 0) {
    for (const op of userOps) {
      if (selectedIds.has(op.id)) continue;
      const groupId = parseUserOpMetadata(op.metadata).groupId;
      if (groupId && selectedGroupIds.has(groupId)) cascaded.push(op);
    }
  }
  if (cascaded.length > 0) {
    if (!input.cascadeGroup) {
      const refs = cascaded.map((op) => opRefs.get(op.id)).filter((ref): ref is EntityRef => ref !== undefined);
      throw new OverrideRevertError(
        409,
        'group_dependency',
        'Some of the selected operations were saved together with operations of other entities or selections',
        { blockingOpIds: sortedUnique(cascaded.map((op) => op.id)), entities: distinctRefs(refs) }
      );
    }
    for (const op of cascaded) dropIds.add(op.id);
  }
  const cascadedEntities = distinctRefs(
    cascaded
      .map((op) => opRefs.get(op.id))
      .filter(
        (ref): ref is EntityRef => ref !== undefined && entityKeyOf(ref.entityType, ref.arrType, ref.name) !== targetKey
      )
  );

  // Dependents rule: a create or rename removes a name other remaining ops may still reference.
  const droppedNames = new Map<string, Set<string>>();
  for (const op of userOps) {
    if (!dropIds.has(op.id)) continue;
    const metadata = parseUserOpMetadata(op.metadata);
    if (!metadata.entity || !metadata.name || isCustomFormatTestOp(op)) continue;
    if (metadata.operation !== 'create' && !isRenameMetadata(metadata)) continue;
    const names = droppedNames.get(metadata.entity) ?? new Set<string>();
    names.add(metadata.name);
    droppedNames.set(metadata.entity, names);
  }
  if (droppedNames.size > 0) {
    const blocking = new Set<number>();
    for (const op of userOps) {
      if (dropIds.has(op.id)) continue;
      const metadata = parseUserOpMetadata(op.metadata);
      const referencesDropped =
        metadata.dependsOn.some((dependency) => droppedNames.get(dependency.entity)?.has(dependency.value)) ||
        (metadata.entity !== null &&
          metadata.stableKeyValue !== null &&
          droppedNames.get(metadata.entity)?.has(metadata.stableKeyValue) === true);
      if (referencesDropped) blocking.add(op.id);
    }
    if (blocking.size > 0) {
      throw new OverrideRevertError(
        409,
        'dependent_ops',
        'Other local operations depend on an entity name that this revert would remove',
        { blockingOpIds: sortedUnique(blocking) }
      );
    }
  }

  return {
    group,
    dropIds: sortedUnique(dropIds),
    cascadedEntities,
    remainingOpIds: group.ops.filter((op) => !dropIds.has(op.id)).map((op) => op.id),
  };
}
