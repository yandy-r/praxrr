/**
 * PCD Dependency Resolution
 * Handles cloning and managing PCD dependencies using git refs (tags or branches)
 */

import { checkout, clone, fetch, fetchTags, getBranch, isGitFetchError } from '#utils/git/index.ts';
import { execGit, execGitSafe } from '#utils/git/exec.ts';
import { getDependencyDirName, loadManifest, resolveSchemaDependencyUrl } from '../manifest/manifest.ts';
import { DependencyError } from '../core/errors.ts';
import { logger } from '#logger/logger.ts';

const SCHEMA_REF_OVERRIDE_ENV = 'PRAXRR_SCHEMA_REF';
const SCHEMA_PATH_OVERRIDE_ENV = 'PRAXRR_SCHEMA_LOCAL_PATH';

/**
 * Get dependency path
 */
function getDependencyPath(pcdPath: string, repoName: string): string {
  return `${pcdPath}/deps/${repoName}`;
}

interface DependencyTarget {
  repoUrl: string;
  manifestRef: string;
  repoName: string;
  depPath: string;
}

async function lstatOrNull(path: string): Promise<Deno.FileInfo | null> {
  try {
    return await Deno.lstat(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/**
 * Resolve every manifest dependency to a directory confined to `<pcdPath>/deps`.
 * Runs before any filesystem or git mutation so an untrusted upstream manifest fails the
 * whole operation closed: names must be a single plain path segment (enforced by
 * getDependencyDirName), and neither `deps/` nor an existing dependency entry may be a
 * symlink that could redirect writes elsewhere.
 */
async function resolveDependencyTargets(
  pcdPath: string,
  dependencies: Record<string, string>
): Promise<DependencyTarget[]> {
  const targets: DependencyTarget[] = [];
  for (const [repoUrl, manifestRef] of Object.entries(dependencies)) {
    const repoName = getDependencyDirName(repoUrl);
    targets.push({ repoUrl, manifestRef, repoName, depPath: getDependencyPath(pcdPath, repoName) });
  }

  const depsInfo = await lstatOrNull(`${pcdPath}/deps`);
  if (depsInfo && (depsInfo.isSymlink || !depsInfo.isDirectory)) {
    throw new DependencyError('Dependency directory deps/ must be a real directory inside the database');
  }
  for (const target of targets) {
    if ((await lstatOrNull(target.depPath))?.isSymlink) {
      throw new DependencyError(`Dependency directory deps/${target.repoName} must not be a symlink`, target.repoUrl);
    }
  }

  return targets;
}

/**
 * Check if a directory exists
 */
async function dirExists(path: string): Promise<boolean> {
  try {
    const stat = await Deno.stat(path);
    return stat.isDirectory;
  } catch {
    return false;
  }
}

async function copyPathRecursive(sourcePath: string, targetPath: string): Promise<void> {
  const sourceStat = await Deno.stat(sourcePath);

  if (sourceStat.isFile) {
    await Deno.copyFile(sourcePath, targetPath);
    return;
  }

  if (!sourceStat.isDirectory) {
    throw new Error(`Unsupported dependency source entry type at "${sourcePath}"`);
  }

  await Deno.mkdir(targetPath, { recursive: true });
  for await (const entry of Deno.readDir(sourcePath)) {
    const entrySourcePath = `${sourcePath}/${entry.name}`;
    const entryTargetPath = `${targetPath}/${entry.name}`;
    await copyPathRecursive(entrySourcePath, entryTargetPath);
  }
}

async function installLocalDependency(depPath: string, localSourcePath: string, scope: 'schema'): Promise<void> {
  const sourceStat = await Deno.stat(localSourcePath).catch(() => null);
  if (!sourceStat?.isDirectory) {
    throw new Error(`Configured local ${scope} dependency path is not a directory: ${localSourcePath}`);
  }

  const sourceOpsPath = `${localSourcePath}/ops`;
  const sourceManifestPath = `${localSourcePath}/pcd.json`;
  const opsStat = await Deno.stat(sourceOpsPath).catch(() => null);
  const manifestStat = await Deno.stat(sourceManifestPath).catch(() => null);
  if (!opsStat?.isDirectory) {
    throw new Error(`Configured local ${scope} dependency path is missing "ops/": ${localSourcePath}`);
  }
  if (!manifestStat?.isFile) {
    throw new Error(`Configured local ${scope} dependency path is missing "pcd.json": ${localSourcePath}`);
  }

  try {
    await Deno.remove(depPath, { recursive: true });
  } catch {
    // Fresh install path.
  }

  await Deno.mkdir(depPath, { recursive: true });
  await copyPathRecursive(sourceOpsPath, `${depPath}/ops`);
  await Deno.copyFile(sourceManifestPath, `${depPath}/pcd.json`);
}

/**
 * Clone and checkout a dependency at a specific tag
 * Keeps .git, ops, and pcd.json - removes everything else
 */
async function cloneDependency(
  depPath: string,
  repoUrl: string,
  version: string,
  personalAccessToken?: string
): Promise<void> {
  // Clone the dependency repository
  await clone(repoUrl, depPath, undefined, personalAccessToken);

  // Checkout the specific version tag
  await checkout(depPath, version);

  // Clean up dependency - keep only .git, ops folder and pcd.json
  const keepItems = new Set(['.git', 'ops', 'pcd.json']);

  for await (const entry of Deno.readDir(depPath)) {
    if (!keepItems.has(entry.name)) {
      const itemPath = `${depPath}/${entry.name}`;
      await Deno.remove(itemPath, { recursive: true });
    }
  }
}

interface InstalledDependencyState {
  /** Human-readable installed ref for logs: branch, exact tag, short commit, or manifest version. */
  label: string | null;
  /** Whether the checkout already sits on the required ref. */
  atRequiredRef: boolean;
}

/** Resolve a ref to a commit id in the dependency clone, or null when it does not resolve locally. */
async function resolveLocalCommit(depPath: string, ref: string): Promise<string | null> {
  // Refs come from the manifest or PRAXRR_SCHEMA_REF; never let one be read as a git option.
  if (ref.startsWith('-')) return null;
  return await execGitSafe(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], depPath);
}

async function readManifestVersion(depPath: string): Promise<string | null> {
  try {
    const manifest = JSON.parse(await Deno.readTextFile(`${depPath}/pcd.json`));
    return typeof manifest.version === 'string' ? manifest.version : null;
  } catch {
    return null;
  }
}

/**
 * Work out which ref a dependency is checked out at and whether it matches `requiredRef`.
 *
 * A dependency checked out at a tag is on a detached HEAD, so it has no branch name. Its `pcd.json`
 * `version` is not a git ref, so instead compare the commit HEAD points at with the commit the
 * required ref resolves to in the local clone (ITC-2248).
 */
async function getInstalledDependencyState(depPath: string, requiredRef: string): Promise<InstalledDependencyState> {
  // Without its own .git, git would walk up and report the database clone's branch.
  if (await dirExists(`${depPath}/.git`)) {
    try {
      const currentBranch = await getBranch(depPath);
      if (currentBranch && currentBranch !== 'HEAD') {
        return { label: currentBranch, atRequiredRef: currentBranch === requiredRef };
      }

      const headCommit = await resolveLocalCommit(depPath, 'HEAD');
      if (headCommit) {
        const requiredCommit = await resolveLocalCommit(depPath, requiredRef);
        const exactTag = await execGitSafe(['describe', '--tags', '--exact-match', 'HEAD'], depPath);
        return {
          label: exactTag || headCommit.slice(0, 12),
          atRequiredRef: requiredCommit !== null && requiredCommit === headCommit,
        };
      }
    } catch {
      // Unreadable dependency repository; fall back to manifest check.
    }
  }

  // Legacy dependency without its own clone: only the manifest version is available.
  const manifestVersion = await readManifestVersion(depPath);
  return { label: manifestVersion, atRequiredRef: manifestVersion === requiredRef };
}

/** Dependency context attached to a sync failure so the startup log can name what failed. */
interface DependencyFailureContext {
  repoName: string;
  requiredRef: string;
}

const dependencyFailureContext = new WeakMap<object, DependencyFailureContext>();

/** Log metadata for a dependency sync failure: kind and redacted git detail for fetch failures. */
function describeDependencyFailure(error: unknown): Record<string, unknown> {
  const context = typeof error === 'object' && error !== null ? dependencyFailureContext.get(error) : undefined;
  return {
    error: String(error),
    ...(context ? { repoName: context.repoName, requiredRef: context.requiredRef } : {}),
    ...(isGitFetchError(error) ? { fetchFailureKind: error.kind, fetchFailureDetail: error.detail } : {}),
  };
}

/**
 * Update a dependency to a new ref using fetch + checkout
 */
async function updateDependency(depPath: string, version: string, personalAccessToken?: string): Promise<void> {
  await fetch(depPath, { personalAccessToken });
  await fetchTags(depPath, { personalAccessToken });

  const remoteBranchRef = `origin/${version}`;
  const hasRemoteBranch = (await execGitSafe(['rev-parse', '--verify', '--quiet', remoteBranchRef], depPath)) !== null;

  if (!hasRemoteBranch) {
    await checkout(depPath, version);
    return;
  }

  const checkedOutBranch = await execGitSafe(['checkout', version], depPath);
  if (checkedOutBranch === null) {
    await execGit(['checkout', '-B', version, remoteBranchRef], depPath);
  }
  await execGit(['reset', '--hard', remoteBranchRef], depPath);
}

function getRequiredDependencyRef(repoUrl: string, manifestRef: string, schemaDependencyUrl: string): string {
  if (repoUrl !== schemaDependencyUrl) {
    return manifestRef;
  }

  const overrideRef = Deno.env.get(SCHEMA_REF_OVERRIDE_ENV)?.trim();
  if (!overrideRef) {
    return manifestRef;
  }

  return overrideRef;
}

function getSchemaLocalPathOverride(repoUrl: string, schemaDependencyUrl: string): string | null {
  if (repoUrl !== schemaDependencyUrl) {
    return null;
  }

  const overridePath = Deno.env.get(SCHEMA_PATH_OVERRIDE_ENV)?.trim();
  if (!overridePath) {
    return null;
  }

  return overridePath;
}

/**
 * Process all dependencies for a PCD (initial clone)
 * Called when linking a new database
 */
export async function processDependencies(pcdPath: string, personalAccessToken?: string): Promise<void> {
  const manifest = await loadManifest(pcdPath);
  const schemaDependencyUrl = resolveSchemaDependencyUrl(manifest.dependencies);

  if (!manifest.dependencies || Object.keys(manifest.dependencies).length === 0) {
    return;
  }

  const targets = await resolveDependencyTargets(pcdPath, manifest.dependencies);
  await Deno.mkdir(`${pcdPath}/deps`, { recursive: true });

  for (const { repoUrl, manifestRef: version, repoName, depPath } of targets) {
    const requiredRef = getRequiredDependencyRef(repoUrl, version, schemaDependencyUrl);
    const schemaLocalPathOverride = getSchemaLocalPathOverride(repoUrl, schemaDependencyUrl);

    if (schemaLocalPathOverride) {
      await installLocalDependency(depPath, schemaLocalPathOverride, 'schema');
      await loadManifest(depPath);

      await logger.debug(`Installed dependency ${repoName} from local path override`, {
        source: 'PCDDependencies',
        meta: {
          pcdPath,
          repoName,
          schemaDependencyUrl,
          localSourcePath: schemaLocalPathOverride,
          env: SCHEMA_PATH_OVERRIDE_ENV,
        },
      });

      continue;
    }

    // Clone and checkout the dependency
    await cloneDependency(depPath, repoUrl, requiredRef, personalAccessToken);

    // Validate the dependency's manifest
    await loadManifest(depPath);

    await logger.debug(`Installed dependency ${repoName}@${requiredRef}`, {
      source: 'PCDDependencies',
      meta: { pcdPath, repoName, manifestRef: version, resolvedRef: requiredRef },
    });
  }
}

/**
 * Sync dependencies - update any that have changed versions
 * Uses fetch + checkout instead of re-cloning
 */
export async function syncDependencies(pcdPath: string, personalAccessToken?: string): Promise<void> {
  const manifest = await loadManifest(pcdPath);
  const schemaDependencyUrl = resolveSchemaDependencyUrl(manifest.dependencies);

  if (!manifest.dependencies || Object.keys(manifest.dependencies).length === 0) {
    return;
  }

  const targets = await resolveDependencyTargets(pcdPath, manifest.dependencies);
  await Deno.mkdir(`${pcdPath}/deps`, { recursive: true });

  for (const { repoUrl, manifestRef, repoName, depPath } of targets) {
    const requiredRef = getRequiredDependencyRef(repoUrl, manifestRef, schemaDependencyUrl);
    const schemaLocalPathOverride = getSchemaLocalPathOverride(repoUrl, schemaDependencyUrl);

    if (schemaLocalPathOverride) {
      await installLocalDependency(depPath, schemaLocalPathOverride, 'schema');
      await loadManifest(depPath);

      await logger.info(`Refreshed dependency ${repoName} from local path override`, {
        source: 'PCDDependencies',
        meta: {
          pcdPath,
          repoName,
          schemaDependencyUrl,
          localSourcePath: schemaLocalPathOverride,
          env: SCHEMA_PATH_OVERRIDE_ENV,
        },
      });

      continue;
    }

    try {
      await syncDependencyTarget(
        { repoUrl, manifestRef, repoName, depPath },
        requiredRef,
        pcdPath,
        personalAccessToken
      );
    } catch (error) {
      // Keep the original error (callers inspect GitFetchError) and remember which dependency failed.
      if (typeof error === 'object' && error !== null) {
        dependencyFailureContext.set(error, { repoName, requiredRef });
      }
      throw error;
    }
  }
}

async function syncDependencyTarget(
  { repoUrl, manifestRef, repoName, depPath }: DependencyTarget,
  requiredRef: string,
  pcdPath: string,
  personalAccessToken?: string
): Promise<void> {
  const { label: installedVersion, atRequiredRef } = await getInstalledDependencyState(depPath, requiredRef);

  // Already at correct version
  if (atRequiredRef) {
    return;
  }

  // Check if dependency exists with .git folder
  const hasGitFolder = await dirExists(`${depPath}/.git`);

  if (hasGitFolder) {
    // Fetch tags and checkout new version
    await updateDependency(depPath, requiredRef, personalAccessToken);
    await logger.info(`Updated dependency ${repoName}: ${installedVersion} -> ${requiredRef}`, {
      source: 'PCDDependencies',
      meta: { pcdPath, repoName, from: installedVersion, to: requiredRef, manifestRef },
    });
  } else {
    // No .git folder (legacy or corrupted) - re-clone
    try {
      await Deno.remove(depPath, { recursive: true });
    } catch {
      // Didn't exist
    }
    await cloneDependency(depPath, repoUrl, requiredRef, personalAccessToken);
    await logger.info(`Re-cloned dependency ${repoName}@${requiredRef}`, {
      source: 'PCDDependencies',
      meta: { pcdPath, repoName, manifestRef, resolvedRef: requiredRef },
    });
  }

  // Validate the dependency's manifest
  await loadManifest(depPath);
}

/**
 * Validate and fix dependencies on startup
 * Ensures all deps exist and are at the correct version
 */
export async function validateDependencies(pcdPath: string, personalAccessToken?: string): Promise<boolean> {
  try {
    const manifest = await loadManifest(pcdPath);
    const schemaDependencyUrl = resolveSchemaDependencyUrl(manifest.dependencies);

    if (!manifest.dependencies || Object.keys(manifest.dependencies).length === 0) {
      return true;
    }

    const targets = await resolveDependencyTargets(pcdPath, manifest.dependencies);
    let allValid = true;

    for (const { repoUrl, manifestRef, repoName, depPath } of targets) {
      const requiredRef = getRequiredDependencyRef(repoUrl, manifestRef, schemaDependencyUrl);
      const schemaLocalPathOverride = getSchemaLocalPathOverride(repoUrl, schemaDependencyUrl);

      if (schemaLocalPathOverride) {
        await installLocalDependency(depPath, schemaLocalPathOverride, 'schema');
        await loadManifest(depPath);
        await logger.debug(`Validated dependency ${repoName} via local path override`, {
          source: 'PCDDependencies',
          meta: {
            pcdPath,
            repoName,
            schemaDependencyUrl,
            localSourcePath: schemaLocalPathOverride,
            env: SCHEMA_PATH_OVERRIDE_ENV,
          },
        });
        continue;
      }

      // Check if dependency exists
      if (!(await dirExists(depPath))) {
        await logger.warn(`Missing dependency ${repoName}, will install`, {
          source: 'PCDDependencies',
          meta: { pcdPath, repoName },
        });
        allValid = false;
        continue;
      }

      // Check version
      const { label: installedVersion, atRequiredRef } = await getInstalledDependencyState(depPath, requiredRef);
      if (!atRequiredRef) {
        await logger.warn(`Dependency ${repoName} ref mismatch: ${installedVersion} != ${requiredRef}`, {
          source: 'PCDDependencies',
          meta: { pcdPath, repoName, installed: installedVersion, required: requiredRef, manifestRef },
        });
        allValid = false;
      }

      // Validate manifest
      try {
        await loadManifest(depPath);
      } catch {
        await logger.warn(`Dependency ${repoName} has invalid manifest`, {
          source: 'PCDDependencies',
          meta: { pcdPath, repoName },
        });
        allValid = false;
      }
    }

    // If any issues found, run sync to fix them
    if (!allValid) {
      await syncDependencies(pcdPath, personalAccessToken);
    }

    return true;
  } catch (error) {
    await logger.error('Failed to validate dependencies', {
      source: 'PCDDependencies',
      meta: { pcdPath, ...describeDependencyFailure(error) },
    });
    return false;
  }
}
