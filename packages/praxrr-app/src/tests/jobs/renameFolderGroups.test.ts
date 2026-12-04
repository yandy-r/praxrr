/**
 * Tests for folder-rename batching in rename/folderGroups.ts
 *
 * Sonarr (`PUT /series/editor`) and Radarr (`PUT /movie/editor`) folder renames send
 * `{ rootFolderPath, moveFiles: true }`; any item batched under the wrong root is physically
 * moved there.
 */

import { assertEquals } from '@std/assert';
import { groupByParentFolder, parentFolderOf, renameFoldersByParent } from '../../lib/server/rename/folderGroups.ts';

function groups(series: { id: number; path?: string }[]) {
  const result = groupByParentFolder(series);
  return {
    groups: Object.fromEntries(result.groups),
    unresolved: result.unresolved.map((s) => s.id),
  };
}

Deno.test('rename folder groups: sibling roots sharing a prefix stay separate', () => {
  assertEquals(
    groups([
      { id: 1, path: '/tv/Show A' },
      { id: 2, path: '/tv4k/Show B' },
    ]),
    { groups: { '/tv': [1], '/tv4k': [2] }, unresolved: [] }
  );
});

Deno.test('rename folder groups: nested roots never share a batch', () => {
  assertEquals(
    groups([
      { id: 1, path: '/tv/Show A' },
      { id: 2, path: '/tv/anime/Show B' },
      { id: 3, path: '/tv/Show C' },
    ]),
    { groups: { '/tv': [1, 3], '/tv/anime': [2] }, unresolved: [] }
  );
});

Deno.test('rename folder groups: Windows and UNC paths resolve to their parent', () => {
  assertEquals(
    groups([
      { id: 1, path: 'D:\\TV\\Show A' },
      { id: 2, path: 'D:\\TV4K\\Show B' },
      { id: 3, path: '\\\\nas\\media\\tv\\Show C' },
    ]),
    { groups: { 'D:\\TV': [1], 'D:\\TV4K': [2], '\\\\nas\\media\\tv': [3] }, unresolved: [] }
  );
});

Deno.test('rename folder groups: trailing separators do not change the parent', () => {
  assertEquals(
    groups([
      { id: 1, path: '/tv/Show A/' },
      { id: 2, path: 'D:\\TV\\Show B\\' },
    ]),
    { groups: { '/tv': [1], 'D:\\TV': [2] }, unresolved: [] }
  );
});

Deno.test('rename folder groups: series at a filesystem root keep that root', () => {
  assertEquals(parentFolderOf('/Show'), '/');
  assertEquals(parentFolderOf('D:\\Show'), 'D:\\');
});

Deno.test('rename folder groups: missing or unresolvable paths are reported, not sent', () => {
  assertEquals(
    groups([
      { id: 1 },
      { id: 2, path: '' },
      { id: 3, path: 'Show' },
      { id: 4, path: '/' },
      { id: 5, path: '/tv/Show E' },
    ]),
    { groups: { '/tv': [5] }, unresolved: [1, 2, 3, 4] }
  );
});

// YAN-1267: Radarr reports the best-matching configured root as movie.rootFolderPath. Batching by
// it and sending `PUT /movie/editor { rootFolderPath, moveFiles: true }` flattened nested movies.
Deno.test('rename folder groups: Radarr movies nested below a root are renamed in place', async () => {
  const movies = [
    { id: 1, title: 'Movie A', path: '/movies/Movie A (2001)', rootFolderPath: '/movies' },
    { id: 2, title: 'Movie B', path: '/movies/Collection/Movie B (2002)', rootFolderPath: '/movies' },
    { id: 3, title: 'Movie C', path: '/movies/Collection/Movie C (2003)', rootFolderPath: '/movies' },
    { id: 4, title: 'Movie D', path: 'Movie D', rootFolderPath: '/movies' },
    { id: 5, title: 'Movie E', rootFolderPath: '/movies' },
  ];
  const editorCalls: { ids: number[]; rootFolderPath: string }[] = [];
  const refreshCalls: number[][] = [];
  const errors: string[] = [];

  const renamed = await renameFoldersByParent(
    movies,
    {
      renameFolders: (ids, rootFolderPath) => {
        editorCalls.push({ ids, rootFolderPath });
        return Promise.resolve();
      },
      refresh: (ids) => {
        refreshCalls.push(ids);
        return Promise.resolve();
      },
    },
    errors
  );

  assertEquals(editorCalls, [
    { ids: [1], rootFolderPath: '/movies' },
    { ids: [2, 3], rootFolderPath: '/movies/Collection' },
  ]);
  assertEquals(refreshCalls, [[1], [2, 3]]);
  assertEquals(renamed, 3);
  assertEquals(errors, [
    'Skipped folder rename for "Movie D": cannot determine parent folder of path "Movie D"',
    'Skipped folder rename for "Movie E": cannot determine parent folder of path ""',
  ]);
});

Deno.test('rename folder groups: a failed batch is reported without aborting others', async () => {
  const errors: string[] = [];
  const refreshed: number[][] = [];
  const renamed = await renameFoldersByParent(
    [
      { id: 1, title: 'A', path: '/movies/Collection/A' },
      { id: 2, title: 'B', path: '/movies4k/B' },
    ],
    {
      renameFolders: (_ids, parent) =>
        parent === '/movies/Collection' ? Promise.reject(new Error('boom')) : Promise.resolve(),
      refresh: (ids) => {
        refreshed.push(ids);
        return Promise.resolve();
      },
    },
    errors
  );

  assertEquals(renamed, 1);
  assertEquals(refreshed, [[2]]);
  assertEquals(errors, ['Failed to rename folders in /movies/Collection: boom']);
});
