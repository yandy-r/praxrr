import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import type { DraftEntityChange, DraftOpDetails, FieldAggregate, ParsedMetadata } from './draftChangeTypes.ts';
import {
  ENTITY_BY_STABLE_KEY,
  buildSummary,
  ensureField,
  humanizeKey,
  mergeConditions,
  mergeCustomFormatScores,
  mergeOrderedItems,
  mergeTests,
  mergeValues,
  isTestPayload,
  parseJson,
} from './draftChangeMerge.ts';
import { buildSections } from './draftChangeSections.ts';

export function listDraftEntityChanges(databaseId: number): DraftEntityChange[] {
  const ops = pcdOpsQueries.listByDatabaseAndOrigin(databaseId, 'base', { states: ['draft'] });
  const parsedOps = ops.map((op) => ({
    op,
    metadata: parseJson<ParsedMetadata>(op.metadata),
  }));
  // Map every name an entity has had back to its original (pre-draft) name.
  // Handles chains (A→B→C) and cycles (A→B→A) correctly.
  const originalName = new Map<string, string>();
  for (const { metadata } of parsedOps) {
    if (!metadata?.name || !metadata?.entity || !metadata.previousName) continue;
    const key = (n: string) => `${metadata.entity}:${n}`;
    const origin = originalName.get(key(metadata.previousName)) ?? metadata.previousName;
    originalName.set(key(metadata.name), origin);
    originalName.set(key(metadata.previousName), origin);
  }

  const resolveAlias = (entity: string, value: string): string => {
    return originalName.get(`${entity}:${value}`) ?? value;
  };
  const groups = new Map<string, DraftEntityChange>();
  const aggregates = new Map<string, Map<string, FieldAggregate>>();
  const entityCreates = new Map<string, boolean>();
  const entityDeletes = new Map<string, boolean>();
  const dependencies = new Map<string, Set<string>>();

  for (const { op, metadata } of parsedOps) {
    if (!metadata?.entity || !metadata?.name || !metadata.operation) {
      continue;
    }

    const desiredState = parseJson<Record<string, unknown>>(op.desired_state);
    const stableKey = metadata.stable_key?.value ?? metadata.name;
    const baseKey = `${metadata.entity}:${resolveAlias(metadata.entity, stableKey)}`;
    const groupKey = metadata.generated && metadata.group_id ? `${baseKey}::${metadata.group_id}` : baseKey;

    if (metadata.depends_on && metadata.depends_on.length > 0) {
      const depSet = dependencies.get(groupKey) ?? new Set<string>();
      for (const dependency of metadata.depends_on) {
        const depEntity = dependency.entity ?? (dependency.key ? ENTITY_BY_STABLE_KEY[dependency.key] : undefined);
        const depValue = dependency.value;
        if (!depEntity || !depValue) continue;
        const depKey = `${depEntity}:${resolveAlias(depEntity, depValue)}`;
        if (depKey === groupKey) continue;
        depSet.add(depKey);
      }
      if (depSet.size > 0) {
        dependencies.set(groupKey, depSet);
      }
    }

    const hasNameField = desiredState && Object.prototype.hasOwnProperty.call(desiredState, 'name');
    if (metadata.operation === 'create' && hasNameField) {
      entityCreates.set(groupKey, true);
    }
    if (metadata.operation === 'delete' && hasNameField && desiredState?.deleted === true) {
      entityDeletes.set(groupKey, true);
    }

    const existing = groups.get(groupKey);
    const updatedAt = op.updated_at ?? op.created_at;

    const opDetails: DraftOpDetails = {
      id: op.id,
      operation: metadata.operation,
      title: metadata.title ?? `${humanizeKey(metadata.operation)} ${metadata.entity}`,
      summary: metadata.summary ?? undefined,
      createdAt: op.created_at,
      sequence: op.sequence,
      groupId: metadata.group_id,
      generated: metadata.generated === true,
    };

    if (!existing) {
      groups.set(groupKey, {
        key: groupKey,
        entity: metadata.entity,
        name: metadata.name,
        operation: metadata.operation,
        summary: '',
        changedFields: [],
        updatedAt,
        ops: [opDetails],
        sections: [],
      });
    } else {
      existing.ops.push(opDetails);
      existing.updatedAt = existing.updatedAt > updatedAt ? existing.updatedAt : updatedAt;
      existing.name = metadata.name;
    }

    if (desiredState) {
      let fieldMap = aggregates.get(groupKey);
      if (!fieldMap) {
        fieldMap = new Map();
        aggregates.set(groupKey, fieldMap);
      }

      if (isTestPayload(desiredState)) {
        const aggregate = ensureField(fieldMap, 'tests');
        mergeTests(aggregate, desiredState);
        continue;
      }

      for (const [field, value] of Object.entries(desiredState)) {
        const aggregate = ensureField(fieldMap, field);
        if (field === 'conditions') {
          mergeConditions(aggregate, value);
          continue;
        }
        if (field === 'custom_format_scores') {
          mergeCustomFormatScores(aggregate, value);
          continue;
        }
        if (field === 'ordered_items') {
          mergeOrderedItems(aggregate, value);
          continue;
        }
        mergeValues(aggregate, value);
      }
    }
  }

  const results: DraftEntityChange[] = [];

  for (const group of groups.values()) {
    group.ops.sort((a, b) => {
      const aSeq = a.sequence ?? a.id;
      const bSeq = b.sequence ?? b.id;
      return aSeq - bSeq;
    });

    const groupIds = new Set(group.ops.map((op) => op.groupId).filter(Boolean));
    if (groupIds.size === 1) {
      group.groupId = Array.from(groupIds)[0];
    }
    group.generated = group.ops.length > 0 && group.ops.every((op) => op.generated);

    const hasCreate = entityCreates.get(group.key) ?? false;
    const hasDelete = entityDeletes.get(group.key) ?? false;
    group.operation = hasCreate ? 'create' : hasDelete ? 'delete' : 'update';

    const fieldMap = aggregates.get(group.key);
    const fieldSet = new Set<string>();
    if (fieldMap) {
      for (const field of fieldMap.keys()) {
        fieldSet.add(field);
      }
    }
    group.changedFields = Array.from(fieldSet);
    group.summary = buildSummary(group.operation, group.changedFields);
    group.sections = buildSections(group.entity, fieldMap ?? new Map());

    const depSet = dependencies.get(group.key);
    if (depSet) {
      const requires: Array<{ key: string; entity: string; name: string }> = [];
      for (const depKey of depSet) {
        const dependency = groups.get(depKey);
        if (!dependency) continue;
        requires.push({
          key: depKey,
          entity: dependency.entity,
          name: dependency.name,
        });
      }
      requires.sort((a, b) => {
        if (a.entity === b.entity) return a.name.localeCompare(b.name);
        return a.entity.localeCompare(b.entity);
      });
      if (requires.length > 0) {
        group.requires = requires;
      }
    }

    results.push(group);
  }

  results.sort((a, b) => {
    if (a.groupId && a.groupId === b.groupId && a.generated !== b.generated) {
      return a.generated ? 1 : -1;
    }
    if (a.updatedAt === b.updatedAt) {
      return a.key.localeCompare(b.key);
    }
    return a.updatedAt < b.updatedAt ? 1 : -1;
  });
  return results;
}
