import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertEquals } from '@std/assert';
import { parse } from '@std/yaml';

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const API_DENO_JSON = 'packages/praxrr-api/deno.json';
const APP_DENO_JSON = 'packages/praxrr-app/deno.json';
const VERSION_FILES = [
  'package.json',
  APP_DENO_JSON,
  API_DENO_JSON,
  'packages/praxrr-db/deno.json',
  'packages/praxrr-schema/deno.json',
  '.release-please-manifest.json',
];

function readVersion(root: string, path: string): string {
  return JSON.parse(Deno.readTextFileSync(join(root, path))).version;
}

function readTagTriggers(workflow: string): string[] {
  const text = Deno.readTextFileSync(join(REPO_ROOT, '.github/workflows', workflow));
  return (parse(text) as { on: { push: { tags: string[] } } }).on.push.tags;
}

/** Runs the version script against a copy of the version files: no commit, no tag, no push. */
async function bumpInTempRepo(target: string, version: string): Promise<{ api: string; app: string }> {
  const root = await Deno.makeTempDir({ prefix: 'praxrr-version-' });
  try {
    for (const path of VERSION_FILES) {
      await Deno.mkdir(dirname(join(root, path)), { recursive: true });
      await Deno.copyFile(join(REPO_ROOT, path), join(root, path));
    }
    const { success, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ['run', '-A', '--no-config', join(REPO_ROOT, 'scripts/version.ts'), `--target=${target}`, version],
      cwd: root,
    }).output();
    assertEquals(success, true, new TextDecoder().decode(stderr));
    return { api: readVersion(root, API_DENO_JSON), app: readVersion(root, APP_DENO_JSON) };
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}

Deno.test('publish-api runs on the same app tags as publish-release', () => {
  assertEquals(readTagTriggers('publish-api.yml'), ['app/v*']);
  assertEquals(readTagTriggers('publish-api.yml'), readTagTriggers('publish-release.yml'));
});

Deno.test('the API package version matches the app version', () => {
  assertEquals(readVersion(REPO_ROOT, API_DENO_JSON), readVersion(REPO_ROOT, APP_DENO_JSON));
});

Deno.test('an app version bump also bumps the API package', async () => {
  assertEquals(await bumpInTempRepo('app', '99.0.0'), { api: '99.0.0', app: '99.0.0' });
});

Deno.test('a db version bump leaves the API package alone', async () => {
  const current = readVersion(REPO_ROOT, API_DENO_JSON);
  assertEquals((await bumpInTempRepo('db', '99.0.0')).api, current);
});
