import type { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import type { getStatus } from '#utils/git/read.ts';

export type ExportResult =
  | { success: true; filename: string | null; opId: number | null; dropped: number; fileCount: number }
  | { success: false; error: string };

export type ExportPreflightChecks = {
  repoExists: boolean;
  manifestValid: boolean;
  remoteReachable: boolean;
  clean: boolean;
  upToDate: boolean;
  ahead: number;
  behind: number;
  identitySet: boolean;
  canWriteToBase: boolean;
  branch: string | null;
};

export type ExportPreflightStatus = Awaited<ReturnType<typeof getStatus>>;

export type ExportPreflight = {
  ok: boolean;
  errors: string[];
  checks: ExportPreflightChecks;
  status?: ExportPreflightStatus;
};

export type ExportPlan = {
  filename: string;
  filepath: string;
  fileContent: string;
  dbSql: string;
  metadataJson: string;
  contentHash: string;
  opIds: number[];
  exportedAt: string;
  opNumber: number;
  ops: Array<NonNullable<ReturnType<typeof pcdOpsQueries.getById>>>;
};

type ExportPreview = {
  ok: boolean;
  errors: string[];
  checks: ExportPreflightChecks;
  status?: ExportPreflightStatus;
  filename?: string;
  filepath?: string;
  content?: string;
  contentHash?: string;
  opIds?: number[];
  opCount?: number;
  filePaths?: string[];
  exportedAt?: string;
  commitMessage?: string;
  gitIdentity?: { name: string; email: string };
};

export type PreviewResult = { success: true; preview: ExportPreview } | { success: false; error: string };

export type ParsedMetadata = {
  operation?: string;
  entity?: string;
  name?: string;
  group_id?: string;
};
