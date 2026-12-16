import { assert, assertEquals, assertRejects } from '@std/assert';
import { type DatabaseInstance, databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { isNotGitRepositoryError } from '#utils/git/errors.ts';
import {
  checkout,
  commit,
  configureIdentity,
  fetch,
  isGitRepositoryRoot,
  pull,
  push,
  resetToCommit,
  resetToRemoteBranch,
  stage,
} from '#utils/git/write.ts';
import { GET as getChangesRoute } from '../../routes/api/v1/pcd/[databaseId]/changes/+server.ts';
import { GET as getCommitsRoute } from '../../routes/api/v1/pcd/[databaseId]/commits/+server.ts';

/**
 * Regression coverage for YAN-472: a local-path source copied without `.git` into a directory that
 * sits inside another Git work tree must not report or mutate that parent repository.
 */

async function git(args: string[], cwd: string): Promise<string> {
  const { code, stdout, stderr } = await new Deno.Command('git', {
    args,
    cwd,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: { GIT_TERMINAL_PROMPT: '0' },
  }).output();
  if (code !== 0) {
    throw new Error(new TextDecoder().decode(stderr));
  }
  return new TextDecoder().decode(stdout).trim();
}

interface NestedFixture {
  root: string;
  /** A Git repository with one commit, an untracked file, and a non-default branch. */
  parentRepo: string;
  /** A plain directory (no `.git`) inside `parentRepo`, like a copied local-path source. */
  nestedSource: string;
  parentHead: string;
}

async function createNestedFixture(): Promise<NestedFixture> {
  const root = await Deno.makeTempDir({ prefix: 'praxrr-git-root-guard-' });
  const parentRepo = `${root}/parent`;
  const nestedSource = `${parentRepo}/dist/dev/data/databases/local-source`;
  await Deno.mkdir(nestedSource, { recursive: true });
  await git(['init', '--initial-branch=main'], parentRepo);
  await git(['config', 'user.name', 'Praxrr Test'], parentRepo);
  await git(['config', 'user.email', 'praxrr@example.invalid'], parentRepo);
  await Deno.writeTextFile(`${parentRepo}/tracked.txt`, 'parent\n');
  await git(['add', 'tracked.txt'], parentRepo);
  await git(['commit', '-m', 'test: seed parent repository'], parentRepo);
  await git(['branch', 'parent-only-branch'], parentRepo);
  await Deno.writeTextFile(`${parentRepo}/parent-untracked.txt`, 'untracked\n');
  await Deno.writeTextFile(`${nestedSource}/pcd.json`, '{"name":"local"}\n');
  const parentHead = await git(['rev-parse', 'HEAD'], parentRepo);
  return { root, parentRepo, nestedSource, parentHead };
}

function buildDatabase(localPath: string, withToken = false): DatabaseInstance {
  return {
    id: 1,
    uuid: crypto.randomUUID(),
    name: 'Local Source',
    repository_url: '/praxrr-db',
    local_path: localPath,
    sync_strategy: 60,
    auto_pull: 1,
    enabled: 1,
    personal_access_token: null,
    has_personal_access_token: withToken ? 1 : 0,
    is_private: 0,
    local_ops_enabled: 0,
    git_user_name: null,
    git_user_email: null,
    conflict_strategy: 'override',
    last_synced_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

async function withDatabase<T>(database: DatabaseInstance, run: () => T | Promise<T>): Promise<T> {
  const original = databaseInstancesQueries.getById;
  databaseInstancesQueries.getById = (() => database) as typeof databaseInstancesQueries.getById;
  try {
    return await run();
  } finally {
    databaseInstancesQueries.getById = original;
  }
}

Deno.test('isGitRepositoryRoot is true only for the repository top level', async () => {
  const fixture = await createNestedFixture();
  try {
    assert(await isGitRepositoryRoot(fixture.parentRepo));
    assertEquals(await isGitRepositoryRoot(fixture.nestedSource), false);
    assertEquals(await isGitRepositoryRoot(`${fixture.root}/missing`), false);
    assertEquals(await isGitRepositoryRoot(fixture.root), false);
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('changes route reports gitUnavailable instead of the enclosing parent repository', async () => {
  const fixture = await createNestedFixture();
  try {
    const response = await withDatabase(buildDatabase(fixture.nestedSource), () =>
      getChangesRoute({ params: { databaseId: '1' } } as unknown as Parameters<typeof getChangesRoute>[0])
    );
    const payload = (await response.json()) as {
      gitUnavailable: boolean;
      branches: string[];
      status: { branch: string; modified: string[]; untracked: string[]; staged: string[] };
      incomingChanges: { commits: unknown[] };
      fetchError: unknown;
    };

    assertEquals(response.status, 200);
    assertEquals(payload.gitUnavailable, true);
    assertEquals(payload.branches, []);
    assertEquals(payload.status.branch, '');
    assertEquals(payload.status.modified, []);
    assertEquals(payload.status.untracked, []);
    assertEquals(payload.status.staged, []);
    assertEquals(payload.incomingChanges.commits, []);
    assertEquals(payload.fetchError, null);
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('changes route still reports Git state when local_path is the repository root', async () => {
  const fixture = await createNestedFixture();
  try {
    const response = await withDatabase(buildDatabase(fixture.parentRepo), () =>
      getChangesRoute({ params: { databaseId: '1' } } as unknown as Parameters<typeof getChangesRoute>[0])
    );
    const payload = (await response.json()) as {
      gitUnavailable: boolean;
      branches: string[];
      status: { branch: string; untracked: string[] };
    };

    assertEquals(response.status, 200);
    assertEquals(payload.gitUnavailable, false);
    assertEquals(payload.status.branch, 'main');
    assert(payload.branches.includes('parent-only-branch'));
    assert(payload.status.untracked.includes('parent-untracked.txt'));
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('commits route reports gitUnavailable and does not list parent repository commits', async () => {
  const fixture = await createNestedFixture();
  try {
    const response = await withDatabase(buildDatabase(fixture.nestedSource), () =>
      getCommitsRoute({
        params: { databaseId: '1' },
        url: new URL('http://localhost/api/v1/pcd/1/commits?limit=25'),
      } as unknown as Parameters<typeof getCommitsRoute>[0])
    );
    const payload = (await response.json()) as { commits: unknown[]; branch: string; gitUnavailable: boolean };

    assertEquals(response.status, 200);
    assertEquals(payload.commits, []);
    assertEquals(payload.branch, '');
    assertEquals(payload.gitUnavailable, true);
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('commits route keeps limit validation for a nested non-Git source', async () => {
  const fixture = await createNestedFixture();
  try {
    const response = await withDatabase(buildDatabase(fixture.nestedSource), () =>
      getCommitsRoute({
        params: { databaseId: '1' },
        url: new URL('http://localhost/api/v1/pcd/1/commits?limit=0'),
      } as unknown as Parameters<typeof getCommitsRoute>[0])
    );
    assertEquals(response.status, 400);
    assertEquals(await response.json(), { error: 'limit must be a positive integer' });
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('git write helpers refuse a nested non-Git source and leave the parent untouched', async () => {
  const fixture = await createNestedFixture();
  const { nestedSource, parentRepo, parentHead } = fixture;
  try {
    const attempts: Array<[string, () => Promise<unknown>]> = [
      ['fetch', () => fetch(nestedSource)],
      ['pull', () => pull(nestedSource)],
      ['push', () => push(nestedSource)],
      ['checkout', () => checkout(nestedSource, 'parent-only-branch')],
      ['resetToRemoteBranch', () => resetToRemoteBranch(nestedSource, 'main')],
      ['resetToCommit', () => resetToCommit(nestedSource, parentHead)],
      ['stage', () => stage(nestedSource, ['pcd.json'])],
      ['commit', () => commit(nestedSource, 'test: must not land in parent')],
      ['configureIdentity', () => configureIdentity(nestedSource, 'Other Name', 'other@example.invalid')],
    ];

    for (const [name, attempt] of attempts) {
      const thrown = await assertRejects(attempt);
      assert(isNotGitRepositoryError(thrown), `${name} should throw NotGitRepositoryError`);
    }

    assertEquals(await git(['rev-parse', 'HEAD'], parentRepo), parentHead);
    assertEquals(await git(['branch', '--show-current'], parentRepo), 'main');
    assertEquals(await git(['diff', '--cached', '--name-only'], parentRepo), '');
    assertEquals(await git(['config', '--local', 'user.name'], parentRepo), 'Praxrr Test');
    assertEquals(await Deno.readTextFile(`${parentRepo}/parent-untracked.txt`), 'untracked\n');
    assertEquals(await Deno.readTextFile(`${nestedSource}/pcd.json`), '{"name":"local"}\n');
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});

Deno.test('git write helpers still run at the repository root', async () => {
  const fixture = await createNestedFixture();
  try {
    await checkout(fixture.parentRepo, 'parent-only-branch');
    assertEquals(await git(['branch', '--show-current'], fixture.parentRepo), 'parent-only-branch');
    await configureIdentity(fixture.parentRepo, 'Root Name', 'root@example.invalid');
    assertEquals(await git(['config', '--local', 'user.name'], fixture.parentRepo), 'Root Name');
  } finally {
    await Deno.remove(fixture.root, { recursive: true });
  }
});
