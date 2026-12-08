/**
 * YAN-752: files deleted in the working tree cannot be exported (export copies the file), so
 * `getStatus` reports them in `deleted` instead of `modified` and the Changes API does not offer
 * them as selectable file changes.
 */
import { assertEquals } from '@std/assert';
import { getStatus } from '#utils/git/read.ts';
import { buildWorkingTreeFileChanges } from '#pcd/ops/workingTreeFileChanges.ts';

const UPDATED_AT = '2026-01-01T00:00:00.000Z';

async function git(repo: string, ...args: string[]): Promise<void> {
  const result = await new Deno.Command('git', {
    args: ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    cwd: repo,
    stdout: 'null',
    stderr: 'piped',
  }).output();
  if (!result.success) {
    throw new Error(`git ${args.join(' ')} failed: ${new TextDecoder().decode(result.stderr)}`);
  }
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
