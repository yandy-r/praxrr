import type { MigrationEntityStableIdentity, MigrationReaderIssue } from '#pcd/migration/reader.ts';

type SourceConflictRef = string;

type DeserializeResult = {
  success: boolean;
  filepath?: string;
  error?: string;
};

export function isDeserializeResult(value: unknown): value is DeserializeResult {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  if (!('success' in value)) {
    return false;
  }

  if (typeof (value as { success: unknown }).success !== 'boolean') {
    return false;
  }

  return true;
}

function formatConflictIdentity(identity: MigrationEntityStableIdentity): string {
  return `${identity.key}=${identity.value}`;
}

/**
 * Conflict key for two migration entries. `hasBaseEntityByStableIdentity` matches names with
 * SQLite `lower(name) = lower(?)`, and SQLite's built-in `lower()` folds ASCII only, so fold exactly
 * A-Z → a-z: entries the skip rule would treat as one entity collide here, and names differing only
 * in non-ASCII case stay distinct on both sides.
 */
function conflictIdentityKey(identity: MigrationEntityStableIdentity): string {
  return `${identity.key}=${identity.value.replace(/[A-Z]/g, (char) => char.toLowerCase())}`;
}

function formatConflictPath(
  refs: [SourceConflictRef, SourceConflictRef],
  identity: MigrationEntityStableIdentity
): string {
  const [first, second] = refs;
  return `${formatConflictIdentity(identity)} in ${first} and ${second}`;
}

export class MigrationReaderError extends Error {
  readonly issues: ReadonlyArray<MigrationReaderIssue>;

  constructor(pcdPath: string, issues: ReadonlyArray<MigrationReaderIssue>) {
    super(`Failed to read migration entity sources from ${pcdPath}/entities\n${formatMigrationIssueList(issues)}`);
    this.name = 'MigrationReaderError';
    this.issues = issues;
  }
}

function formatMigrationIssueList(issues: ReadonlyArray<MigrationReaderIssue>): string {
  return issues.map((issue) => `${issue.relativePath}: ${issue.kind} - ${issue.message}`).join('\n');
}

export function validateStableIdentityConflicts(
  migrationEntries: ReadonlyArray<{
    readonly stableIdentity: MigrationEntityStableIdentity;
    readonly sourcePath: string;
  }>
): void {
  const migrationSeen = new Map<string, { identity: MigrationEntityStableIdentity; sourcePath: SourceConflictRef }>();

  for (const entry of migrationEntries) {
    if (!entry.stableIdentity) continue;
    const key = conflictIdentityKey(entry.stableIdentity);
    const other = migrationSeen.get(key);
    if (other) {
      if (other.identity.value === entry.stableIdentity.value) {
        throw new Error(
          `Ambiguous duplicate base import identity (migration/duplicate): ${formatConflictPath(
            [other.sourcePath, entry.sourcePath],
            entry.stableIdentity
          )}`
        );
      }
      throw new Error(
        `Ambiguous duplicate base import identity (migration/duplicate): ${entry.stableIdentity.key} ` +
          `"${other.identity.value}" (${other.sourcePath}) and "${entry.stableIdentity.value}" (${entry.sourcePath}) ` +
          'differ only by case'
      );
    }

    migrationSeen.set(key, { identity: entry.stableIdentity, sourcePath: entry.sourcePath });
  }
}

type TestOnlyStableIdentityMigrationEntry = {
  readonly stableIdentity: MigrationEntityStableIdentity | null;
  readonly sourcePath: string;
};

export function __testOnly_validateStableIdentityConflicts(
  migrationEntries: ReadonlyArray<TestOnlyStableIdentityMigrationEntry>
): void {
  validateStableIdentityConflicts(
    migrationEntries.filter(
      (entry): entry is { readonly stableIdentity: MigrationEntityStableIdentity; readonly sourcePath: string } =>
        entry.stableIdentity !== null
    )
  );
}
