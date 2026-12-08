/**
 * YAN-752: files deleted in the working tree cannot be exported (export copies the file), so
 * `getStatus` reports them in `deleted` instead of `modified` and the Changes API does not offer
 * them as selectable file changes.
 */
import { assertEquals } from '@std/assert';
import { getStatus } from '#utils/git/read.ts';
import { buildWorkingTreeFileChanges } from '#pcd/ops/workingTreeFileChanges.ts';

const UPDATED_AT = '2026-01-01T00:00:00.000Z';

// Override identity and signing so the temp repo works regardless of the user's global git config.
const GIT_CONFIG = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

async function runGit(repo: string, args: string[]): Promise<Deno.CommandOutput> {
  return await new Deno.Command('git', {
    args: [...GIT_CONFIG, ...args],
    cwd: repo,
    stdout: 'null',
    stderr: 'piped',
  }).output();
}

async function git(repo: string, ...args: string[]): Promise<void> {
  const result = await runGit(repo, args);
  if (!result.success) {
    throw new Error(`git ${args.join(' ')} failed: ${new TextDecoder().decode(result.stderr)}`);
  }
}

/** Runs a merge that is expected to stop on conflicts, leaving unmerged entries in the index. */
async function mergeExpectingConflict(repo: string, branch: string): Promise<void> {
  const result = await runGit(repo, ['merge', '-q', '--no-edit', branch]);
  if (result.success) throw new Error(`git merge ${branch} unexpectedly succeeded`);
}

