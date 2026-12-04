import type { TrashGuideParseResult, TrashGuideParseStatus, TrashGuideSupportedArrType } from './types.ts';

export interface TrashGuideLinkOptions {
  name: string;
  repositoryUrl: string;
  branch?: string;
  arrType: TrashGuideSupportedArrType;
  scoreProfile?: string;
  syncStrategy?: number;
  autoPull?: boolean;
  enabled?: boolean;
}

interface TrashGuideSyncResultCounts {
  commitsBehind: number;
  parseStatus: TrashGuideParseStatus;
  parsedFiles: number;
  failedFiles: number;
  activeOperations: number;
  removedEntities: number;
  renamedEntities: number;
}

export interface TrashGuideSyncSuccess extends TrashGuideSyncResultCounts {
  success: true;
  error?: never;
  failureKind?: never;
}

export interface TrashGuideSyncFailure extends TrashGuideSyncResultCounts {
  success: false;
  error: string;
  /**
   * 'parse' = every discovered file failed to parse (cache left untouched); 'run' = any other
   * failure (fetch, git, persistence, ...).
   */
  failureKind: 'parse' | 'run';
}

export type TrashGuideSyncResult = TrashGuideSyncSuccess | TrashGuideSyncFailure;

/** A parse result that is safe to persist: at least one file parsed. */
export type UsableParseResult = TrashGuideParseResult & { readonly status: 'success' | 'partial' };

export function isUsableParse(parsed: TrashGuideParseResult): parsed is UsableParseResult {
  return parsed.status !== 'failed';
}

/** A parse where every discovered file failed must never reach the cache/mappings. */
export function assertParseUsable(parsed: TrashGuideParseResult): asserts parsed is UsableParseResult {
  if (!isUsableParse(parsed)) {
    throw new TrashGuideSourceValidationError(
      'parse_failed',
      `TRaSH parse failed for every discovered file (${parsed.failed_files})`
    );
  }
}

export interface TrashGuideSourceEntityCounts {
  customFormats: number;
  customFormatGroups: number;
  qualityProfiles: number;
  qualitySizes: number;
  naming: number;
}

export interface TrashGuideSourceResponse {
  id: number;
  name: string;
  repositoryUrl: string;
  branch: string;
  arrType: TrashGuideSupportedArrType;
  scoreProfile: string;
  autoPull: boolean;
  enabled: boolean;
  syncStrategy: number;
  lastSyncedAt: string | null;
  lastCommitHash: string | null;
  entityCounts: TrashGuideSourceEntityCounts;
}

export interface TrashGuideSourceCreateInput {
  name: string;
  repositoryUrl: string;
  branch?: string;
  arrType: string;
  scoreProfile?: string;
  autoPull?: boolean;
  enabled?: boolean;
  syncStrategy?: number;
}

export interface TrashGuideSourceUpdateInput {
  name?: string;
  repositoryUrl?: string;
  branch?: string;
  arrType?: string;
  scoreProfile?: string;
  autoPull?: boolean;
  enabled?: boolean;
  syncStrategy?: number;
}

export class TrashGuideSourceNotFoundError extends Error {
  readonly sourceId: number;

  constructor(sourceId: number) {
    super(`TRaSH source ${sourceId} not found`);
    this.name = 'TrashGuideSourceNotFoundError';
    this.sourceId = sourceId;
  }
}

export class TrashGuideSourceConflictError extends Error {
  readonly conflictField: 'name' | 'repository';

  constructor(conflictField: 'name' | 'repository', message: string) {
    super(message);
    this.name = 'TrashGuideSourceConflictError';
    this.conflictField = conflictField;
  }
}

export type TrashGuideSourceValidationErrorCode =
  'arr_type_invalid' | 'arr_type_mismatch' | 'sync_strategy_invalid' | 'parse_failed';

export class TrashGuideSourceValidationError extends Error {
  readonly code: TrashGuideSourceValidationErrorCode;

  constructor(code: TrashGuideSourceValidationErrorCode, message: string) {
    super(message);
    this.name = 'TrashGuideSourceValidationError';
    this.code = code;
  }
}
