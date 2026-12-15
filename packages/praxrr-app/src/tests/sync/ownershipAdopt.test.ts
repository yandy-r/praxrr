// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assertEquals } from '@std/assert';
import { config } from '#config';
import { LidarrClient } from '#arr/clients/lidarr.ts';
import { RadarrClient } from '#arr/clients/radarr.ts';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { arrTrashNamespaceQueries } from '#db/queries/arrTrashNamespaces.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { type TrashGuideEntityCache, trashGuideEntityCacheQueries } from '#db/queries/trashGuideEntityCache.ts';
import { trashGuideSourcesQueries } from '#db/queries/trashGuideSources.ts';
import { trashGuideSyncQueries } from '#db/queries/trashGuideSync.ts';
import { clearAllCaches, deleteCache, setCache } from '#pcd/database/registry.ts';
import { scanForStaleItems } from '#sync/cleanup.ts';
import { getNamespaceSuffix, getTrashGuideNamespaceSuffix } from '#sync/namespace.ts';
import { adoptEntities, NOT_ADOPTABLE_REASON, scanAdoptCandidates } from '#sync/ownership/adopt.ts';
import { MAX_ADOPT_ITEMS, parseAdoptRequest } from '#sync/ownership/adoptRequest.ts';
import { resolveExpectedArrConfig } from '#sync/ownership/expectedConfig.ts';
import { planPrunes } from '#sync/ownership/planPrunes.ts';
import type { BaseArrClient } from '#utils/arr/base.ts';
import { POST } from '../../routes/api/v1/arr/adopt/+server.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';
import { createCacheFixture } from '../helpers/pcdCacheFixture.ts';

const DATABASE_ID = 3;
const SOURCE_ID = 21;
const PCD = getNamespaceSuffix(1);
const TRASH = getTrashGuideNamespaceSuffix(1);

const PCD_SQL = `
  CREATE TABLE quality_profiles (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE quality_profile_custom_formats (quality_profile_name TEXT, custom_format_name TEXT, arr_type TEXT, score INTEGER);
  CREATE TABLE lidarr_metadata_profiles (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT);
  CREATE TABLE lidarr_metadata_profile_primary_types (metadata_profile_name TEXT, type_id INTEGER, name TEXT, allowed INTEGER);
  CREATE TABLE lidarr_metadata_profile_secondary_types (metadata_profile_name TEXT, type_id INTEGER, name TEXT, allowed INTEGER);
  CREATE TABLE lidarr_metadata_profile_release_statuses (metadata_profile_name TEXT, status_id INTEGER, name TEXT, allowed INTEGER);
  INSERT INTO quality_profiles VALUES (1, 'HD');
  INSERT INTO quality_profile_custom_formats VALUES
    ('HD', 'HDR10', 'radarr', 10), ('HD', 'Sonarr Only', 'sonarr', 10);
  INSERT INTO lidarr_metadata_profiles VALUES (1, 'Standard', NULL);
`;

/** Saved selections the stubbed config queries return; reset for every test. */
let selectedProfiles: string[] = [];
let trashProfiles: string[] = [];
let metadataProfile: string | null = null;

