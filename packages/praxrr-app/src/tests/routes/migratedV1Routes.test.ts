// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assertEquals } from '@std/assert';
import { config } from '#config';
import { githubCacheQueries } from '#db/queries/githubCache.ts';
import { tmdbSettingsQueries } from '#db/queries/tmdbSettings.ts';
import { TMDBClient } from '#lib/server/utils/tmdb/client.ts';
import { HttpError } from '#http/types.ts';
import { GET as downloadBackup } from '../../routes/api/v1/backups/download/[filename]/+server.ts';
import { GET as getGitHubAvatar } from '../../routes/api/v1/github/avatar/[owner]/+server.ts';
import { GET as searchTmdb } from '../../routes/api/v1/tmdb/search/+server.ts';
import { POST as testTmdb } from '../../routes/api/v1/tmdb/test/+server.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';

type Restore = () => void;

function patch<T extends object, K extends keyof T>(target: T, key: K, replacement: unknown, restores: Restore[]) {
  const original = target[key];
  target[key] = replacement as T[K];
  restores.push(() => {
    target[key] = original;
  });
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

// --- GET /api/v1/backups/download/[filename] ---

Deno.test('backup download rejects API token principals with 401 (defense in depth)', async () => {
  const response = await downloadBackup({
    params: { filename: 'backup-2026-01-01-000000.tar.gz' },
    locals: {
      principal: { kind: 'token', tokenId: 1, tokenName: 'admin', isLegacy: false, scopes: ['admin'] },
    },
  } as unknown as Parameters<typeof downloadBackup>[0]);

  assertEquals(response.status, 401);
  assertEquals(await response.json(), { error: 'Unauthorized' });
});

Deno.test('backup download validates filenames, returns 404 when missing, and streams existing tarballs', async () => {
  const originalBasePath = config.paths.base;
  const tempBasePath = `/tmp/praxrr-tests/backup-download-${crypto.randomUUID()}`;
  await Deno.mkdir(`${tempBasePath}/backups`, { recursive: true });
  config.setBasePath(tempBasePath);

  try {
    const sessionLocals = { principal: { kind: 'session', scopes: ['admin'] } };

    for (const badName of ['', 'notes.tar.gz', 'backup-../secret.tar.gz', 'backup-a/b.tar.gz', 'backup-x\n.tar.gz']) {
      const res = await downloadBackup({
        params: { filename: badName },
        locals: sessionLocals,
      } as unknown as Parameters<typeof downloadBackup>[0]);
      assertEquals(res.status, 400, badName);
      assertEquals(await res.json(), { error: 'Invalid filename' }, badName);
    }

    const missing = await downloadBackup({
      params: { filename: 'backup-missing.tar.gz' },
      locals: sessionLocals,
    } as unknown as Parameters<typeof downloadBackup>[0]);
    assertEquals(missing.status, 404);
    assertEquals(await missing.json(), { error: 'Backup file not found' });

    const payload = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x01, 0x02]);
    const validName = 'backup-2026-12-30-000000.tar.gz';
    await Deno.writeFile(`${config.paths.backups}/${validName}`, payload);

    const ok = await downloadBackup({
      params: { filename: validName },
      locals: sessionLocals,
    } as unknown as Parameters<typeof downloadBackup>[0]);
    assertEquals(ok.status, 200);
    assertEquals(ok.headers.get('Content-Type'), 'application/gzip');
    assertEquals(ok.headers.get('Cache-Control'), 'no-store');
    assertEquals(ok.headers.get('X-Content-Type-Options'), 'nosniff');
    assertEquals(
      ok.headers.get('Content-Disposition'),
      `attachment; filename="${validName}"; filename*=UTF-8''${encodeURIComponent(validName)}`
    );
    assertEquals(new Uint8Array(await ok.arrayBuffer()), payload);

    const bypassOk = await downloadBackup({
      params: { filename: validName },
      locals: { principal: { kind: 'bypass', scopes: ['admin'] } },
    } as unknown as Parameters<typeof downloadBackup>[0]);
    assertEquals(bypassOk.status, 200);

    // Symlinks inside the backup directory must not be followed.
    const symlinkName = 'backup-link.tar.gz';
    await Deno.symlink(`${config.paths.backups}/${validName}`, `${config.paths.backups}/${symlinkName}`);
    const symlinkRes = await downloadBackup({
      params: { filename: symlinkName },
      locals: sessionLocals,
    } as unknown as Parameters<typeof downloadBackup>[0]);
    assertEquals(symlinkRes.status, 404);

    // Non-ASCII backup filenames still produce a valid ASCII header + RFC 5987 filename*.
    const unicodeName = 'backup-café.tar.gz';
    await Deno.writeFile(`${config.paths.backups}/${unicodeName}`, payload);
    const unicodeRes = await downloadBackup({
      params: { filename: unicodeName },
      locals: sessionLocals,
    } as unknown as Parameters<typeof downloadBackup>[0]);
    assertEquals(unicodeRes.status, 200);
    assertEquals(
      unicodeRes.headers.get('Content-Disposition'),
      `attachment; filename="backup-caf_.tar.gz"; filename*=UTF-8''${encodeURIComponent(unicodeName)}`
    );
  } finally {
    config.setBasePath(originalBasePath);
    await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
  }
});

