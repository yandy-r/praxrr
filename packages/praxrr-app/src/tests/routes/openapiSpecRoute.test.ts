// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals } from '@std/assert';
import { GET } from '../../routes/api/v1/openapi.json/+server.ts';

type GetEvent = Parameters<typeof GET>[0];

// The compiled binary runs with a CWD that holds no repo files, so the spec must be bundled into
// the build rather than read from `docs/` at runtime.
Deno.test('GET /api/v1/openapi.json serves the bundled spec without reading repo files at runtime', async () => {
  const originalCwd = Deno.cwd();
  const emptyDir = await Deno.makeTempDir();
  Deno.chdir(emptyDir);
  try {
    const response = await GET({} as GetEvent);
    assertEquals(response.status, 200);

    const spec = (await response.json()) as Record<string, unknown>;
    assertEquals(typeof spec.openapi, 'string');
    assert(spec.paths && typeof spec.paths === 'object', 'expected a paths object');

    const paths = spec.paths as Record<string, unknown>;
    for (const expectedPath of [
      '/backups/download/{filename}',
      '/regex101/{id}',
      '/tmdb/search',
      '/tmdb/test',
      '/github/avatar/{owner}',
    ]) {
      assert(expectedPath in paths, `expected OpenAPI spec to contain ${expectedPath}`);
    }

    // Self-contained: no relative file $refs left for the client to resolve.
    assertEquals(JSON.stringify(spec).includes('"$ref":"./'), false);
  } finally {
    Deno.chdir(originalCwd);
    await Deno.remove(emptyDir, { recursive: true });
  }
});
