import type { GitStatus } from '#utils/git/types.ts';
import type { listDraftEntityChanges } from './draftChanges.ts';

type DraftEntityChange = ReturnType<typeof listDraftEntityChanges>[number];

/**
 * Upper bound on untracked file entries the Changes API returns. `getStatus` lists every file inside
 * an untracked directory (`-uall`), so a dropped folder or editor junk could otherwise produce
 * thousands of rows; anything past the cap is reported as an overflow count instead (YAN-753).
 */
export const MAX_UNTRACKED_FILE_CHANGES = 200;

/** Working-tree paths owned by the PCD tooling, never offered as file changes. */
const FILE_CHANGE_EXCLUDED_PREFIXES = ['deps/', 'ops/'];

export interface WorkingTreeFileChanges {
  changes: DraftEntityChange[];
  /** Untracked files eligible as file changes but left out because of the cap. */
  untrackedOverflow: number;
}

function isExcluded(filepath: string): boolean {
  return FILE_CHANGE_EXCLUDED_PREFIXES.some((prefix) => filepath.startsWith(prefix));
}

function fileChange(filepath: string, operation: 'create' | 'update', updatedAt: string): DraftEntityChange {
  return {
    key: `file:${filepath}`,
    entity: 'file',
    name: filepath,
    operation,
    summary: operation === 'create' ? 'New file' : 'Modified on disk',
    changedFields: [],
    updatedAt,
    ops: [],
    sections: [],
  };
}

/**
 * Build draft file changes for modified and untracked working-tree files (excluding `deps/` and
 * `ops/`). Modified files are always listed; untracked files are capped at `limit`.
 */
export function buildWorkingTreeFileChanges(
  status: Pick<GitStatus, 'modified' | 'untracked'>,
  updatedAt: string,
  limit: number = MAX_UNTRACKED_FILE_CHANGES
): WorkingTreeFileChanges {
  const changes = status.modified
    .filter((filepath) => !isExcluded(filepath))
    .map((filepath) => fileChange(filepath, 'update', updatedAt));

  const untracked = status.untracked.filter((filepath) => !isExcluded(filepath));
  for (const filepath of untracked.slice(0, limit)) {
    changes.push(fileChange(filepath, 'create', updatedAt));
  }

  return { changes, untrackedOverflow: Math.max(0, untracked.length - limit) };
}

/**
 * Cap the raw `untracked` list returned in the API `status` payload. Export path validation reads
 * git status on the server, so trimming the response does not change which paths can be exported.
 */
export function capStatusUntracked(
  status: GitStatus,
  limit: number = MAX_UNTRACKED_FILE_CHANGES
): { status: GitStatus; untrackedTotal: number } {
  const untrackedTotal = status.untracked.length;
  if (untrackedTotal <= limit) {
    return { status, untrackedTotal };
  }
  return { status: { ...status, untracked: status.untracked.slice(0, limit) }, untrackedTotal };
}
