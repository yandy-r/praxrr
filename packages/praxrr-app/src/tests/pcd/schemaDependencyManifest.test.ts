/**
 * Regression (YAN-3962): packages/praxrr-db/pcd.json must pin an existing schema mirror release tag
 * (`v<schema-version>`), packages/praxrr-schema/pcd.json must track schema releases with a valid
 * `praxrr.minimum_version`, and linking praxrr-db without PRAXRR_SCHEMA_REF must check out the
 * pinned ref cleanly.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, assertEquals, assertMatch, assertRejects } from '@std/assert';
import { processDependencies, validateDependencies } from '#pcd/git/dependencies.ts';
import { loadManifest } from '#pcd/manifest/manifest.ts';
import { logger } from '#logger/logger.ts';

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const SCHEMA_DEPENDENCY_URL = 'https://github.com/yandy-r/praxrr-schema';
const SCHEMA_REF_ENV = 'PRAXRR_SCHEMA_REF';
const SCHEMA_PATH_ENV = 'PRAXRR_SCHEMA_LOCAL_PATH';
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function parseSemver(version: string): [number, number, number] {
  const match = SEMVER_RE.exec(version);
  assert(match, `Expected X.Y.Z semver, got "${version}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

async function git(cwd: string, args: string[], env: Record<string, string> = {}): Promise<string> {
  const { code, stdout, stderr } = await new Deno.Command('git', {
    args: ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    cwd,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...env },
  }).output();
  if (code !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${new TextDecoder().decode(stderr)}`);
  }
  return new TextDecoder().decode(stdout).trim();
}

async function gitSafe(cwd: string, args: string[]): Promise<string | null> {
  try {
    return await git(cwd, args);
  } catch {
    return null;
  }
}

async function withHermeticSchemaMirror(
  manifestOverrides: ((manifest: Record<string, unknown>) => void) | null,
  run: (ctx: {
    pcdPath: string;
    root: string;
    expectedTag: string;
    logs: Array<{ level: string; message: string }>;
  }) => Promise<void>
): Promise<void> {
  const root = await Deno.makeTempDir({ prefix: 'praxrr-schema-ref-' });
  const schemaRemote = join(root, 'praxrr-schema');
  const pcdPath = join(root, 'praxrr-db');
  const globalConfig = join(root, 'gitconfig');
  const schemaDeno = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, 'packages/praxrr-schema/deno.json')));
  const expectedTag = `v${schemaDeno.version}`;

  const previousEnv: Record<string, string | undefined> = {
    [SCHEMA_REF_ENV]: Deno.env.get(SCHEMA_REF_ENV),
    [SCHEMA_PATH_ENV]: Deno.env.get(SCHEMA_PATH_ENV),
    GIT_CONFIG_GLOBAL: Deno.env.get('GIT_CONFIG_GLOBAL'),
    GIT_CONFIG_NOSYSTEM: Deno.env.get('GIT_CONFIG_NOSYSTEM'),
  };
  const originalFetch = globalThis.fetch;
  const originalLogger = { info: logger.info, debug: logger.debug, warn: logger.warn, error: logger.error };
  const logs: Array<{ level: string; message: string }> = [];

  try {
    logger.info = (async () => {}) as typeof logger.info;
    logger.debug = (async () => {}) as typeof logger.debug;
    logger.warn = (async (message: string) => {
      logs.push({ level: 'warn', message });
    }) as typeof logger.warn;
    logger.error = (async (message: string) => {
      logs.push({ level: 'error', message });
    }) as typeof logger.error;

    // Seed a local mirror of packages/praxrr-schema tagged with the mirror tag `v<version>`.
    await Deno.mkdir(join(schemaRemote, 'ops'), { recursive: true });
    await Deno.copyFile(join(REPO_ROOT, 'packages/praxrr-schema/pcd.json'), join(schemaRemote, 'pcd.json'));
    for await (const entry of Deno.readDir(join(REPO_ROOT, 'packages/praxrr-schema/ops'))) {
      if (entry.isFile) {
        await Deno.copyFile(
          join(REPO_ROOT, 'packages/praxrr-schema/ops', entry.name),
          join(schemaRemote, 'ops', entry.name)
        );
      }
    }
    await git(schemaRemote, ['init', '-q', '-b', 'main']);
    await git(schemaRemote, ['add', '-A']);
    await git(schemaRemote, ['commit', '-q', '-m', `release schema ${expectedTag}`]);
    await git(schemaRemote, ['tag', expectedTag]);

    // Seed the PCD from the real packages/praxrr-db/pcd.json.
    await Deno.mkdir(pcdPath, { recursive: true });
    const dbManifest = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, 'packages/praxrr-db/pcd.json')));
    if (manifestOverrides) {
      manifestOverrides(dbManifest);
    }
    await Deno.writeTextFile(join(pcdPath, 'pcd.json'), JSON.stringify(dbManifest, null, 2) + '\n');

    // Route the GitHub schema URL to the local mirror so no network traffic occurs.
    await Deno.writeTextFile(globalConfig, `[url "file://${schemaRemote}"]\n\tinsteadOf = ${SCHEMA_DEPENDENCY_URL}\n`);
    globalThis.fetch = (() =>
      Promise.resolve(new Response(JSON.stringify({ private: false }), { status: 200 }))) as typeof globalThis.fetch;

    Deno.env.delete(SCHEMA_REF_ENV);
    Deno.env.delete(SCHEMA_PATH_ENV);
    Deno.env.set('GIT_CONFIG_GLOBAL', globalConfig);
    Deno.env.set('GIT_CONFIG_NOSYSTEM', '1');

    await run({ pcdPath, root, expectedTag, logs });
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(logger, originalLogger);
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
    await Deno.remove(root, { recursive: true }).catch(() => {});
  }
}

Deno.test('monorepo manifests pin praxrr-db to the current schema release tag and align versions', async () => {
  const appPkg = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, 'package.json')));
  const dbDeno = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, 'packages/praxrr-db/deno.json')));
  const schemaDeno = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, 'packages/praxrr-schema/deno.json')));
  const releaseManifest = JSON.parse(await Deno.readTextFile(join(REPO_ROOT, '.release-please-manifest.json')));

  const dbManifest = await loadManifest(join(REPO_ROOT, 'packages/praxrr-db'));
  const schemaManifest = await loadManifest(join(REPO_ROOT, 'packages/praxrr-schema'));

  assertEquals(schemaManifest.version, schemaDeno.version);
  assertEquals(schemaManifest.version, releaseManifest['packages/praxrr-schema']);
  assertEquals(dbManifest.version, dbDeno.version);
  assertEquals(dbManifest.version, releaseManifest['packages/praxrr-db']);

  const pinnedRef = dbManifest.dependencies?.[SCHEMA_DEPENDENCY_URL];
  assertEquals(pinnedRef, `v${schemaDeno.version}`);
  assertMatch(pinnedRef ?? '', /^v\d+\.\d+\.\d+$/);

  assert(
    compareSemver(schemaManifest.praxrr.minimum_version, appPkg.version) <= 0,
    `praxrr-schema minimum_version (${schemaManifest.praxrr.minimum_version}) exceeds app version (${appPkg.version})`
  );

  // When full git tags are available (non-shallow checkout), verify the monorepo release tag exists.
  const schemaTags = await gitSafe(REPO_ROOT, ['tag', '-l', 'schema/v*']);
  if (schemaTags && schemaTags.length > 0) {
    const resolved = await gitSafe(REPO_ROOT, ['rev-parse', '--verify', '--quiet', `refs/tags/schema/${pinnedRef}`]);
    assert(resolved, `Pinned schema ref "${pinnedRef}" has no matching monorepo tag "schema/${pinnedRef}"`);
  }
});

Deno.test('processDependencies clones praxrr-db without PRAXRR_SCHEMA_REF using the pinned schema tag', async () => {
  await withHermeticSchemaMirror(null, async ({ pcdPath, root, expectedTag, logs }) => {
    await processDependencies(pcdPath);

    const depPath = join(pcdPath, 'deps', 'praxrr-schema');
    const checkedOutTag = await git(depPath, ['describe', '--tags', '--exact-match', 'HEAD']);
    assertEquals(checkedOutTag, expectedTag);

    const schemaSql = await Deno.stat(join(depPath, 'ops', '0.schema.sql'));
    assert(schemaSql.isFile);
    const depManifest = await loadManifest(depPath);
    assertEquals(depManifest.name, 'schema');

    // Point origin at a missing remote: validateDependencies must recognise the pinned tag as current without fetching.
    await git(depPath, ['remote', 'set-url', 'origin', join(root, 'missing-remote')]);
    assertEquals(await validateDependencies(pcdPath), true);
    assertEquals(logs, []);
  });
});

Deno.test('processDependencies fails when a PCD pins a schema ref that does not exist', async () => {
  await withHermeticSchemaMirror(
    (manifest) => {
      manifest.dependencies = { [SCHEMA_DEPENDENCY_URL]: '1.0.0' };
    },
    async ({ pcdPath }) => {
      await assertRejects(() => processDependencies(pcdPath));
    }
  );
});