function adoptTest(name: string, fn: () => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const restores: (() => void)[] = [];
      const stub = <T extends object, K extends keyof T>(target: T, key: K, value: T[K]) => {
        const original = target[key];
        target[key] = value;
        restores.push(() => (target[key] = original));
      };
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/ownership-adopt-${crypto.randomUUID()}`;
      const restoreLogger = withNoopLogger();
      const fixture = createCacheFixture(PCD_SQL);
      await Deno.mkdir(tempBasePath, { recursive: true });
      db.close();
      config.setBasePath(tempBasePath);
      selectedProfiles = ['HD'];
      trashProfiles = [];
      metadataProfile = null;
      const schedule = { trigger: 'manual', cron: null } as const;
      stub(arrSyncQueries, 'getQualityProfilesSync', () => ({
        selections: selectedProfiles.map((profileName) => ({ databaseId: DATABASE_ID, profileName })),
        config: schedule,
      }));
      stub(arrSyncQueries, 'getMetadataProfilesSync', () => ({
        databaseId: metadataProfile === null ? null : DATABASE_ID,
        profileName: metadataProfile,
        ...schedule,
      }));
      stub(arrNamespaceQueries, 'get', () => 1);
      stub(arrTrashNamespaceQueries, 'get', () => 1);
      stub(databaseInstancesQueries, 'getById', () => ({ name: 'My PCD' }) as never);
      stub(trashGuideSourcesQueries, 'getById', () => ({ id: SOURCE_ID, name: 'Guides', arr_type: 'radarr' }) as never);
      stub(trashGuideEntityCacheQueries, 'getBySource', () => [trashProfileRow()]);
      stub(trashGuideSyncQueries, 'getQualityProfileSourceHydrationByInstance', () =>
        trashProfiles.length === 0
          ? []
          : [{ sourceId: SOURCE_ID, sourceName: 'Guides', selectedQualityProfiles: trashProfiles } as never]
      );
      setCache(DATABASE_ID, Object.assign(fixture.cache, { close() {} }));
      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        clearAllCaches();
        await fixture.destroy();
        for (const restore of restores) restore();
        restoreLogger();
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function trashProfileRow(): TrashGuideEntityCache {
  const trashId = '1'.repeat(32);
  return {
    id: 1,
    sourceId: SOURCE_ID,
    trashId,
    entityType: 'quality_profile',
    name: 'Guide Profile',
    filePath: 'quality-profiles/guide.json',
    contentHash: 'hash',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    jsonData: JSON.stringify({
      entity_type: 'quality_profile',
      arr_type: 'radarr',
      trash_id: trashId,
      file_path: 'quality-profiles/guide.json',
      name: 'Guide Profile',
      description: null,
      source_url: null,
      score_set: null,
      group: null,
      upgrade_allowed: true,
      cutoff: 'Bluray-1080p',
      min_format_score: 0,
      cutoff_format_score: 0,
      min_upgrade_format_score: 0,
      language: null,
      items: [{ name: 'Bluray-1080p', allowed: true, qualities: ['Bluray-1080p'] }],
      format_items: [{ name: 'Guide CF', score: 10, custom_format_trash_id: null }],
    }),
  };
}

function seedInstance(type: 'radarr' | 'lidarr' = 'radarr'): number {
  return arrInstancesQueries.create({
    name: `${type}-${crypto.randomUUID()}`,
    type,
    url: `http://${type}.test`,
    apiKey: 'test-api-key',
  });
}

type Live = { id: number; name: string };

const LIVE_CFS: Live[] = [
  { id: 1, name: `HDR10${PCD}` },
  { id: 2, name: 'HDR10' },
  { id: 3, name: `Sonarr Only${PCD}` },
  { id: 4, name: `HDR10${getNamespaceSuffix(2)}` },
  { id: 5, name: `Guide CF${TRASH}` },
];
const LIVE_QPS: Live[] = [
  { id: 1, name: `HD${PCD}` },
  { id: 2, name: 'HD' },
  { id: 3, name: `Other${PCD}` },
  { id: 4, name: `Guide Profile${TRASH}` },
];

function fakeClient(customFormats = LIVE_CFS, qualityProfiles = LIVE_QPS): BaseArrClient {
  return {
    getCustomFormats: () => Promise.resolve(customFormats),
    getQualityProfiles: () => Promise.resolve(qualityProfiles),
  } as unknown as BaseArrClient;
}

const pcdSource = { sourceKind: 'pcd', databaseId: DATABASE_ID, sourceName: 'My PCD' } as const;
const PCD_QP = { entityType: 'qualityProfile', id: 1, name: `HD${PCD}`, strippedName: 'HD', ...pcdSource } as const;
const PCD_CF = { entityType: 'customFormat', id: 1, name: `HDR10${PCD}`, strippedName: 'HDR10', ...pcdSource } as const;

