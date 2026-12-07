/**
 * Export preview and form action result types for the database changes page.
 */

import type { GitStatus } from '#utils/git/types.ts';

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

export type ExportPreview = {
  ok: boolean;
  errors: string[];
  checks: ExportPreflightChecks;
  status?: GitStatus;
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

export type ActionResult = {
  type?: 'success' | 'redirect' | 'failure' | 'error';
  success?: boolean;
  error?: string;
  message?: string;
  preview?: ExportPreview;
  dropped?: number;
  alreadyRunning?: boolean;
  queued?: boolean;
  job?: { id?: string | number };
  data?: {
    success?: boolean;
    error?: string;
    message?: string;
    preview?: ExportPreview;
    dropped?: number;
    fileCount?: number;
    filename?: string;
    alreadyRunning?: boolean;
    queued?: boolean;
    job?: { id?: string | number };
    run?: { status: string; error: string | null; recovery: string | null };
    requestedAt?: string;
  };
};
