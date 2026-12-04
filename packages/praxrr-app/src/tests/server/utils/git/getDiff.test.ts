import { assertEquals, assertStringIncludes } from '@std/assert';
import { getDiff } from '$utils/git/read.ts';

async function withRepo(fn: (repo: string, git: (...args: string[]) => Promise<void>) => Promise<void>) {
  const repo = await Deno.makeTempDir();
  const git = async (...args: string[]) => {
    const { code, stderr } = await new Deno.Command('git', { args, cwd: repo }).output();
    if (code !== 0) throw new Error(new TextDecoder().decode(stderr));
  };
  try {
    await git('init', '-q', '-b', 'main');
    await git('config', 'user.email', 'test@example.invalid');
    await git('config', 'user.name', 'Test');
    await git('config', 'commit.gpgsign', 'false');
    await fn(repo, git);
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
}

Deno.test('getDiff: non-ASCII untracked file renders as a new-file diff', async () => {
  await withRepo(async (repo) => {
    await Deno.writeTextFile(`${repo}/étude.yaml`, 'name: étude\n');
    const diff = await getDiff(repo, ['étude.yaml']);
    assertStringIncludes(diff, 'diff --git a/étude.yaml b/étude.yaml');
    assertStringIncludes(diff, 'new file mode 100644');
    assertStringIncludes(diff, '+name: étude');
  });
});

Deno.test('getDiff: absolute non-ASCII untracked path inside an untracked dir', async () => {
  await withRepo(async (repo) => {
    await Deno.mkdir(`${repo}/naïve`);
    await Deno.writeTextFile(`${repo}/naïve/café.yaml`, 'x: 1\n');
    const diff = await getDiff(repo, [`${repo}/naïve/café.yaml`]);
    assertStringIncludes(diff, '+++ b/naïve/café.yaml');
    assertStringIncludes(diff, '+x: 1');
  });
});

Deno.test('getDiff: modified tracked non-ASCII file uses git diff, not new-file output', async () => {
  await withRepo(async (repo, git) => {
    await Deno.writeTextFile(`${repo}/résumé.yaml`, 'a: 1\n');
    await git('add', '.');
    await git('commit', '-q', '-m', 'init');
    await Deno.writeTextFile(`${repo}/résumé.yaml`, 'a: 2\n');
    const diff = await getDiff(repo, ['résumé.yaml']);
    assertStringIncludes(diff, '-a: 1');
    assertStringIncludes(diff, '+a: 2');
    assertEquals(diff.includes('new file mode'), false);
  });
});

Deno.test('getDiff: untracked name with glob chars is not confused with a matching tracked file', async () => {
  await withRepo(async (repo, git) => {
    await Deno.writeTextFile(`${repo}/xa.yaml`, 'tracked: 1\n');
    await git('add', '.');
    await git('commit', '-q', '-m', 'init');
    await Deno.writeTextFile(`${repo}/xa.yaml`, 'tracked: 2\n');
    await Deno.writeTextFile(`${repo}/x?.yaml`, 'literal: yes\n');
    const diff = await getDiff(repo, ['x?.yaml']);
    assertStringIncludes(diff, 'diff --git a/x?.yaml b/x?.yaml');
    assertStringIncludes(diff, '+literal: yes');
    assertEquals(diff.includes('tracked: 2'), false);
  });
});

Deno.test('getDiff: untracked name starting with a dash is not parsed as an option', async () => {
  await withRepo(async (repo) => {
    await Deno.writeTextFile(`${repo}/-dash.yaml`, 'd: 1\n');
    const diff = await getDiff(repo, ['-dash.yaml']);
    assertStringIncludes(diff, '+d: 1');
  });
});
