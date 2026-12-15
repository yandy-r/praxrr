/**
 * Git utilities
 */

export * from './types.ts';
export type { GetStatusOptions } from './read.ts';
export * from './errors.ts';

export {
  checkForUpdates,
  getBranch,
  getBranches,
  getCommits,
  getDiff,
  getIncomingChanges,
  getStatus,
  readIncomingChanges,
} from './read.ts';

export {
  assertGitRepositoryRoot,
  checkout,
  clone,
  commit,
  fetch,
  fetchTags,
  getRepoInfo,
  isGitRepositoryRoot,
  isLocalRepositorySource,
  pull,
  push,
  refreshLocalRepositoryClone,
  resetToCommit,
  resetToRemoteBranch,
  scrubRemoteCredentials,
  stripUrlCredentials,
} from './write.ts';
export type { GitExecOptions } from './exec.ts';