adoptTest('scan: offers only exact expected suffixed names, with provenance, and writes nothing', async () => {
  const instanceId = seedInstance();
  assertEquals((await scanAdoptCandidates(fakeClient(), instanceId)).candidates, [PCD_QP, PCD_CF]);
  assertEquals(arrManagedEntitiesQueries.listForInstance(instanceId), []);
});

adoptTest('scan: offers TRaSH entities with the TRaSH source as provenance', async () => {
  const instanceId = seedInstance();
  selectedProfiles = [];
  trashProfiles = ['Guide Profile'];
  const trashSource = { sourceKind: 'trash', databaseId: SOURCE_ID, sourceName: 'Guides' } as const;
  assertEquals((await scanAdoptCandidates(fakeClient(), instanceId)).candidates, [
    {
      entityType: 'qualityProfile',
      id: 4,
      name: `Guide Profile${TRASH}`,
      strippedName: 'Guide Profile',
      ...trashSource,
    },
    { entityType: 'customFormat', id: 5, name: `Guide CF${TRASH}`, strippedName: 'Guide CF', ...trashSource },
  ]);
});

adoptTest('scan: offers nothing from a database whose cache is unavailable', async () => {
  const instanceId = seedInstance();
  deleteCache(DATABASE_ID);
  assertEquals((await scanAdoptCandidates(fakeClient(), instanceId)).candidates, []);
});

adoptTest('scan: offers the selected metadata profile on Lidarr only', async () => {
  metadataProfile = 'Standard';
  selectedProfiles = [];
  const client = Object.assign(new LidarrClient('http://lidarr.test', 'key', { retries: 0 }), {
    getCustomFormats: () => Promise.resolve([]),
    getQualityProfiles: () => Promise.resolve([]),
    getMetadataProfiles: () =>
      Promise.resolve([
        { id: 7, name: `Standard${PCD}` },
        { id: 8, name: 'Standard' },
      ]),
  }) as unknown as LidarrClient;
  const lidarrId = seedInstance('lidarr');
  const { candidates } = await scanAdoptCandidates(client, lidarrId);
  assertEquals(candidates, [
    { entityType: 'metadataProfile', id: 7, name: `Standard${PCD}`, strippedName: 'Standard', ...pcdSource },
  ]);
  assertEquals((await scanAdoptCandidates(client, seedInstance('radarr'))).candidates, []);

  await adoptEntities(client, lidarrId, candidates);
  assertEquals(
    arrManagedEntitiesQueries.listForSection(lidarrId, 'metadataProfiles').map((row) => row.remoteId),
    [7]
  );
});

adoptTest('execute: adopts only picked items that still match, and they leave the candidate list', async () => {
  const instanceId = seedInstance();
  const handMade = { entityType: 'customFormat', id: 2, name: 'HDR10' } as const;
  const renamed = { entityType: 'qualityProfile', id: 1, name: `Old${PCD}` } as const;
  const result = await adoptEntities(fakeClient(), instanceId, [PCD_CF, PCD_CF, handMade, renamed]);
  assertEquals(result, {
    adopted: [PCD_CF],
    skipped: [
      { item: handMade, reason: NOT_ADOPTABLE_REASON },
      { item: renamed, reason: NOT_ADOPTABLE_REASON },
    ],
  });

  const rows = arrManagedEntitiesQueries.listForInstance(instanceId);
  assertEquals(
    rows.map(({ firstSyncedAt: _first, lastSyncedAt: _last, ...row }) => row),
    [
      {
        instanceId,
        section: 'qualityProfiles',
        entityType: 'customFormat',
        remoteId: 1,
        arrName: `HDR10${PCD}`,
        pcdName: 'HDR10',
        databaseId: DATABASE_ID,
        sourceKind: 'pcd',
      },
    ]
  );
  assertEquals((await scanAdoptCandidates(fakeClient(), instanceId)).candidates, [PCD_QP]);
});

