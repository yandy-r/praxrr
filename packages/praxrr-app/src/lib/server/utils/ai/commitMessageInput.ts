/**
 * Builds the text the AI commit-message generator reads for the changes page selection.
 *
 * Draft changes are PCD ops held in the app database, not files on disk, so a working-tree diff alone
 * misses them. Each selected change becomes one line in the `N.operation-entity-name.sql` shape the
 * generator prompt expects, followed by its summary and changed fields.
 */

/** Fields of a draft entity change the generator input needs. */
export type CommitMessageChange = {
  entity: string;
  name: string;
  operation: string;
  summary: string;
  changedFields: string[];
  ops: ReadonlyArray<{ id: number }>;
};

/** Validated body of `POST /api/databases/{id}/generate-commit-message`. */
export type GenerateCommitMessageRequest = {
  opIds: number[];
  files: string[];
};

/** Thrown when the request body does not match {@link GenerateCommitMessageRequest}. */
export class InvalidCommitMessageRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCommitMessageRequestError';
  }
}

function readList<T>(body: Record<string, unknown>, field: string, isItem: (value: unknown) => value is T): T[] {
  const value = body[field];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isItem)) {
    throw new InvalidCommitMessageRequestError(
      `"${field}" must be an array of ${field === 'opIds' ? 'op ids' : 'paths'}`
    );
  }
  return value;
}

const isOpId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isPath = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Validates the generate request body; both lists are optional but at least one must be non-empty. */
export function parseGenerateCommitMessageRequest(body: unknown): GenerateCommitMessageRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InvalidCommitMessageRequestError('Request body must be a JSON object');
  }
  const record = body as Record<string, unknown>;
  const opIds = readList(record, 'opIds', isOpId);
  const files = readList(record, 'files', isPath);
  if (opIds.length === 0 && files.length === 0) {
    throw new InvalidCommitMessageRequestError('Select at least one change');
  }
  return { opIds, files };
}

/** Describes the draft changes that own any of `opIds`, one numbered line per change. */
export function describeSelectedChanges(
  changes: ReadonlyArray<CommitMessageChange>,
  opIds: ReadonlyArray<number>
): string {
  const wanted = new Set(opIds);
  const lines: string[] = [];
  for (const change of changes) {
    if (change.entity === 'file') continue;
    if (!change.ops.some((op) => wanted.has(op.id))) continue;
    const index = lines.length + 1;
    const details = [
      change.summary.trim(),
      change.changedFields.length > 0 ? `fields: ${change.changedFields.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ');
    const header = `${index}.${change.operation}-${change.entity}-${change.name}.sql`;
    lines.push(details ? `${header} (${details})` : header);
  }
  return lines.join('\n');
}
