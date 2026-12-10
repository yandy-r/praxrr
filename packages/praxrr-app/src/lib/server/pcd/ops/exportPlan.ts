import { EXPORT_BATCH_METADATA_KEY, pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { entityNameToSlug } from '../migration/slug.ts';
import { listDraftEntityChanges } from './draftChanges.ts';
import { isRepoOpNumberSequence } from './sequenceBands.ts';
import { getMaxOpNumber } from '#pcd/utils/git.ts';
import type { ExportPlan, ParsedMetadata } from './exportTypes.ts';

export const EXPORTED_SQL_DIR = 'ops';

function buildHeader(message: string, opIds: number[], exportedAt: string): string {
  const ids = opIds.join(', ');
  return [
    '-- @operation: export',
    '-- @entity: batch',
    `-- @name: ${message}`,
    `-- @exportedAt: ${exportedAt}`,
    `-- @opIds: ${ids}`,
  ].join('\n');
}

function buildMetadataJson(message: string, opIds: number[], exportedAt: string): string {
  return JSON.stringify({
    operation: 'export',
    entity: 'batch',
    name: message,
    exported_at: exportedAt,
    op_ids: opIds,
    // Import matches only entities/-derived ops, so nothing refreshes this op's
    // last_seen_in_repo_at; the flag exempts it from markBaseOrphaned.
    // Entity YAML is regenerated on export now.
    // ponytail: per-entity export rows would retire this flag.
    [EXPORT_BATCH_METADATA_KEY]: true,
  });
}

function opLabel(op: { metadata?: string | null }): string | null {
  if (!op.metadata) return null;
  try {
    const parsed = JSON.parse(op.metadata) as ParsedMetadata;
    if (!parsed.operation || !parsed.entity || !parsed.name) return null;
    return `${parsed.operation} ${parsed.entity} "${parsed.name}"`;
  } catch {
    return null;
  }
}

function formatOpBlock(op: { id: number; metadata?: string | null; sql: string }): string {
  const label = opLabel(op);
  const trimmedSql = op.sql.trim().replace(/;\s*$/, '');
  const title = label ? ` ( ${label} )` : '';
  return [`-- --- BEGIN op ${op.id}${title}`, `${trimmedSql};`, `-- --- END op ${op.id}`].join('\n');
}

function buildChangeMaps(databaseId: number) {
  const changes = listDraftEntityChanges(databaseId);
  const changeByKey = new Map(changes.map((change) => [change.key, change]));
  const changeByOpId = new Map<number, string>();
  const groupMap = new Map<string, string[]>();

  for (const change of changes) {
    for (const op of change.ops) {
      changeByOpId.set(op.id, change.key);
    }
    if (change.groupId) {
      const entries = groupMap.get(change.groupId) ?? [];
      entries.push(change.key);
      groupMap.set(change.groupId, entries);
    }
  }

  return { changes, changeByKey, changeByOpId, groupMap };
}

function resolveSelectedOps(databaseId: number, opIds: number[]) {
  const { changeByKey, changeByOpId, groupMap } = buildChangeMaps(databaseId);
  const selectedKeys = new Set<string>();
  for (const opId of opIds) {
    const key = changeByOpId.get(opId);
    if (key) selectedKeys.add(key);
  }

  if (selectedKeys.size === 0) {
    return { ops: [], selectedKeys };
  }

  const queue = Array.from(selectedKeys);
  while (queue.length > 0) {
    const key = queue.shift();
    if (!key) continue;
    const change = changeByKey.get(key);
    if (!change) continue;

    if (change.groupId && groupMap.has(change.groupId)) {
      for (const groupKey of groupMap.get(change.groupId) ?? []) {
        if (!selectedKeys.has(groupKey)) {
          selectedKeys.add(groupKey);
          queue.push(groupKey);
        }
      }
    }

    if (change.requires && change.requires.length > 0) {
      for (const requirement of change.requires) {
        const required = changeByKey.get(requirement.key);
        if (!required || required.operation !== 'create') continue;
        if (!selectedKeys.has(required.key)) {
          selectedKeys.add(required.key);
          queue.push(required.key);
        }
      }
    }
  }

  const opMap = new Map<number, ReturnType<typeof pcdOpsQueries.getById>>();
  for (const key of selectedKeys) {
    const change = changeByKey.get(key);
    if (!change) continue;
    for (const op of change.ops) {
      const row = pcdOpsQueries.getById(op.id);
      if (!row || row.database_id !== databaseId || row.origin !== 'base' || row.state !== 'draft') {
        continue;
      }
      opMap.set(row.id, row);
    }
  }

  const ops = Array.from(opMap.values())
    .filter((op): op is NonNullable<typeof op> => !!op)
    .sort((a, b) => (a.sequence ?? a.id) - (b.sequence ?? b.id));

  return { ops, selectedKeys };
}

/**
 * Op number for the next export batch: one past both the highest committed op file and the highest
 * repo op number among published base ops. Repos whose ops/ history was emptied (entities-only) can
 * still hold DB rows with legacy low sequences; the batch row must stay above both or the cache
 * recompile throws "Duplicate order number" (regression guard). Only published ops carry repo
 * op-file numbering: drafts live in their own high band and must not drag the number up, and
 * neither do synthetic YAML entity ops (their band starts at YAML_SEQUENCE_BASE).
 */
export function nextExportOpNumber(databaseId: number, maxRepoOpNumber: number): number {
  const maxDbSequence = pcdOpsQueries
    .listByDatabase(databaseId, 'base')
    .filter((op) => op.state === 'published')
    .map((op) => op.sequence ?? op.id)
    .filter(isRepoOpNumberSequence)
    .reduce((max, sequence) => Math.max(max, sequence), 0);
  return Math.max(maxRepoOpNumber, maxDbSequence) + 1;
}

export async function buildExportPlan(
  databaseId: number,
  opIds: number[],
  message: string,
  repoPath: string,
  exportedAtOverride?: string | null
): Promise<{ success: true; plan: ExportPlan } | { success: false; error: string }> {
  const trimmedMessage = message.trim();
  if (!trimmedMessage) {
    return { success: false, error: 'Commit message is required' };
  }

  const { ops } = resolveSelectedOps(databaseId, opIds);
  if (ops.length === 0) {
    return { success: false, error: 'No draft operations selected' };
  }

  const fallbackTimestamp = new Date().toISOString();
  const exportedAt =
    exportedAtOverride && !Number.isNaN(Date.parse(exportedAtOverride))
      ? new Date(exportedAtOverride).toISOString()
      : fallbackTimestamp;
  const opIdList = ops.map((op) => op.id);
  const header = buildHeader(trimmedMessage, opIdList, exportedAt);
  const body = ops.map((op) => formatOpBlock(op)).join('\n\n');
  const fileContent = `${header}\n\n${body}\n`;
  const dbSql = body.trim();
  const metadataJson = buildMetadataJson(trimmedMessage, opIdList, exportedAt);
  const contentHash = await crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(`${dbSql}\n${metadataJson}`))
    .then((hashBuffer) =>
      Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    );

  const opNumber = nextExportOpNumber(databaseId, await getMaxOpNumber(repoPath));
  // Export numbering is based on committed export-artifact history in ops/ only.
  // Import no longer reads ops/ as a source; these files are retained for audit history.
  const filename = `${opNumber}.${entityNameToSlug(trimmedMessage)}.sql`;

  return {
    success: true,
    plan: {
      filename,
      filepath: `${EXPORTED_SQL_DIR}/${filename}`,
      fileContent,
      dbSql,
      metadataJson,
      contentHash,
      opIds: opIdList,
      exportedAt,
      opNumber,
      ops,
    },
  };
}