// --- GET /api/v1/github/avatar/[owner] ---

Deno.test('github avatar validates owner, returns 404 on miss, and supports ETag 304', async () => {
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const dataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...pngBytes))}`;

  await withPatches(
    (restores) => {
      patch(
        githubCacheQueries,
        'getStale',
        (key: string) => {
          if (key === 'avatar:octocat') {
            return { cache_key: key, cache_type: 'avatar', data: dataUrl, expires_at: '', updated_at: '' };
          }
          if (key === 'avatar:corrupt') {
            return { cache_key: key, cache_type: 'avatar', data: 'not-a-data-url', expires_at: '', updated_at: '' };
          }
          if (key === 'avatar:svg') {
            return {
              cache_key: key,
              cache_type: 'avatar',
              data: `data:image/svg+xml;base64,${btoa('<svg/>')}`,
              expires_at: '',
              updated_at: '',
            };
          }
          if (key === 'avatar:html') {
            return {
              cache_key: key,
              cache_type: 'avatar',
              data: `data:text/html;base64,${btoa('<script>alert(1)</script>')}`,
              expires_at: '',
              updated_at: '',
            };
          }
          if (key === 'avatar:badb64') {
            return {
              cache_key: key,
              cache_type: 'avatar',
              data: 'data:image/png;base64,!!!not-valid-base64!!!',
              expires_at: '',
              updated_at: '',
            };
          }
          return undefined;
        },
        restores
      );
      patch(githubCacheQueries, 'isExpired', () => false, restores);
    },
    async () => {
      const notFoundFetch: typeof globalThis.fetch = () => Promise.resolve(new Response('Not found', { status: 404 }));

      for (const badOwner of ['', '../escape', 'bad/owner', 'a'.repeat(40)]) {
        const res = await getGitHubAvatar({
          params: { owner: badOwner },
          request: new Request('http://localhost/api/v1/github/avatar/bad'),
          fetch: notFoundFetch,
        } as unknown as Parameters<typeof getGitHubAvatar>[0]);
        assertEquals(res.status, 400, badOwner);
        assertEquals(res.headers.get('Cache-Control'), 'no-store');
      }

      const miss = await getGitHubAvatar({
        params: { owner: 'nobody' },
        request: new Request('http://localhost/api/v1/github/avatar/nobody'),
        fetch: notFoundFetch,
      } as unknown as Parameters<typeof getGitHubAvatar>[0]);
      assertEquals(miss.status, 404);
      assertEquals(await miss.json(), { error: 'Avatar not found' });

      for (const badCachedOwner of ['corrupt', 'svg', 'html', 'badb64']) {
        const res = await getGitHubAvatar({
          params: { owner: badCachedOwner },
          request: new Request(`http://localhost/api/v1/github/avatar/${badCachedOwner}`),
          fetch: notFoundFetch,
        } as unknown as Parameters<typeof getGitHubAvatar>[0]);
        assertEquals(res.status, 500, badCachedOwner);
        assertEquals(await res.json(), { error: 'Invalid cached avatar data' }, badCachedOwner);
      }

      const hit = await getGitHubAvatar({
        params: { owner: 'octocat' },
        request: new Request('http://localhost/api/v1/github/avatar/octocat'),
        fetch: notFoundFetch,
      } as unknown as Parameters<typeof getGitHubAvatar>[0]);
      assertEquals(hit.status, 200);
      assertEquals(hit.headers.get('Content-Type'), 'image/png');
      assertEquals(hit.headers.get('Cache-Control'), 'private, max-age=0, must-revalidate');
      assertEquals(hit.headers.get('X-Content-Type-Options'), 'nosniff');
      const etag = hit.headers.get('ETag')!;
      assertEquals(new Uint8Array(await hit.arrayBuffer()), pngBytes);

      const notModified = await getGitHubAvatar({
        params: { owner: 'octocat' },
        request: new Request('http://localhost/api/v1/github/avatar/octocat', {
          headers: { 'If-None-Match': etag },
        }),
        fetch: notFoundFetch,
      } as unknown as Parameters<typeof getGitHubAvatar>[0]);
      assertEquals(notModified.status, 304);
      assertEquals(notModified.headers.get('ETag'), etag);
    }
  );
});