async function initRepo(files: Record<string, string>): Promise<string> {
  const repo = await Deno.makeTempDir();
  await git(repo, 'init', '-q', '-b', 'main');
  for (const [path, content] of Object.entries(files)) {
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    if (dir) await Deno.mkdir(`${repo}/${dir}`, { recursive: true });
    await Deno.writeTextFile(`${repo}/${path}`, content);
  }
  await git(repo, 'add', '.');
  await git(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

Deno.test('getStatus reports working-tree deletions apart from modified files', async () => {
  const repo = await Deno.makeTempDir();
  try {
    await git(repo, 'init', '-q', '-b', 'main');
    await Deno.mkdir(`${repo}/tweaks`);
    await Deno.writeTextFile(`${repo}/tweaks/kept.sql`, 'a');
    await Deno.writeTextFile(`${repo}/tweaks/gone.sql`, 'a');
    await Deno.writeTextFile(`${repo}/tweaks/staged-then-gone.sql`, 'a');
    await git(repo, 'add', '.');
    await git(repo, 'commit', '-q', '-m', 'init');

    await Deno.writeTextFile(`${repo}/tweaks/kept.sql`, 'b');
    await Deno.remove(`${repo}/tweaks/gone.sql`);
    // Staged modification, then deleted in the working tree ("MD").
    await Deno.writeTextFile(`${repo}/tweaks/staged-then-gone.sql`, 'b');
    await git(repo, 'add', 'tweaks/staged-then-gone.sql');
    await Deno.remove(`${repo}/tweaks/staged-then-gone.sql`);

    const status = await getStatus(repo);

    assertEquals(status.modified, ['tweaks/kept.sql']);
    assertEquals(status.deleted.sort(), ['tweaks/gone.sql', 'tweaks/staged-then-gone.sql']);
    assertEquals(status.staged, ['tweaks/staged-then-gone.sql']);
    assertEquals(status.isDirty, true);

    const { changes } = buildWorkingTreeFileChanges(status, UPDATED_AT);
    assertEquals(
      changes.map((change) => change.key),
      ['file:tweaks/kept.sql']
    );
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
});

Deno.test('getStatus marks a repository with only working-tree deletions as dirty', async () => {
  const repo = await Deno.makeTempDir();
  try {
    await git(repo, 'init', '-q', '-b', 'main');
    await Deno.writeTextFile(`${repo}/only.yaml`, 'a');
    await git(repo, 'add', '.');
    await git(repo, 'commit', '-q', '-m', 'init');
    await Deno.remove(`${repo}/only.yaml`);

    const status = await getStatus(repo);

    assertEquals(status.modified, []);
    assertEquals(status.deleted, ['only.yaml']);
    assertEquals(status.isDirty, true);
    assertEquals(buildWorkingTreeFileChanges(status, UPDATED_AT).changes, []);
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
});

Deno.test(
  'getStatus reports a staged rename deleted in the working tree (RD) without misreading the next entry',
  async () => {
    // The original path reads like a status entry ("AM old.sql"), so a missed skip of the rename's
    // original-path field would surface as false modified and staged entries.
    const repo = await initRepo({ 'AM-old.sql': 'a', 'tweaks/z-kept.sql': 'a' });
    try {
      await git(repo, 'mv', 'AM-old.sql', 'tweaks/b-new.sql');
      await Deno.remove(`${repo}/tweaks/b-new.sql`);
      // Sorts after the rename, so parsing must continue correctly past it.
      await Deno.writeTextFile(`${repo}/tweaks/z-kept.sql`, 'b');

      const status = await getStatus(repo);

      assertEquals(status.deleted, ['tweaks/b-new.sql']);
      assertEquals(status.modified, ['tweaks/z-kept.sql']);
      assertEquals(status.staged, ['tweaks/b-new.sql']);
      assertEquals(status.untracked, []);
      assertEquals(
        buildWorkingTreeFileChanges(status, UPDATED_AT).changes.map((change) => change.key),
        ['file:tweaks/z-kept.sql']
      );
    } finally {
      await Deno.remove(repo, { recursive: true });
    }
  }
);

Deno.test('getStatus reports a staged add deleted in the working tree (AD) as deleted', async () => {
  const repo = await initRepo({ 'base.yaml': 'a' });
  try {
    await Deno.writeTextFile(`${repo}/added.yaml`, 'a');
    await git(repo, 'add', 'added.yaml');
    await Deno.remove(`${repo}/added.yaml`);

    const status = await getStatus(repo);

    assertEquals(status.deleted, ['added.yaml']);
    assertEquals(status.modified, []);
    assertEquals(status.staged, ['added.yaml']);
    assertEquals(status.isDirty, true);
    assertEquals(buildWorkingTreeFileChanges(status, UPDATED_AT).changes, []);
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
});

Deno.test('getStatus reports an unmerged deleted-by-them file (UD) as deleted', async () => {
  const repo = await initRepo({ 'conflict.yaml': 'a' });
  try {
    await git(repo, 'checkout', '-q', '-b', 'other');
    await git(repo, 'rm', '-q', 'conflict.yaml');
    await git(repo, 'commit', '-q', '-m', 'delete on other');
    await git(repo, 'checkout', '-q', 'main');
    await Deno.writeTextFile(`${repo}/conflict.yaml`, 'b');
    await git(repo, 'commit', '-q', '-am', 'modify on main');
    await mergeExpectingConflict(repo, 'other');

    const status = await getStatus(repo);

    assertEquals(status.deleted, ['conflict.yaml']);
    assertEquals(status.modified, []);
    assertEquals(status.staged, []);
    assertEquals(status.isDirty, true);
    assertEquals(buildWorkingTreeFileChanges(status, UPDATED_AT).changes, []);
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
});

Deno.test('getStatus reports an unmerged both-deleted file (DD) as deleted', async () => {
  const repo = await initRepo({ 'orig.yaml': 'a' });
  try {
    // Renaming the same file differently on each branch leaves the original as "DD".
    await git(repo, 'checkout', '-q', '-b', 'other');
    await git(repo, 'mv', 'orig.yaml', 'theirs.yaml');
    await git(repo, 'commit', '-q', '-m', 'rename on other');
    await git(repo, 'checkout', '-q', 'main');
    await git(repo, 'mv', 'orig.yaml', 'ours.yaml');
    await git(repo, 'commit', '-q', '-m', 'rename on main');
    await mergeExpectingConflict(repo, 'other');

    const status = await getStatus(repo);

    assertEquals(status.deleted, ['orig.yaml']);
    assertEquals(status.modified, []);
    assertEquals(status.isDirty, true);
    assertEquals(
      buildWorkingTreeFileChanges(status, UPDATED_AT).changes.some((change) => change.key === 'file:orig.yaml'),
      false
    );
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
});
