import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, assertEquals } from '@std/assert';

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const API_DENO_JSON = 'packages/praxrr-api/deno.json';
const APP_DENO_JSON = 'packages/praxrr-app/deno.json';
const DB_DENO_JSON = 'packages/praxrr-db/deno.json';
const DB_PCD_JSON = 'packages/praxrr-db/pcd.json';
const SCHEMA_DENO_JSON = 'packages/praxrr-schema/deno.json';
const SCHEMA_PCD_JSON = 'packages/praxrr-schema/pcd.json';
const SCHEMA_DEPENDENCY_URL = 'https://github.com/yandy-r/praxrr-schema';
const VERSION_FILES = [
  'package.json',
  APP_DENO_JSON,
  API_DENO_JSON,
  DB_DENO_JSON,
  DB_PCD_JSON,
  SCHEMA_DENO_JSON,
  SCHEMA_PCD_JSON,
  '.release-please-manifest.json',
];

function readJsonFile(root: string, path: string): Record<string, unknown> {
  return JSON.parse(Deno.readTextFileSync(join(root, path)));
}

function readVersion(root: string, path: string): string {
  return readJsonFile(root, path).version as string;
}

/** Runs the version script against a copy of the version files: no commit, no tag, no push. */
async function bumpInTempRepo(
  target: string,
  version: string,
  extraArgs: string[] = []
): Promise<{
  api: string;
  app: string;
  dbDeno: string;
  dbPcd: string;
  dbPcdRaw: string;
  dbSchemaRef: string;
  schemaDeno: string;
  schemaPcd: string;
  schemaPcdRaw: string;
  releaseManifest: Record<string, string>;
}> {
  const root = await Deno.makeTempDir({ prefix: 'praxrr-version-' });
  try {
    for (const path of VERSION_FILES) {
      await Deno.mkdir(dirname(join(root, path)), { recursive: true });
      await Deno.copyFile(join(REPO_ROOT, path), join(root, path));
    }
    const { success, stderr } = await new Deno.Command(Deno.execPath(), {
      args: [
        'run',
        '-A',
        '--no-config',
        join(REPO_ROOT, 'scripts/version.ts'),
        `--target=${target}`,
        version,
        ...extraArgs,
      ],
      cwd: root,
    }).output();
    assertEquals(success, true, new TextDecoder().decode(stderr));
    const dbPcdRaw = Deno.readTextFileSync(join(root, DB_PCD_JSON));
    const schemaPcdRaw = Deno.readTextFileSync(join(root, SCHEMA_PCD_JSON));
    const dbPcd = JSON.parse(dbPcdRaw) as Record<string, unknown>;
    const dbDeps = dbPcd.dependencies as Record<string, string>;
    return {
      api: readVersion(root, API_DENO_JSON),
      app: readVersion(root, APP_DENO_JSON),
      dbDeno: readVersion(root, DB_DENO_JSON),
      dbPcd: dbPcd.version as string,
      dbPcdRaw,
      dbSchemaRef: dbDeps[SCHEMA_DEPENDENCY_URL],
      schemaDeno: readVersion(root, SCHEMA_DENO_JSON),
      schemaPcd: readVersion(root, SCHEMA_PCD_JSON),
      schemaPcdRaw,
      releaseManifest: readJsonFile(root, '.release-please-manifest.json') as Record<string, string>,
    };
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}

Deno.test('the API package version matches the app version', () => {
  assertEquals(readVersion(REPO_ROOT, API_DENO_JSON), readVersion(REPO_ROOT, APP_DENO_JSON));
});

Deno.test('an app version bump also bumps the API package', async () => {
  const result = await bumpInTempRepo('app', '99.0.0');
  assertEquals({ api: result.api, app: result.app }, { api: '99.0.0', app: '99.0.0' });
});

Deno.test('a db version bump updates db pcd.json and leaves API and schema ref alone', async () => {
  const currentApi = readVersion(REPO_ROOT, API_DENO_JSON);
  const currentSchemaRef = (readJsonFile(REPO_ROOT, DB_PCD_JSON).dependencies as Record<string, string>)[
    SCHEMA_DEPENDENCY_URL
  ];
  const result = await bumpInTempRepo('db', '99.0.0');
  assertEquals(result.api, currentApi);
  assertEquals(result.dbDeno, '99.0.0');
  assertEquals(result.dbPcd, '99.0.0');
  assertEquals(result.dbSchemaRef, currentSchemaRef);
});

Deno.test('a schema version bump updates schema pcd.json and praxrr-db pinned schema ref', async () => {
  const currentDbVersion = readVersion(REPO_ROOT, DB_PCD_JSON);
  const result = await bumpInTempRepo('schema', '99.0.0');
  assertEquals(result.schemaDeno, '99.0.0');
  assertEquals(result.schemaPcd, '99.0.0');
  assertEquals(result.dbSchemaRef, 'v99.0.0');
  assertEquals(result.dbPcd, currentDbVersion);
  assertEquals(result.releaseManifest['packages/praxrr-schema'], '99.0.0');
  // Surgical field replacement must preserve Prettier inline-array formatting in both pcd.json files.
  assert(result.dbPcdRaw.includes('"arr_types": ["radarr", "sonarr", "lidarr"]'));
  assert(result.schemaPcdRaw.includes('"tags": ["schema", "foundation", "base"]'));
});

Deno.test('an all-target version bump updates both db version and pinned schema ref in db pcd.json', async () => {
  const result = await bumpInTempRepo('all', '99.0.0');
  assertEquals(
    {
      api: result.api,
      app: result.app,
      dbDeno: result.dbDeno,
      dbPcd: result.dbPcd,
      dbSchemaRef: result.dbSchemaRef,
      schemaDeno: result.schemaDeno,
      schemaPcd: result.schemaPcd,
      releaseManifest: result.releaseManifest,
    },
    {
      api: '99.0.0',
      app: '99.0.0',
      dbDeno: '99.0.0',
      dbPcd: '99.0.0',
      dbSchemaRef: 'v99.0.0',
      schemaDeno: '99.0.0',
      schemaPcd: '99.0.0',
      releaseManifest: {
        '.': '99.0.0',
        'packages/praxrr-db': '99.0.0',
        'packages/praxrr-schema': '99.0.0',
      },
    }
  );
});

Deno.test('a schema dry-run validates pcd.json updates without modifying files', async () => {
  const currentSchemaVersion = readVersion(REPO_ROOT, SCHEMA_PCD_JSON);
  const currentSchemaRef = (readJsonFile(REPO_ROOT, DB_PCD_JSON).dependencies as Record<string, string>)[
    SCHEMA_DEPENDENCY_URL
  ];
  const result = await bumpInTempRepo('schema', '99.0.0', ['--dry-run']);
  assertEquals(result.schemaDeno, currentSchemaVersion);
  assertEquals(result.schemaPcd, currentSchemaVersion);
  assertEquals(result.dbSchemaRef, currentSchemaRef);
});
