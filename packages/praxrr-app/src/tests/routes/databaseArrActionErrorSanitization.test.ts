// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

/**
 * Database and Arr page actions must not return raw exception text: an unexpected error is logged
 * and the form gets a fixed message. Pre-authored repository errors are kept as 400 messages.
 */

import { assert, assertEquals, assertRejects } from '@std/assert';
import type { Action } from '@sveltejs/kit';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { databaseInstanceCredentialsQueries } from '#db/queries/databaseInstanceCredentials.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { trashGuideManager } from '#lib/server/trashguide/index.ts';
import { TrashGuideSourceNotFoundError } from '#lib/server/trashguide/manager.ts';
import { TrashGuideFetcherError } from '#lib/server/trashguide/types.ts';
import { logger } from '#logger/logger.ts';
import type { LogOptions } from '#logger/types.ts';
import { ManifestValidationError } from '#pcd/core/errors.ts';
import { repositoryErrorMessage } from '#pcd/core/repositoryErrors.ts';
import { pcdManager } from '#pcd/index.ts';
import { GitFetchError, RepositoryAccessError } from '#utils/git/errors.ts';
import { validateRepository } from '#utils/git/githubValidation.ts';
import { clone } from '#utils/git/write.ts';
import { actions as arrActions } from '../../routes/arr/+page.server.ts';
import { actions as databaseActions } from '../../routes/databases/+page.server.ts';
import { actions as linkActions } from '../../routes/databases/new/custom/+page.server.ts';
import { actions as trashLinkActions } from '../../routes/databases/new/trash-guide/+page.server.ts';
import { actions as trashSettingsActions } from '../../routes/databases/trash/[id]/settings/+page.server.ts';

/** Pages typed through SvelteKit's generated `./$types` cannot be statically type-checked by `deno test`. */
async function loadActions(route: string): Promise<Record<string, Action>> {
  const specifier = new URL(`../../routes/${route}/+page.server.ts`, import.meta.url).href;
  return ((await import(specifier)) as { actions: Record<string, Action> }).actions;
}

const changesActions = await loadActions('databases/[id]/changes');
const configActions = await loadActions('databases/[id]/config');

const SECRET = 'SQLITE_ERROR near "DROP": /var/lib/praxrr/secret.db';

type Failure = { status: number; data: { error: string; values?: Record<string, unknown> } };
type Logged = { message: string; options?: LogOptions }[];

