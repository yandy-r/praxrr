import { assert, assertEquals, assertRejects, assertStringIncludes } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { arrManagedEntitiesQueries } from '#db/queries/arrManagedEntities.ts';
import { arrNamespaceQueries } from '#db/queries/arrNamespaces.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';
import { HttpError } from '#http/types.ts';
import { LidarrClient } from '#arr/clients/lidarr.ts';
import { RadarrClient } from '#arr/clients/radarr.ts';
import type { LidarrMetadataProfile } from '#arr/types.ts';
import { clearAllCaches, setCache } from '#pcd/database/registry.ts';
import { getNamespaceSuffix } from '#sync/namespace.ts';
import { metadataProfilesHandler } from '#sync/metadataProfiles/handler.ts';
import { qualityProfilesHandler } from '#sync/qualityProfiles/handler.ts';
import { MetadataProfileSyncer } from '#sync/metadataProfiles/syncer.ts';
import {
  executeMetadataProfilePrunes,
  loadInUseMetadataProfileIds,
  METADATA_PROFILE_IN_USE_REASON,
  METADATA_PROFILE_IN_USE_UNVERIFIED_REASON,
} from '#sync/ownership/metadataProfilePrunes.ts';
import { recordConfirmedWrite } from '#sync/ownership/record.ts';
import type { SyncEntityOutcome } from '#sync/types.ts';
import type {
  MetadataProfilesPreview,
  SyncPreviewEvidenceClass,
  SyncPreviewPreparedExecutionContext,
  SyncPreviewSection,
} from '#sync/preview/types.ts';
import { createCacheFixture } from '../helpers/pcdCacheFixture.ts';
import { withNoopLogger } from '../helpers/noopLogger.ts';

const DATABASE_ID = 3;
const SUFFIX = getNamespaceSuffix(1);
const OLD_ID = 10;
const NEW_ID = 50;
const HAND_MADE = liveProfile(11, 'Hand Made');
const OLD = liveProfile(OLD_ID, `Old${SUFFIX}`);

const PCD_SQL = `
  CREATE TABLE lidarr_metadata_profiles (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT);
  CREATE TABLE lidarr_metadata_profile_primary_types (metadata_profile_name TEXT, type_id INTEGER, name TEXT, allowed INTEGER);
  CREATE TABLE lidarr_metadata_profile_secondary_types (metadata_profile_name TEXT, type_id INTEGER, name TEXT, allowed INTEGER);
  CREATE TABLE lidarr_metadata_profile_release_statuses (metadata_profile_name TEXT, status_id INTEGER, name TEXT, allowed INTEGER);
  INSERT INTO lidarr_metadata_profiles VALUES (1, 'New', NULL), (2, 'Old', NULL);
`;

function liveProfile(id: number, name: string): LidarrMetadataProfile {
  return { id, name, primaryAlbumTypes: [], secondaryAlbumTypes: [], releaseStatuses: [] };
}

type Selection = { databaseId: number; profileName: string } | null;

/** Saved selection the stubbed config query returns; reset for every test. */
let saved: Selection = null;

function metadataTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/metadata-profile-prunes-${crypto.randomUUID()}`;
      const originalGetSync = arrSyncQueries.getMetadataProfilesSync;
      const originalGet = arrNamespaceQueries.get;
      const originalGetOrCreate = arrNamespaceQueries.getOrCreate;
      const restoreLogger = withNoopLogger();
      const fixture = createCacheFixture(PCD_SQL);
      await Deno.mkdir(tempBasePath, { recursive: true });
      db.close();
      config.setBasePath(tempBasePath);
      saved = null;
      arrSyncQueries.getMetadataProfilesSync = () => ({
        databaseId: saved?.databaseId ?? null,
        profileName: saved?.profileName ?? null,
        trigger: 'manual',
        cron: null,
      });
      arrNamespaceQueries.get = () => 1;
      arrNamespaceQueries.getOrCreate = () => 1;
      setCache(DATABASE_ID, Object.assign(fixture.cache, { close() {} }));
      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        clearAllCaches();
        await fixture.destroy();
        arrSyncQueries.getMetadataProfilesSync = originalGetSync;
        arrNamespaceQueries.get = originalGet;
        arrNamespaceQueries.getOrCreate = originalGetOrCreate;
        restoreLogger();
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function seedInstance(pruneRemovedManaged = true): number {
  const id = arrInstancesQueries.create({
    name: `lidarr-${crypto.randomUUID()}`,
    type: 'lidarr',
    url: 'http://localhost:8686',
    apiKey: 'test-api-key',
  });
  if (pruneRemovedManaged) arrInstancesQueries.update(id, { pruneRemovedManaged: true });
  return id;
}

function seedLedger(instanceId: number, remoteId = OLD_ID, name = 'Old'): void {
  arrManagedEntitiesQueries.recordCreated({
    instanceId,
    section: 'metadataProfiles',
    entityType: 'metadataProfile',
    remoteId,
    arrName: `${name}${SUFFIX}`,
    pcdName: name,
    databaseId: DATABASE_ID,
    sourceKind: 'pcd',
    at: '2026-01-01T00:00:00.000Z',
  });
}

function ledgerIds(instanceId: number): number[] {
  return arrManagedEntitiesQueries.listForSection(instanceId, 'metadataProfiles').map((row) => row.remoteId);
}

interface FakeLidarr {
  live: LidarrMetadataProfile[];
  artists: unknown[];
  importLists: unknown[];
  rootFolders: unknown[];
  deleted: number[];
  useReads: number;
  deleteError?: Error;
  createError?: Error;
}

function fakeLidarr(overrides: Partial<FakeLidarr> = {}): { client: LidarrClient; state: FakeLidarr } {
  const state: FakeLidarr = {
    live: [OLD, HAND_MADE],
    artists: [],
    importLists: [],
    rootFolders: [],
    deleted: [],
    useReads: 0,
    ...overrides,
  };
  const used = (items: unknown[]) => () => {
    state.useReads += 1;
    return Promise.resolve(items);
  };
  const client = Object.assign(new LidarrClient('http://lidarr.test', 'key', { retries: 0 }), {
    getMetadataProfiles: () => Promise.resolve(structuredClone(state.live)),
    getMetadataProfileSchema: () => Promise.resolve(null),
    getMetadataProfileSchemaOrNull: () => Promise.resolve(null),
    getMetadataProfile: (id: number) => {
      const profile = state.live.find((candidate) => candidate.id === id);
      return profile ? Promise.resolve(profile) : Promise.reject(new HttpError('Not Found', 404));
    },
    createMetadataProfile: (payload: LidarrMetadataProfile) =>
      state.createError ? Promise.reject(state.createError) : Promise.resolve({ ...payload, id: NEW_ID }),
    updateMetadataProfile: (id: number, payload: LidarrMetadataProfile) => Promise.resolve({ ...payload, id }),
    deleteMetadataProfile: (id: number) => {
      if (state.deleteError) return Promise.reject(state.deleteError);
      state.deleted.push(id);
      return Promise.resolve();
    },
    getArtists: used(state.artists),
    getImportLists: used(state.importLists),
    getRootFolders: used(state.rootFolders),
  }) as unknown as LidarrClient;
  return { client, state };
}

async function preview(instanceId: number, client: LidarrClient, options: { reviewed?: boolean } = {}) {
  const evidence = new Map<string, unknown>();
  const captured: { prepared: SyncPreviewPreparedExecutionContext | null } = { prepared: null };
  const syncer = new MetadataProfileSyncer(client, instanceId, 'Lidarr');
  if (options.reviewed ?? true) {
    syncer.setPreviewEvidenceRecorder({
      record: (_section: SyncPreviewSection, source: SyncPreviewEvidenceClass, key: string, value: unknown) => {
        evidence.set(`${source}.${key}`, value);
      },
      prepare: (context) => {
        captured.prepared = structuredClone(context);
      },
    });
  }
  const result = (await syncer.generatePreview()) as MetadataProfilesPreview;
  return { result, evidence, prepared: captured.prepared };
}

async function apply(instanceId: number, client: LidarrClient, prepared: SyncPreviewPreparedExecutionContext | null) {
  assert(prepared);
  const syncer = new MetadataProfileSyncer(client, instanceId, 'Lidarr');
  syncer.setPreparedExecutionContext(prepared);
  return await syncer.sync();
}

metadataTest('a created metadata profile is recorded and an updated foreign one is not', async () => {
  saved = { databaseId: DATABASE_ID, profileName: 'New' };
  const created = seedInstance(false);
  await new MetadataProfileSyncer(fakeLidarr().client, created, 'Lidarr').sync();
  const [row] = arrManagedEntitiesQueries.listForInstance(created);
  assertEquals(
    [row.section, row.entityType, row.remoteId, row.arrName, row.pcdName, row.databaseId, row.sourceKind],
    ['metadataProfiles', 'metadataProfile', NEW_ID, `New${SUFFIX}`, 'New', DATABASE_ID, 'pcd']
  );

  const updated = seedInstance(false);
  const { client } = fakeLidarr({ live: [liveProfile(7, `New${SUFFIX}`)] });
  const result = await new MetadataProfileSyncer(client, updated, 'Lidarr').sync();
  assertEquals(result.outcomes[0]?.action, 'update');
  assertEquals(arrManagedEntitiesQueries.listForInstance(updated), []);
});

metadataTest('only Lidarr metadata profile outcomes reach the ledger', () => {
  const instanceId = seedInstance();
  const outcome: SyncEntityOutcome = {
    section: 'metadataProfiles',
    arrType: 'lidarr',
    entityType: 'metadataProfile',
    name: 'Old',
    action: 'create',
    status: 'success',
    remoteId: '10',
    reason: null,
  };
  const provenance = { sourceKind: 'pcd' as const, databaseId: DATABASE_ID, arrName: `Old${SUFFIX}` };
  recordConfirmedWrite(instanceId, { ...outcome, arrType: 'radarr' }, provenance);
  recordConfirmedWrite(instanceId, { ...outcome, arrType: 'sonarr' }, provenance);
  recordConfirmedWrite(instanceId, { ...outcome, section: 'qualityProfiles' }, provenance);
  assertEquals(ledgerIds(instanceId), []);
  recordConfirmedWrite(instanceId, outcome, provenance);
  assertEquals(ledgerIds(instanceId), [OLD_ID]);
});

metadataTest('switching the selection prunes the old profile after the new one is written', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  saved = { databaseId: DATABASE_ID, profileName: 'New' };
  const { client, state } = fakeLidarr();

  const { result, evidence, prepared } = await preview(instanceId, client);
  assertEquals(result.profile?.action, 'create');
  assertEquals(result.removedProfiles, [
    { entityType: 'metadataProfile', name: 'Old', action: 'delete', remoteId: OLD_ID, fields: [], managed: true },
  ]);
  assertEquals(result.blockedPrunes, undefined);
  assertEquals(evidence.get('pcd.pruneEnabled'), true);
  assertEquals(evidence.get('arr.managedProfiles'), [OLD]);

  const applied = await apply(instanceId, client, prepared);
  assertEquals(applied.success, true);
  assertEquals(applied.itemsSynced, 1);
  assertEquals(
    applied.outcomes.map(({ action, status, remoteId, arrType }) => [action, status, remoteId, arrType]),
    [
      ['create', 'success', String(NEW_ID), 'lidarr'],
      ['delete', 'success', String(OLD_ID), 'lidarr'],
    ]
  );
  assertEquals(state.deleted, [OLD_ID]);
  assertEquals(ledgerIds(instanceId), [NEW_ID]);
});

metadataTest('deselecting every profile still prunes through reviewed apply', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  const { client, state } = fakeLidarr();
  assertEquals(metadataProfilesHandler.hasConfig(instanceId), true);
  assertEquals(qualityProfilesHandler.hasConfig(instanceId), false);

  const { result, prepared } = await preview(instanceId, client);
  assertEquals(result.profile, null);
  assertEquals(
    result.removedProfiles?.map((row) => [row.remoteId, row.managed]),
    [[OLD_ID, true]]
  );

  const applied = await apply(instanceId, client, prepared);
  assertEquals([applied.success, applied.itemsSynced], [true, 0]);
  assertEquals(state.deleted, [OLD_ID]);
  assertEquals(ledgerIds(instanceId), []);
  assertEquals(metadataProfilesHandler.hasConfig(instanceId), false);
});

for (const [source, usage] of Object.entries({
  'an artist': { artists: [{ metadataProfileId: OLD_ID }] },
  'an import list': { importLists: [{ metadataProfileId: OLD_ID }] },
  'a root folder': { rootFolders: [{ defaultMetadataProfileId: OLD_ID }] },
})) {
  metadataTest(`a profile used by ${source} is kept`, async () => {
    const instanceId = seedInstance();
    seedLedger(instanceId);
    const { client, state } = fakeLidarr(usage);
    const { result, prepared } = await preview(instanceId, client);
    assertEquals(result.removedProfiles?.[0]?.managed, undefined);
    assertEquals(result.blockedPrunes, [
      {
        entityType: 'metadataProfile',
        remoteId: OLD_ID,
        name: `Old${SUFFIX}`,
        reason: METADATA_PROFILE_IN_USE_REASON,
      },
    ]);
    assertEquals((await apply(instanceId, client, prepared)).outcomes, []);
    assertEquals(state.deleted, []);
    assertEquals(ledgerIds(instanceId), [OLD_ID]);
  });
}

metadataTest('an unreviewed preview never checks use and blocks the candidate as unverified', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  const { client, state } = fakeLidarr();
  const { result } = await preview(instanceId, client, { reviewed: false });
  assertEquals(state.useReads, 0);
  assertEquals(result.blockedPrunes?.[0]?.reason, METADATA_PROFILE_IN_USE_UNVERIFIED_REASON);
});

metadataTest('unreviewed sync never deletes', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  const { client, state } = fakeLidarr();
  assertEquals((await new MetadataProfileSyncer(client, instanceId, 'Lidarr').sync()).outcomes, []);
  saved = { databaseId: DATABASE_ID, profileName: 'New' };
  assertEquals((await new MetadataProfileSyncer(client, instanceId, 'Lidarr').sync()).outcomes.length, 1);
  assertEquals(state.deleted, []);
});

metadataTest('policy off, selected, saved, renamed and hand-made profiles are not candidates', async () => {
  const off = seedInstance(false);
  seedLedger(off);
  assertEquals(metadataProfilesHandler.hasConfig(off), false);
  saved = { databaseId: DATABASE_ID, profileName: 'New' };
  const policyOff = await preview(off, fakeLidarr().client);
  assertEquals(policyOff.result.removedProfiles, undefined);
  assertEquals(policyOff.evidence.get('pcd.pruneEnabled'), false);
  assertEquals(policyOff.evidence.has('pcd.managedLedger'), false);

  const on = seedInstance();
  seedLedger(on);
  const { client, state } = fakeLidarr();
  saved = { databaseId: DATABASE_ID, profileName: 'Old' };
  assertEquals((await preview(on, client)).result.removedProfiles, undefined);

  // An unsaved empty selection previews while "Old" is still saved.
  const syncer = new MetadataProfileSyncer(client, on, 'Lidarr');
  syncer.setPreviewConfig({ databaseId: null, profileName: null });
  assertEquals(await syncer.generatePreview(), { section: 'metadataProfiles', profile: null });

  saved = null;
  state.live = [liveProfile(OLD_ID, 'Renamed by hand'), HAND_MADE];
  assertEquals((await preview(on, client)).result.removedProfiles, undefined);
  assertEquals(state.useReads, 0);
});

metadataTest('a failed write skips the reviewed prunes', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  saved = { databaseId: DATABASE_ID, profileName: 'New' };
  const { client, state } = fakeLidarr({ createError: new HttpError('Server Error', 500) });
  const { prepared } = await preview(instanceId, client);
  const applied = await apply(instanceId, client, prepared);
  assertEquals(applied.success, false);
  assertEquals(
    applied.outcomes.map(({ action, status }) => [action, status]),
    [
      ['create', 'failed'],
      ['delete', 'skipped'],
    ]
  );
  assertStringIncludes(applied.error ?? '', 'because a write failed');
  assertEquals(state.deleted, []);
  assertEquals(ledgerIds(instanceId), [OLD_ID]);
});

metadataTest('a refused, renamed or missing profile is handled without losing the write outcome', async () => {
  saved = { databaseId: DATABASE_ID, profileName: 'New' };

  const refused = seedInstance();
  seedLedger(refused);
  const refusing = fakeLidarr({ deleteError: new HttpError('In use', 500) });
  const refusedResult = await apply(refused, refusing.client, (await preview(refused, refusing.client)).prepared);
  assertEquals(refusedResult.success, false);
  assertEquals(
    refusedResult.outcomes.map((outcome) => outcome.status),
    ['success', 'failed']
  );
  assertEquals(ledgerIds(refused), [OLD_ID, NEW_ID]);

  const renamed = seedInstance();
  seedLedger(renamed);
  const renaming = fakeLidarr();
  const { prepared } = await preview(renamed, renaming.client);
  renaming.state.live = [liveProfile(OLD_ID, 'Renamed')];
  const renamedResult = await apply(renamed, renaming.client, prepared);
  assertEquals(renamedResult.outcomes[1]?.status, 'skipped');
  assertEquals(renamedResult.success, false);
  assertEquals(ledgerIds(renamed), [OLD_ID, NEW_ID]);

  const missing = seedInstance();
  seedLedger(missing);
  const removing = fakeLidarr();
  const missingPreview = await preview(missing, removing.client);
  removing.state.live = [];
  const missingResult = await apply(missing, removing.client, missingPreview.prepared);
  assertEquals([missingResult.success, missingResult.outcomes[1]?.status], [true, 'success']);
  assertEquals(removing.state.deleted, []);
  assertEquals(ledgerIds(missing), [NEW_ID]);
});

metadataTest('a guard mismatch throws before any delete', async () => {
  const { client, state } = fakeLidarr();
  await assertRejects(
    () =>
      executeMetadataProfilePrunes(
        client,
        1,
        [
          { remoteId: OLD_ID, arrName: OLD.name, pcdName: 'Old' },
          { remoteId: 11, arrName: 'Other', pcdName: 'Other' },
        ],
        [OLD, HAND_MADE]
      ),
    Error,
    'Prune guard mismatch'
  );
  assertEquals(state.deleted, []);
});

metadataTest('the in-use check fails closed on a read error or a missing id', async () => {
  const broken = fakeLidarr();
  broken.client.getRootFolders = () => Promise.reject(new Error('boom'));
  assertEquals(await loadInUseMetadataProfileIds(broken.client), null);
  assertEquals(await loadInUseMetadataProfileIds(fakeLidarr({ artists: [{ id: 1 }] }).client), null);
  assertEquals(
    await loadInUseMetadataProfileIds(
      fakeLidarr({ artists: [{ metadataProfileId: 5 }], importLists: [{ metadataProfileId: 0 }] }).client
    ),
    new Set([5])
  );
});

metadataTest('a reviewed prune plan is rejected for a non-Lidarr client', async () => {
  const instanceId = seedInstance();
  seedLedger(instanceId);
  const { prepared } = await preview(instanceId, fakeLidarr().client);
  assert(prepared);
  const syncer = new MetadataProfileSyncer(new RadarrClient('http://radarr.test', 'key'), instanceId, 'Radarr');
  syncer.setPreparedExecutionContext(prepared);
  await assertRejects(() => syncer.sync(), Error, 'only supported for Lidarr');
});
