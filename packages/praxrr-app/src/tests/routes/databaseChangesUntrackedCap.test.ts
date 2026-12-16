/**
 * YAN-753: `getStatus` lists every file inside an untracked directory, so the Changes API caps the
 * untracked file entries it returns and reports how many were left out.
 */
import { assert, assertEquals } from '@std/assert';
import { type DatabaseInstance, databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import {
  buildWorkingTreeFileChanges,
  capStatusUntracked,
  MAX_UNTRACKED_FILE_CHANGES,
} from '#pcd/ops/workingTreeFileChanges.ts';
import type { GitStatus } from '#utils/git/types.ts';
import { GET as getChangesRoute } from '../../routes/api/v1/pcd/[databaseId]/changes/+server.ts';

const UPDATED_AT = '2026-01-01T00:00:00.000Z';

function paths(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}/file-${String(index).padStart(4, '0')}.txt`);
}

function gitStatus(untracked: string[], modified: string[] = []): GitStatus {
  return { branch: 'main', isDirty: true, ahead: 0, behind: 0, untracked, modified, deleted: [], staged: [] };
}

Deno.test('buildWorkingTreeFileChanges lists every untracked file when under the cap', () => {
  const result = buildWorkingTreeFileChanges({ modified: ['tweaks/a.sql'], untracked: ['notes.md'] }, UPDATED_AT);

  assertEquals(result.untrackedOverflow, 0);
  assertEquals(
    result.changes.map((change) => [change.key, change.entity, change.operation, change.summary]),
    [
      ['file:tweaks/a.sql', 'file', 'update', 'Modified on disk'],
      ['file:notes.md', 'file', 'create', 'New file'],
    ]
  );
  assertEquals(result.changes[0].updatedAt, UPDATED_AT);
});

Deno.test('buildWorkingTreeFileChanges caps untracked entries and reports the overflow', () => {
  const untracked = paths('dropped', MAX_UNTRACKED_FILE_CHANGES + 37);
  const result = buildWorkingTreeFileChanges({ modified: [], untracked }, UPDATED_AT);

  assertEquals(result.changes.length, MAX_UNTRACKED_FILE_CHANGES);
  assertEquals(result.untrackedOverflow, 37);
  assertEquals(
    result.changes.map((change) => change.name),
    untracked.slice(0, MAX_UNTRACKED_FILE_CHANGES)
  );
});

Deno.test('buildWorkingTreeFileChanges never caps modified files', () => {
  const modified = paths('tweaks', 5);
  const result = buildWorkingTreeFileChanges({ modified, untracked: paths('junk', 4) }, UPDATED_AT, 2);

  assertEquals(
    result.changes.filter((change) => change.operation === 'update').map((change) => change.name),
    modified
  );
  assertEquals(result.changes.filter((change) => change.operation === 'create').length, 2);
  assertEquals(result.untrackedOverflow, 2);
});

Deno.test('buildWorkingTreeFileChanges excludes deps/ and ops/ before applying the cap', () => {
  const untracked = [...paths('deps', 10), ...paths('ops', 10), 'keep-a.txt', 'keep-b.txt'];
  const result = buildWorkingTreeFileChanges(
    { modified: ['deps/schema.sql', 'ops/1.sql', 'tweaks/x.sql'], untracked },
    UPDATED_AT,
    1
  );

  assertEquals(
    result.changes.map((change) => change.name),
    ['tweaks/x.sql', 'keep-a.txt']
  );
  assertEquals(result.untrackedOverflow, 1);
});

Deno.test('capStatusUntracked trims the status payload and keeps the total', () => {
  const status = gitStatus(paths('dropped', 5), ['tweaks/a.sql']);
  const capped = capStatusUntracked(status, 3);

  assertEquals(capped.untrackedTotal, 5);
  assertEquals(capped.status.untracked, status.untracked.slice(0, 3));
  assertEquals(capped.status.modified, ['tweaks/a.sql']);
  assertEquals(status.untracked.length, 5, 'input status is not mutated');

  const small = capStatusUntracked(status, 10);
  assertEquals(small.untrackedTotal, 5);
  assert(small.status === status, 'under the cap the status is returned unchanged');
});

async function git(args: string[], cwd: string): Promise<void> {
  const { code, stderr } = await new Deno.Command('git', {
    args,
    cwd,
    stdin: 'null',
    stdout: 'null',
    stderr: 'piped',
    env: { GIT_TERMINAL_PROMPT: '0' },
  }).output();
  if (code !== 0) {
    throw new Error(new TextDecoder().decode(stderr));
  }
}

function buildDatabase(localPath: string): DatabaseInstance {
  return {
    id: 1,
    uuid: crypto.randomUUID(),
    name: 'Synthetic Source',
    repository_url: '/praxrr-db',
    local_path: localPath,
    sync_strategy: 60,
    auto_pull: 1,
    enabled: 1,
    personal_access_token: null,
    has_personal_access_token: 0,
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

Deno.test('changes route caps a large untracked tree in the status payload', async () => {
  const repo = await Deno.makeTempDir({ prefix: 'praxrr-untracked-cap-' });
  const total = MAX_UNTRACKED_FILE_CHANGES + 25;
  const original = databaseInstancesQueries.getById;
  try {
    await git(['init', '--initial-branch=main'], repo);
    await Deno.mkdir(`${repo}/dropped`);
    await Promise.all(paths('dropped', total).map((path) => Deno.writeTextFile(`${repo}/${path}`, 'x\n')));

    databaseInstancesQueries.getById = (() => buildDatabase(repo)) as typeof databaseInstancesQueries.getById;
    const response = await getChangesRoute({ params: { databaseId: '1' } } as unknown as Parameters<
      typeof getChangesRoute
    >[0]);
    const payload = (await response.json()) as {
      gitUnavailable: boolean;
      status: { untracked: string[] };
      untrackedTotal: number;
      untrackedOverflow: number;
      draftChanges: unknown;
    };

    assertEquals(response.status, 200);
    assertEquals(payload.gitUnavailable, false);
    assertEquals(payload.untrackedTotal, total);
    assertEquals(payload.status.untracked.length, MAX_UNTRACKED_FILE_CHANGES);
    assertEquals(payload.status.untracked[0], 'dropped/file-0000.txt');
    assertEquals(payload.untrackedOverflow, 0, 'no draft rows are built without developer access');
    assertEquals(payload.draftChanges, null);
  } finally {
    databaseInstancesQueries.getById = original;
    await Deno.remove(repo, { recursive: true });
  }
});