// --- GET /api/v1/tmdb/search ---

Deno.test('tmdb search validates query params and requires configured TMDB key', async () => {
  await withPatches(
    (restores) => {
      patch(tmdbSettingsQueries, 'get', () => undefined, restores);
    },
    async () => {
      const missingQuery = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(missingQuery.status, 400);
      assertEquals(await missingQuery.json(), { error: 'Query is required' });

      const badType = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&type=music'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(badType.status, 400);

      const badPage = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&page=0'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(badPage.status, 400);

      const noKey = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(noKey.status, 400);
      assertEquals(await noKey.json(), { error: 'TMDB API key not configured' });
    }
  );
});

Deno.test('tmdb search combines movie and tv results sorted by popularity and sanitizes errors', async () => {
  await withPatches(
    (restores) => {
      patch(tmdbSettingsQueries, 'get', () => ({ id: 1, api_key: 'tok', updated_at: '' }), restores);
      patch(
        TMDBClient.prototype,
        'searchMovies',
        () =>
          Promise.resolve({
            page: 1,
            total_pages: 2,
            total_results: 1,
            results: [
              {
                id: 10,
                title: 'Dune',
                overview: 'Desert planet',
                poster_path: '/dune.jpg',
                release_date: '2021-10-22',
                vote_average: 7.8,
                popularity: 50,
              },
            ],
          }),
        restores
      );
      patch(
        TMDBClient.prototype,
        'searchTVShows',
        () =>
          Promise.resolve({
            page: 1,
            total_pages: 3,
            total_results: 1,
            results: [
              {
                id: 20,
                name: 'Dune: Prophecy',
                overview: 'Prequel series',
                poster_path: null,
                first_air_date: '2024-11-17',
                vote_average: 7.3,
                popularity: 80,
              },
            ],
          }),
        restores
      );
    },
    async () => {
      const both = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&type=both&page=1'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(both.status, 200);
      assertEquals(await both.json(), {
        results: [
          {
            id: 20,
            type: 'series',
            title: 'Dune: Prophecy',
            overview: 'Prequel series',
            posterPath: null,
            releaseDate: '2024-11-17',
            voteAverage: 7.3,
            popularity: 80,
          },
          {
            id: 10,
            type: 'movie',
            title: 'Dune',
            overview: 'Desert planet',
            posterPath: '/dune.jpg',
            releaseDate: '2021-10-22',
            voteAverage: 7.8,
            popularity: 50,
          },
        ],
        totalPages: 3,
        totalResults: 2,
        page: 1,
      });

      const movieOnly = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&type=movie'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(movieOnly.status, 200);
      assertEquals((await movieOnly.json()).results.length, 1);

      const tvOnly = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&type=tv'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(tvOnly.status, 200);
      assertEquals((await tvOnly.json()).results[0].type, 'series');
    }
  );

  await withPatches(
    (restores) => {
      patch(tmdbSettingsQueries, 'get', () => ({ id: 1, api_key: 'tok', updated_at: '' }), restores);
      patch(TMDBClient.prototype, 'searchMovies', () => Promise.reject(new Error('upstream secret detail')), restores);
    },
    async () => {
      const failed = await searchTmdb({
        url: new URL('http://localhost/api/v1/tmdb/search?query=dune&type=movie'),
      } as unknown as Parameters<typeof searchTmdb>[0]);
      assertEquals(failed.status, 500);
      assertEquals(await failed.json(), { error: 'Search failed' });
    }
  );
});

