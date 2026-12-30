/**
 * Git utilities
 */

export * from './types.ts';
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
  fetch,
  fetchTags,
  getRepoInfo,
  isGitRepositoryRoot,
  isLocalRepositorySource,
  pull,
  refreshLocalRepositoryClone,
  resetToCommit,
  resetToRemoteBranch,
  scrubRemoteCredentials,
} from './write.ts';
