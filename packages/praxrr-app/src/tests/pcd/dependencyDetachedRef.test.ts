/**
 * Regression (ITC-2248): a schema dependency checked out at a tag sits on a detached HEAD. It must
 * be recognised as already at the required ref (no mismatch, no fetch) instead of comparing the
 * dependency's `pcd.json` `version` with the ref. When a sync does fail on a fetch, the startup log
 * must carry the failure kind, the redacted git detail, the dependency name and the required ref.
 */
import { assert, assertEquals } from '@std/assert';
import { validateDependencies } from '#pcd/git/dependencies.ts';
import { logger } from '#logger/logger.ts';

const SCHEMA_DEPENDENCY_URL = 'https://github.com/yandy-r/praxrr-schema';
const SCHEMA_REF_ENV = 'PRAXRR_SCHEMA_REF';
const SCHEMA_PATH_ENV = 'PRAXRR_SCHEMA_LOCAL_PATH';
const PINNED_TAG = 'v0.7.1';

interface LoggedEntry {
  level: 'warn' | 'error';
  message: string;
  meta: Record<string, unknown>;
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await new Deno.Command('git', {
    args: ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    cwd,
    stdout: 'piped',
    stderr: 'piped',
  }).output();
  if (code !== 0) throw new Error(`git ${args.join(' ')} failed: ${new TextDecoder().decode(stderr)}`);
  return new TextDecoder().decode(stdout).trim();
}

async function writeSchemaCommit(depPath: string, sql: string, message: string): Promise<void> {
  await Deno.writeTextFile(`${depPath}/ops/0.schema.sql`, sql);
  await git(depPath, 'add', '-A');
  await git(depPath, 'commit', '-q', '-m', message);
}

/**
 * A PCD whose schema dependency clone is checked out (detached) at `checkoutRef`, with the pinned tag
 * present locally. Its `origin` points at a path that does not exist, so any fetch fails.
 */
async function withDetachedSchemaDependency(
  checkoutRef: 'tag' | 'newer-commit',
  run: (pcdPath: string, logs: LoggedEntry[]) => Promise<void>
): Promise<void> {
  const root = await Deno.makeTempDir({ prefix: 'praxrr-dep-detached-' });
  const pcdPath = `${root}/pcd`;
  const depPath = `${pcdPath}/deps/praxrr-schema`;
  const previousRef = Deno.env.get(SCHEMA_REF_ENV);
  const previousPath = Deno.env.get(SCHEMA_PATH_ENV);
  const originalLogger = { info: logger.info, debug: logger.debug, warn: logger.warn, error: logger.error };
  const logs: LoggedEntry[] = [];

  try {
    const record = (level: LoggedEntry['level']) =>
      (async (message: string, options?: { meta?: Record<string, unknown> }) => {
        logs.push({ level, message, meta: options?.meta ?? {} });
      }) as typeof logger.warn;
    logger.info = (async () => {}) as typeof logger.info;
    logger.debug = (async () => {}) as typeof logger.debug;
    logger.warn = record('warn');
    logger.error = record('error') as typeof logger.error;
    Deno.env.delete(SCHEMA_PATH_ENV);
    Deno.env.set(SCHEMA_REF_ENV, PINNED_TAG);

    await Deno.mkdir(`${depPath}/ops`, { recursive: true });
    await Deno.writeTextFile(
      `${pcdPath}/pcd.json`,
      JSON.stringify({
        name: 'Detached Fixture',
        version: '1.0.0',
        description: 'fixture',
        dependencies: { [SCHEMA_DEPENDENCY_URL]: 'main' },
        praxrr: { minimum_version: '2.1.0' },
      })
    );
    // The schema manifest's `version` is not a git ref; the real schema repo has no `1.0.0` ref.
    await Deno.writeTextFile(
      `${depPath}/pcd.json`,
      JSON.stringify({
        name: 'schema',
        version: '1.0.0',
        description: 'schema fixture',
        praxrr: { minimum_version: '2.1.0' },
      })
    );

    await git(depPath, 'init', '-q', '-b', 'main');
    await writeSchemaCommit(depPath, '-- schema v0.7.1\n', 'schema v0.7.1');
    await git(depPath, 'tag', PINNED_TAG);
    await writeSchemaCommit(depPath, '-- schema next\n', 'schema next');
    await git(depPath, 'remote', 'add', 'origin', `${root}/missing-remote`);
    await git(depPath, 'checkout', '-q', '--detach', checkoutRef === 'tag' ? PINNED_TAG : 'main');

    await run(pcdPath, logs);
  } finally {
    Object.assign(logger, originalLogger);
    if (previousRef === undefined) Deno.env.delete(SCHEMA_REF_ENV);
    else Deno.env.set(SCHEMA_REF_ENV, previousRef);
    if (previousPath === undefined) Deno.env.delete(SCHEMA_PATH_ENV);
    else Deno.env.set(SCHEMA_PATH_ENV, previousPath);
    await Deno.remove(root, { recursive: true }).catch(() => {});
  }
}

Deno.test(
  'a schema dependency checked out at the PRAXRR_SCHEMA_REF tag is current: no mismatch, no fetch',
  async () => {
    await withDetachedSchemaDependency('tag', async (pcdPath, logs) => {
      // origin is unreachable, so a fetch would log an error and return false.
      assertEquals(await validateDependencies(pcdPath), true);
      assertEquals(logs, []);
    });
  }
);

Deno.test('a failed dependency fetch logs its kind, redacted detail, dependency and required ref', async () => {
  await withDetachedSchemaDependency('newer-commit', async (pcdPath, logs) => {
    assertEquals(await validateDependencies(pcdPath), false);

    const mismatch = logs.find((entry) => entry.level === 'warn');
    assert(mismatch, 'expected a ref mismatch warning');
    assertEquals(mismatch.meta.required, PINNED_TAG);
    assert(
      typeof mismatch.meta.installed === 'string' && /^[0-9a-f]{12}$/.test(mismatch.meta.installed),
      `installed should be the short commit, not the manifest version: ${mismatch.meta.installed}`
    );

    const failure = logs.find((entry) => entry.level === 'error');
    assert(failure, 'expected a dependency validation error');
    assertEquals(failure.message, 'Failed to validate dependencies');
    assertEquals(failure.meta.repoName, 'praxrr-schema');
    assertEquals(failure.meta.requiredRef, PINNED_TAG);
    assertEquals(failure.meta.fetchFailureKind, 'unknown');
    assert(
      typeof failure.meta.fetchFailureDetail === 'string' && failure.meta.fetchFailureDetail.length > 0,
      'expected the redacted git detail'
    );
  });
});