/** Replace methods for one test and restore them (own property or prototype) afterwards. */
async function withStubs(stubs: [target: object, key: string, value: unknown][], run: () => Promise<void>) {
  const saved = stubs.map(([target, key]) => [target, key, Object.getOwnPropertyDescriptor(target, key)] as const);
  for (const [target, key, value] of stubs) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  try {
    await run();
  } finally {
    for (const [target, key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else delete (target as Record<string, unknown>)[key];
    }
  }
}

function actionTest(
  name: string,
  stubs: [target: object, key: string, value: unknown][],
  run: (logged: Logged) => Promise<void>
): void {
  Deno.test(name, async () => {
    const logged: Logged = [];
    const noop = async () => {};
    await withStubs(
      [
        [logger, 'debug', noop],
        [logger, 'info', noop],
        [logger, 'warn', noop],
        [logger, 'error', async (message: string, options?: LogOptions) => void logged.push({ message, options })],
        ...stubs,
      ],
      () => run(logged)
    );
  });
}

async function submit(action: Action, fields: Record<string, string>, id = '7'): Promise<Failure> {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const request = new Request('http://localhost/', { method: 'POST', body });
  return (await action({ params: { id }, request } as never)) as unknown as Failure;
}

const throws = (error: unknown) => () => {
  throw error;
};

function assertHidden(result: Failure, logged: Logged, message: string): void {
  assertEquals(result.status, 500);
  assertEquals(result.data.error, message);
  assert(!JSON.stringify(result.data).includes('SQLITE_ERROR'));
  assertEquals(logged.length, 1);
  const error = (logged[0].options?.meta as Record<string, unknown>).error;
  assert(String(error).includes(SECRET), 'raw error must be logged');
}

const DATABASE = { id: 7, name: 'db', enabled: 1, local_path: '/nonexistent/praxrr-db', has_personal_access_token: 1 };
const getDatabase: [object, string, unknown] = [databaseInstancesQueries, 'getById', () => DATABASE];
const nameIsFree: [object, string, unknown] = [databaseInstancesQueries, 'nameExists', () => false];
const LINK_FIELDS = { name: 'db', repository_url: 'https://github.com/owner/repo' };
const TRASH_FIELDS = { name: 'trash', arr_type: 'radarr', repository_url: 'https://github.com/owner/repo' };

actionTest(
  'unlink database hides the raw error',
  [getDatabase, [pcdManager, 'unlink', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(databaseActions.delete, { id: '7' }), logged, 'Failed to unlink database');
  }
);

actionTest(
  'unlink database reports an unknown id as 404',
  [[databaseInstancesQueries, 'getById', () => undefined]],
  async () => {
    const result = await submit(databaseActions.delete, { id: '7' });
    assertEquals([result.status, result.data.error], [404, 'Database not found']);
  }
);

actionTest(
  'unlink TRaSH source hides the raw error',
  [[trashGuideManager, 'deleteSource', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(databaseActions.deleteTrash, { id: '7' }), logged, 'Failed to unlink TRaSH source');
  }
);

actionTest(
  'deleting an unknown TRaSH source is a 404 on both pages',
  [[trashGuideManager, 'deleteSource', throws(new TrashGuideSourceNotFoundError(7))]],
  async () => {
    for (const action of [databaseActions.deleteTrash, trashSettingsActions.delete]) {
      const result = await submit(action, { id: '7' });
      assertEquals([result.status, result.data.error], [404, 'Source not found']);
    }
  }
);

actionTest(
  'TRaSH settings update hides the raw error',
  [[trashGuideManager, 'updateSource', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(trashSettingsActions.update, { name: 'x' }), logged, 'Failed to update source');
  }
);

actionTest(
  'TRaSH settings delete hides the raw error',
  [[trashGuideManager, 'deleteSource', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(trashSettingsActions.delete, {}), logged, 'Failed to delete source');
  }
);

actionTest(
  'delete Arr instance hides the raw error',
  [[arrInstancesQueries, 'getById', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(arrActions.delete, { id: '7' }), logged, 'Failed to delete instance');
  }
);

actionTest(
  'link database hides the raw error and keeps the form values',
  [nameIsFree, [pcdManager, 'link', throws(new Error(SECRET))]],
  async (logged) => {
    const result = await submit(linkActions.default, LINK_FIELDS);
    assertHidden(
      result,
      logged,
      'Failed to link database. Check the repository URL, branch and credentials, then try again.'
    );
    assertEquals(result.data.values, LINK_FIELDS);
  }
);

actionTest(
  'link database keeps a known repository error as 400',
  [nameIsFree, [pcdManager, 'link', throws(new RepositoryAccessError('Repository not found.'))]],
  async () => {
    const result = await submit(linkActions.default, LINK_FIELDS);
    assertEquals([result.status, result.data.error], [400, 'Repository not found.']);
  }
);

actionTest(
  'link database rejects non-GitHub social/video URLs with the normal GitHub repository error',
  [
    nameIsFree,
    [
      pcdManager,
      'link',
      async ({ repositoryUrl }: { repositoryUrl: string }) => {
        await validateRepository(repositoryUrl);
        throw new Error('Expected non-GitHub URL to fail validation');
      },
    ],
  ],
  async () => {
    const nonGitHubUrls = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://twitter.com/user/status/123',
      'https://x.com/user/status/123',
      'https://www.reddit.com/r/selfhosted',
    ];

    for (const url of nonGitHubUrls) {
      const result = await submit(linkActions.default, { name: 'db', repository_url: url });
      assertEquals(result.status, 400);
      assertEquals(
        result.data.error,
        'Repository URL must be a valid GitHub repository (https://github.com/username/repo)'
      );
      assertEquals(result.data.values, { name: 'db', repository_url: url });
    }
  }
);

actionTest(
  'link TRaSH source hides the raw error',
  [[trashGuideManager, 'createSource', throws(new Error(SECRET))]],
  async (logged) => {
    assertHidden(await submit(trashLinkActions.default, TRASH_FIELDS), logged, 'Failed to add TRaSH Guide source');
  }
);

actionTest(
  'link TRaSH source maps a fetch error to fixed copy without its raw text',
  [
    [
      trashGuideManager,
      'createSource',
      throws(new TrashGuideFetcherError('metadata_missing', `not found: ${SECRET}`, false)),
    ],
  ],
  async () => {
    const result = await submit(trashLinkActions.default, TRASH_FIELDS);
    assertEquals(result.status, 400);
    assert(result.data.error.startsWith('This repository is not a usable TRaSH Guides source'));
    assert(!result.data.error.includes(SECRET));
  }
);