adoptTest('execute: adopted entities become prunable once deselected', async () => {
  const instanceId = seedInstance();
  const client = fakeClient();
  await adoptEntities(client, instanceId, [PCD_QP, PCD_CF]);
  assertEquals(await scanForStaleItems(client, instanceId), { staleCustomFormats: [], staleQualityProfiles: [] });

  selectedProfiles = [];
  const stale = await scanForStaleItems(client, instanceId);
  assertEquals(
    [stale.staleQualityProfiles, stale.staleCustomFormats].map((items) => items.map((item) => item.name)),
    [[`HD${PCD}`], [`HDR10${PCD}`]]
  );

  const expected = await resolveExpectedArrConfig(instanceId, 'radarr');
  const plan = planPrunes({
    ledger: arrManagedEntitiesQueries.listForInstance(instanceId),
    isKept: expected.isKept,
    desiredCustomFormatNames: expected.expectedCFNames,
    desiredQualityProfileNames: expected.expectedQPNames,
    referencedCustomFormatNames: new Set(),
    liveCustomFormats: LIVE_CFS,
    liveQualityProfiles: LIVE_QPS,
    inUseQualityProfileIds: new Set(),
  });
  assertEquals(
    plan.prunes.map((item) => item.arrName),
    [`HD${PCD}`, `HDR10${PCD}`]
  );
});

Deno.test('parseAdoptRequest: validates action, instance and items', () => {
  const item = { entityType: 'customFormat', id: 1, name: 'x' } as const;
  assertEquals(parseAdoptRequest({ instanceId: 1, action: 'scan' }), {
    ok: true,
    request: { action: 'scan', instanceId: 1 },
  });
  assertEquals(parseAdoptRequest({ instanceId: 1, action: 'execute', items: [{ ...item, extra: true }] }), {
    ok: true,
    request: { action: 'execute', instanceId: 1, items: [item] },
  });
  for (const body of [null, [], { action: 'scan' }, { instanceId: 1.5, action: 'scan' }, { instanceId: 1 }]) {
    assertEquals(parseAdoptRequest(body).ok, false, JSON.stringify(body));
  }
  const invalidItems: unknown[] = [
    undefined,
    [],
    [null],
    [{ ...item, entityType: 'tag' }],
    [{ ...item, id: 0 }],
    [{ ...item, id: '1' }],
    [{ ...item, name: 1 }],
    Array(MAX_ADOPT_ITEMS + 1).fill(item),
  ];
  for (const items of invalidItems) {
    assertEquals(parseAdoptRequest({ instanceId: 1, action: 'execute', items }).ok, false);
  }
});

function post(body: string): Promise<Response> {
  const request = new Request('http://localhost/api/v1/arr/adopt', { method: 'POST', body });
  return Promise.resolve(POST({ request } as Parameters<typeof POST>[0]));
}

adoptTest('POST /api/v1/arr/adopt: 400, 404 and a fixed 500 message', async () => {
  assertEquals((await post('{')).status, 400);
  assertEquals((await post('{"instanceId":1}')).status, 400);
  assertEquals((await post('{"instanceId":999,"action":"scan"}')).status, 404);

  const instanceId = seedInstance();
  const original = RadarrClient.prototype.getCustomFormats;
  const originalProfiles = RadarrClient.prototype.getQualityProfiles;
  RadarrClient.prototype.getCustomFormats = () => Promise.reject(new Error('apikey=SECRET'));
  RadarrClient.prototype.getQualityProfiles = () => Promise.resolve([]);
  try {
    const response = await post(JSON.stringify({ instanceId, action: 'scan' }));
    assertEquals(response.status, 500);
    assertEquals(await response.json(), {
      error: 'Adoption failed. Check the server logs for details.',
      code: 'adopt_failed',
    });
  } finally {
    RadarrClient.prototype.getCustomFormats = original;
    RadarrClient.prototype.getQualityProfiles = originalProfiles;
  }
});
