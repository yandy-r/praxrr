// GET /api/v1/pcd, /api/v1/pcd/{databaseId}/changes and /api/v1/pcd/{databaseId}/commits

import { assertEquals } from '@std/assert';
import { type DatabaseInstance, databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdManager } from '#pcd/index.ts';
import { GET as listDatabases } from '../../routes/api/v1/pcd/+server.ts';
import { GET as getChanges } from '../../routes/api/v1/pcd/[databaseId]/changes/+server.ts';
import { GET as getCommits } from '../../routes/api/v1/pcd/[databaseId]/commits/+server.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';

type Restore = () => void;

function patch<T extends object, K extends keyof T>(target: T, key: K, replacement: unknown, restores: Restore[]) {
  const original = target[key];
  target[key] = replacement as T[K];
  restores.push(() => {
    target[key] = original;
  });
}

function buildDatabase(overrides: Partial<DatabaseInstance> = {}): DatabaseInstance {
  return {
    id: 1,
    uuid: 'uuid-1',
    name: 'Praxrr-DB',
    repository_url: 'https://github.com/example/db',
    local_path: '/config/data/databases/praxrr-db',
    sync_strategy: 60,
    auto_pull: 1,
    enabled: 1,
    personal_access_token: '',
    has_personal_access_token: 1,
    is_private: 0,
    local_ops_enabled: 1,
    git_user_name: 'Someone',
    git_user_email: 'someone@example.com',
    conflict_strategy: 'override',
    last_synced_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

async function withPatches(apply: (restores: Restore[]) => void, fn: () => Promise<void>): Promise<void> {
  const restores: Restore[] = [];
  const restoreLogger = withNoopLogger();
  try {
    apply(restores);
    await fn();
  } finally {
    for (const restore of restores.reverse()) restore();
    restoreLogger();
  }
}

Deno.test('list route returns database summaries without credentials, clone path, or Git identity', async () => {
  await withPatches(
    (restores) =>
      patch(
        pcdManager,
        'getAll',
        () => [
          buildDatabase(),
          buildDatabase({
            id: 2,
            uuid: 'uuid-2',
            name: 'Local',
            enabled: 0,
            has_personal_access_token: 0,
            local_ops_enabled: 0,
            is_private: 1,
            last_synced_at: null,
          }),
        ],
        restores
      ),
    async () => {
      const response = await listDatabases({} as unknown as Parameters<typeof listDatabases>[0]);
      assertEquals(response.status, 200);
      assertEquals(await response.json(), {
        databases: [
          {
            id: 1,
            uuid: 'uuid-1',
            name: 'Praxrr-DB',
            repositoryUrl: 'https://github.com/example/db',
            enabled: true,
            isPrivate: false,
            localOpsEnabled: true,
            hasPersonalAccessToken: true,
            lastSyncedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 2,
            uuid: 'uuid-2',
            name: 'Local',
            repositoryUrl: 'https://github.com/example/db',
            enabled: false,
            isPrivate: true,
            localOpsEnabled: false,
            hasPersonalAccessToken: false,
            lastSyncedAt: null,
          },
        ],
      });
    }
  );
});

Deno.test('list route returns a generic 500 when the database list cannot be read', async () => {
  await withPatches(
    (restores) =>
      patch(
        pcdManager,
        'getAll',
        () => {
          throw new Error('SQLITE_BUSY: /secret/path/praxrr.db');
        },
        restores
      ),
    async () => {
      const response = await listDatabases({} as unknown as Parameters<typeof listDatabases>[0]);
      assertEquals(response.status, 500);
      assertEquals(await response.json(), { error: 'Failed to list databases' });
    }
  );
});

for (const [name, route] of [
  ['changes', getChanges],
  ['commits', getCommits],
] as const) {
  const call = (databaseId: string) =>
    route({
      params: { databaseId },
      url: new URL(`http://localhost/api/v1/pcd/${databaseId}/${name}`),
    } as unknown as Parameters<typeof route>[0]);

  Deno.test(`${name} route rejects an invalid databaseId with 400`, async () => {
    for (const databaseId of ['abc', '0', '-1', '1.5']) {
      const response = await call(databaseId);
      assertEquals(response.status, 400, databaseId);
      assertEquals(await response.json(), { error: 'Invalid databaseId' }, databaseId);
    }
  });

  Deno.test(`${name} route returns 404 for an unknown database`, async () => {
    await withPatches(
      (restores) => patch(databaseInstancesQueries, 'getById', () => undefined, restores),
      async () => {
        const response = await call('42');
        assertEquals(response.status, 404);
        assertEquals(await response.json(), { error: 'Database not found' });
      }
    );
  });
}