actionTest('config save reports an invalid manifest as 400', [getDatabase], async () => {
  const notJson = await submit(configActions.save, { manifest: '{', readme: '' });
  assertEquals([notJson.status, notJson.data.error], [400, 'Manifest is not valid JSON']);

  const invalid = await submit(configActions.save, { manifest: '{}', readme: '' });
  assertEquals([invalid.status, invalid.data.error], [400, 'Manifest missing required field: name']);
});

actionTest('config save hides a filesystem error', [getDatabase], async (logged) => {
  const manifest = JSON.stringify({
    name: 'db',
    version: '1.0.0',
    description: 'd',
    praxrr: { minimum_version: '2.0.0' },
  });
  const result = await submit(configActions.save, { manifest, readme: '' });
  assertEquals([result.status, result.data.error], [500, 'Failed to save config']);
  assertEquals(logged.length, 1);
});

const EXPORT_DATABASE = { ...DATABASE, repository_url: 'https://github.com/owner/repo' };

actionTest(
  'export and preview report a failed preflight without the raw credential error',
  [
    [databaseInstancesQueries, 'getById', () => EXPORT_DATABASE],
    [databaseInstanceCredentialsQueries, 'getByInstanceId', throws(new Error(SECRET))],
  ],
  async () => {
    const exported = await submit(changesActions.commit, { opIds: '1', message: 'msg' });
    assertEquals(exported.status, 400);
    assertEquals(exported.data.error, 'Failed to load personal access token. Check the server logs for details.');

    const preview = await submit(changesActions.preview, { opIds: '1', message: 'msg' });
    assert(!JSON.stringify(preview).includes('SQLITE_ERROR'));
  }
);

Deno.test('repositoryErrorMessage returns only pre-authored messages', () => {
  assertEquals(repositoryErrorMessage(new RepositoryAccessError('Repository not found.')), 'Repository not found.');
  assertEquals(repositoryErrorMessage(new ManifestValidationError('Bad manifest')), 'Bad manifest');
  assert(!repositoryErrorMessage(new GitFetchError('auth', SECRET))?.includes(SECRET));
  assertEquals(
    repositoryErrorMessage(
      new Error("Git clone failed: Cloning into '/srv/x'...\nfatal: Remote branch dev not found in upstream origin")
    ),
    'Branch not found in the repository. Check the branch name and try again.'
  );
  assertEquals(repositoryErrorMessage(new Error(SECRET)), null);
  assertEquals(repositoryErrorMessage(SECRET), null);
});

Deno.test('validateRepository types known GitHub errors and leaves unclassified ones untyped', async () => {
  const respond = (status: number) => async () =>
    new Response(JSON.stringify({ message: 'upstream text' }), { status });

  await withStubs([[globalThis, 'fetch', respond(404)]], async () => {
    await assertRejects(() => validateRepository(LINK_FIELDS.repository_url), RepositoryAccessError, 'not found');
  });
  await withStubs([[globalThis, 'fetch', respond(500)]], async () => {
    const error = await assertRejects(() => validateRepository(LINK_FIELDS.repository_url), Error);
    assertEquals(repositoryErrorMessage(error), null);
  });
  await assertRejects(() => validateRepository('https://example.com/a/b'), RepositoryAccessError);
});

Deno.test('clone reports a missing local source without its resolved path', async () => {
  const error = await assertRejects(
    () => clone('/nonexistent/praxrr-local-source', '/nonexistent/target'),
    RepositoryAccessError
  );
  assertEquals(error.message, 'Local repository path does not exist or is not a directory');
});

Deno.test('database and Arr routes never put raw error text in an action result', async () => {
  const routesRoot = new URL('../../routes/', import.meta.url);
  const offenders: string[] = [];

  async function scan(dir: URL, relative: string): Promise<void> {
    for await (const entry of Deno.readDir(dir)) {
      const childRelative = `${relative}/${entry.name}`;
      if (entry.isDirectory) {
        await scan(new URL(`${encodeURIComponent(entry.name)}/`, dir), childRelative);
      } else if (entry.name.endsWith('.server.ts')) {
        const source = await Deno.readTextFile(new URL(encodeURIComponent(entry.name), dir));
        // From each 500 (or `success: false`) result to the end of its statement.
        for (const match of source.matchAll(/(?:fail\(\s*500\s*,|success: false,)[^;]*/g)) {
          if (/\.message\b|\bresult\.error\b|String\(|\$\{/.test(match[0])) {
            offenders.push(`${childRelative}: ${match[0].replace(/\s+/g, ' ')}`);
          }
        }
      }
    }
  }

  for (const dir of ['databases', 'arr']) await scan(new URL(`${dir}/`, routesRoot), dir);

  assertEquals(offenders, [], 'Log the raw error and return a fixed message (see internalActionFailure)');
});