// --- POST /api/v1/tmdb/test ---

Deno.test('tmdb test validates JSON body and returns success/failure envelopes', async () => {
  const invalidJson = await testTmdb({
    request: new Request('http://localhost/api/v1/tmdb/test', {
      method: 'POST',
      body: 'not-json',
    }),
  } as unknown as Parameters<typeof testTmdb>[0]);
  assertEquals(invalidJson.status, 400);
  assertEquals(await invalidJson.json(), { success: false, error: 'Invalid request body' });

  const missingKey = await testTmdb({
    request: new Request('http://localhost/api/v1/tmdb/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: '   ' }),
    }),
  } as unknown as Parameters<typeof testTmdb>[0]);
  assertEquals(missingKey.status, 400);
  assertEquals(await missingKey.json(), { success: false, error: 'API key is required' });

  await withPatches(
    (restores) => {
      patch(
        TMDBClient.prototype,
        'validateKey',
        () => Promise.resolve({ success: true, status_code: 1, status_message: 'Success.' }),
        restores
      );
    },
    async () => {
      const ok = await testTmdb({
        request: new Request('http://localhost/api/v1/tmdb/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: 'valid-token' }),
        }),
      } as unknown as Parameters<typeof testTmdb>[0]);
      assertEquals(ok.status, 200);
      assertEquals(await ok.json(), { success: true });
    }
  );

  await withPatches(
    (restores) => {
      patch(
        TMDBClient.prototype,
        'validateKey',
        () => Promise.resolve({ success: false, status_code: 7, status_message: 'Invalid API key' }),
        restores
      );
    },
    async () => {
      const bad = await testTmdb({
        request: new Request('http://localhost/api/v1/tmdb/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: 'bad-token' }),
        }),
      } as unknown as Parameters<typeof testTmdb>[0]);
      assertEquals(bad.status, 400);
      assertEquals(await bad.json(), { success: false, error: 'Invalid API key' });
    }
  );

  const invalidChars = await testTmdb({
    request: new Request('http://localhost/api/v1/tmdb/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'bad\r\nheader' }),
    }),
  } as unknown as Parameters<typeof testTmdb>[0]);
  assertEquals(invalidChars.status, 400);
  assertEquals(await invalidChars.json(), { success: false, error: 'Invalid API key format' });

  await withPatches(
    (restores) => {
      patch(
        TMDBClient.prototype,
        'validateKey',
        () => Promise.reject(new HttpError('HTTP 401: Unauthorized | {"status_code":7,"raw":"secret"}', 401)),
        restores
      );
    },
    async () => {
      const rejected = await testTmdb({
        request: new Request('http://localhost/api/v1/tmdb/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: 'bad-token' }),
        }),
      } as unknown as Parameters<typeof testTmdb>[0]);
      assertEquals(rejected.status, 400);
      assertEquals(await rejected.json(), { success: false, error: 'Invalid TMDB API token' });
    }
  );

  await withPatches(
    (restores) => {
      patch(
        TMDBClient.prototype,
        'validateKey',
        () => Promise.reject(new Error('raw internal DNS error 10.0.0.5')),
        restores
      );
    },
    async () => {
      const failed = await testTmdb({
        request: new Request('http://localhost/api/v1/tmdb/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: 'some-token' }),
        }),
      } as unknown as Parameters<typeof testTmdb>[0]);
      assertEquals(failed.status, 400);
      assertEquals(await failed.json(), { success: false, error: 'Connection failed' });
    }
  );
});
