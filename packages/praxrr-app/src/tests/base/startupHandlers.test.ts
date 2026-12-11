import { assertEquals, assertRejects, assertThrows } from '@std/assert';
import type { BaseArrClient } from '#arr/base.ts';
import { HttpError } from '../../lib/server/utils/http/types.ts';
import {
  collectRemoteSectionSnapshots as collectRadarrRemote,
  type RadarrStartupCandidates,
  type RadarrStartupRemoteSnapshot,
  matchRadarrStartupResources,
} from '../../lib/server/pull/startup/handlers/radarr.ts';
import {
  collectRemoteSectionSnapshots as collectSonarrRemote,
  type SonarrStartupCandidates,
  type SonarrStartupRemoteSnapshot,
  matchSonarrStartupResources,
} from '../../lib/server/pull/startup/handlers/sonarr.ts';
import {
  collectRemoteSectionSnapshots as collectLidarrRemote,
  type LidarrStartupCandidates,
  type LidarrStartupRemoteSnapshot,
  matchLidarrStartupResources,
} from '../../lib/server/pull/startup/handlers/lidarr.ts';
import type { StartupPullInstanceInput } from '../../lib/server/pull/startup/types.ts';
import { describeErrorCauses, retryTransientStartupFetch } from '../../lib/server/pull/startup/handlers/fetchRetry.ts';

function createThrowingClient(error: unknown): BaseArrClient {
  return {
    getQualityProfiles: async () => {
      throw error;
    },

    getDelayProfiles: async () => {
      throw error;
    },

    getNamingConfig: async () => {
      throw error;
    },

    getMediaManagementConfig: async () => {
      throw error;
    },

    getQualityDefinitions: async () => {
      throw error;
    },

    getMetadataProfiles: async () => {
      throw error;
    },
  } as unknown as BaseArrClient;
}

Deno.test('Radarr fetch failure classifies HTTP 401 as auth', async () => {
  const result = await collectRadarrRemote(createThrowingClient(new HttpError('unauthorized', 401)));
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for unauthorized response');
  }
  assertEquals(result.kind, 'auth');
  assertEquals(result.statusCode, 401);
});

Deno.test('Radarr fetch failure classifies HTTP 503 as unreachable', async () => {
  const result = await collectRadarrRemote(createThrowingClient(new HttpError('gateway timeout', 503)));
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for timeout response');
  }
  assertEquals(result.kind, 'unreachable');
  assertEquals(result.statusCode, 503);
});

Deno.test('Sonarr fetch failure classifies HTTP 403 as auth', async () => {
  const result = await collectSonarrRemote(createThrowingClient(new HttpError('forbidden', 403)));
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for forbidden response');
  }
  assertEquals(result.kind, 'auth');
  assertEquals(result.statusCode, 403);
});

Deno.test('Sonarr fetch failure classifies HTTP 422 as unknown', async () => {
  const result = await collectSonarrRemote(createThrowingClient(new HttpError('unprocessable', 422)));
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for unknown response');
  }
  assertEquals(result.kind, 'unknown');
  assertEquals(result.statusCode, 422);
});

Deno.test('Lidarr fetch failure classifies HTTP 504 as unreachable', async () => {
  const result = await collectLidarrRemote(createThrowingClient(new HttpError('gateway timeout', 504)));
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for gateway timeout response');
  }
  assertEquals(result.kind, 'unreachable');
  assertEquals(result.statusCode, 504);
});

function networkError(): HttpError {
  const socketError = Object.assign(new Error('connect ECONNREFUSED 172.18.0.5:8686'), {
    code: 'ECONNREFUSED',
    errno: -111,
    syscall: 'connect',
    address: '172.18.0.5',
    port: 8686,
  });
  const fetchError = new TypeError('fetch failed', { cause: socketError });
  return new HttpError('fetch failed', 0, undefined, undefined, { cause: fetchError });
}

/** Lidarr client whose every call fails with `failures[n]` on attempt n, then succeeds. */
function createFlakyLidarrClient(failures: readonly unknown[]): { client: BaseArrClient; attempts: () => number } {
  let qualityProfileCalls = 0;
  const failOrReturn = <T>(attempt: number, value: T): Promise<T> =>
    attempt < failures.length ? Promise.reject(failures[attempt]) : Promise.resolve(value);
  let attempt = 0;
  const client = {
    targetHost: 'lidarr:8686',
    getQualityProfiles: () => {
      attempt = qualityProfileCalls++;
      return failOrReturn(attempt, [{ id: 1, name: 'Lossless' }]);
    },
    getDelayProfiles: () => failOrReturn(attempt, []),
    getNamingConfig: () => failOrReturn(attempt, null),
    getMediaManagementConfig: () => failOrReturn(attempt, null),
    getQualityDefinitions: () => failOrReturn(attempt, []),
    getMetadataProfiles: () => failOrReturn(attempt, []),
  } as unknown as BaseArrClient;
  return { client, attempts: () => qualityProfileCalls };
}

const noSleep = { sleep: () => Promise.resolve() };

Deno.test('Lidarr startup fetch retries a request that never reached the instance', async () => {
  const { client, attempts } = createFlakyLidarrClient([networkError()]);
  const retries: Array<{ attempt: number; delayMs: number }> = [];
  const result = await collectLidarrRemote(client, {
    ...noSleep,
    onRetry: (attempt, delayMs) => {
      retries.push({ attempt, delayMs });
    },
  });

  assertEquals(result.success, true);
  assertEquals(attempts(), 2);
  assertEquals(retries, [{ attempt: 1, delayMs: 1_000 }]);
});

Deno.test('Lidarr startup fetch gives up after the attempt limit and reports unreachable', async () => {
  const { client, attempts } = createFlakyLidarrClient([networkError(), networkError(), networkError()]);
  const result = await collectLidarrRemote(client, noSleep);

  assertEquals(attempts(), 3);
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result after exhausting retries');
  }
  assertEquals(result.kind, 'unreachable');
  assertEquals(result.statusCode, 0);
});

Deno.test('Lidarr startup fetch does not retry an HTTP error response', async () => {
  const { client, attempts } = createFlakyLidarrClient([new HttpError('unauthorized', 401)]);
  const result = await collectLidarrRemote(client, noSleep);

  assertEquals(attempts(), 1);
  assertEquals(result.success, false);
  if (result.success) {
    throw new Error('Expected failure result for unauthorized response');
  }
  assertEquals(result.kind, 'auth');
});

Deno.test('describeErrorCauses keeps errno, code and target address behind "fetch failed"', () => {
  assertEquals(describeErrorCauses(networkError()), [
    { name: 'TypeError', message: 'fetch failed' },
    {
      name: 'Error',
      message: 'connect ECONNREFUSED 172.18.0.5:8686',
      code: 'ECONNREFUSED',
      errno: -111,
      syscall: 'connect',
      address: '172.18.0.5',
      port: 8686,
    },
  ]);
  assertEquals(describeErrorCauses(new HttpError('unauthorized', 401)), []);
});

Deno.test('retryTransientStartupFetch backs off exponentially and rethrows the last error', async () => {
  const delays: number[] = [];
  const error = networkError();
  let calls = 0;
  await assertRejects(
    () =>
      retryTransientStartupFetch(
        () => {
          calls++;
          return Promise.reject(error);
        },
        {
          maxAttempts: 3,
          baseDelayMs: 100,
          sleep: (ms) => {
            delays.push(ms);
            return Promise.resolve();
          },
        }
      ),
    HttpError,
    'fetch failed'
  );
  assertEquals(calls, 3);
  assertEquals(delays, [100, 200]);
});

Deno.test('retryTransientStartupFetch stops retrying once the startup deadline passes', async () => {
  const deadline = new AbortController();
  let calls = 0;
  await assertRejects(
    () =>
      retryTransientStartupFetch(
        () => {
          calls++;
          return Promise.reject(networkError());
        },
        {
          maxAttempts: 3,
          signal: deadline.signal,
          sleep: () => {
            deadline.abort();
            return Promise.resolve();
          },
        }
      ),
    HttpError,
    'fetch failed'
  );
  assertEquals(calls, 1);
});

Deno.test('matchRadarrStartupResources increments counters as expected', () => {
  const input: StartupPullInstanceInput = {
    instanceId: 10,
    instanceName: 'radarr-main',
    arrType: 'radarr',
    url: 'http://radarr.local',
    databaseIds: [1],
  };

  const snapshot: RadarrStartupRemoteSnapshot = {
    supportedSections: ['qualityProfiles', 'mediaSettings'],
    unsupportedSections: [{ section: 'metadataProfiles', reason: 'unsupported by build' }],
    resources: {
      qualityProfiles: [
        {
          id: 1,
          name: 'High Quality\u200b',
          section: 'qualityProfiles',
          arrType: 'radarr',
        },
      ],
      delayProfiles: [],
      naming: [{ id: 3, name: 'Naming', section: 'naming', arrType: 'radarr' }],
      mediaSettings: [{ id: 2, name: 'Default Settings', section: 'mediaSettings', arrType: 'radarr' }],
      qualityDefinitions: [],
      metadataProfiles: [],
    },
  };

  const candidates: RadarrStartupCandidates = {
    qualityProfiles: [{ id: 1, name: 'High Quality', section: 'qualityProfiles', arrType: 'radarr', databaseId: 1 }],
    delayProfiles: [],
    naming: [],
    mediaSettings: [{ id: 4, name: 'Other Settings', section: 'mediaSettings', arrType: 'radarr', databaseId: 1 }],
    qualityDefinitions: [],
    metadataProfiles: [],
  };

  const result = matchRadarrStartupResources(input, snapshot, candidates);
  assertEquals(result.status, 'success');
  assertEquals(result.envelope.counters.imported, 1);
  assertEquals(result.envelope.counters.skippedNoMatch, 2);
  assertEquals(result.matches.length, 3);
});

Deno.test('matchSonarrStartupResources increments counters as expected', () => {
  const input: StartupPullInstanceInput = {
    instanceId: 11,
    instanceName: 'sonarr-main',
    arrType: 'sonarr',
    url: 'http://sonarr.local',
    databaseIds: [1],
  };

  const snapshot: SonarrStartupRemoteSnapshot = {
    supportedSections: ['naming', 'mediaSettings'],
    unsupportedSections: [],
    resources: {
      qualityProfiles: [],
      delayProfiles: [],
      naming: [{ id: 4, name: 'Movie Naming', section: 'naming', arrType: 'sonarr' }],
      mediaSettings: [
        {
          id: 5,
          name: 'Primary Media',
          section: 'mediaSettings',
          arrType: 'sonarr',
          fingerprint: 'fp',
        },
      ],
      qualityDefinitions: [],
      metadataProfiles: [],
    },
  };

  const candidates: SonarrStartupCandidates = {
    qualityProfiles: [],
    delayProfiles: [],
    naming: [{ id: 6, name: 'Movie Naming', section: 'naming', arrType: 'sonarr', databaseId: 1 }],
    mediaSettings: [
      {
        id: 7,
        name: 'Other Media',
        section: 'mediaSettings',
        arrType: 'sonarr',
        databaseId: 1,
        fingerprint: 'fp-2',
      },
    ],
    qualityDefinitions: [],
    metadataProfiles: [],
  };

  const result = matchSonarrStartupResources(input, snapshot, candidates);
  assertEquals(result.status, 'success');
  assertEquals(result.envelope.counters.imported, 1);
  assertEquals(result.envelope.counters.skippedNoMatch, 1);
  assertEquals(result.matches.length, 2);
});

Deno.test('matchLidarrStartupResources handles metadata profiles', () => {
  const input: StartupPullInstanceInput = {
    instanceId: 12,
    instanceName: 'lidarr-main',
    arrType: 'lidarr',
    url: 'http://lidarr.local',
    databaseIds: [1],
  };

  const snapshot: LidarrStartupRemoteSnapshot = {
    supportedSections: ['metadataProfiles'],
    unsupportedSections: [],
    resources: {
      qualityProfiles: [],
      delayProfiles: [],
      naming: [],
      mediaSettings: [],
      qualityDefinitions: [],
      metadataProfiles: [{ id: 9, name: 'Standard\u200b', section: 'metadataProfiles', arrType: 'lidarr' }],
    },
  };

  const candidates: LidarrStartupCandidates = {
    qualityProfiles: [],
    delayProfiles: [],
    naming: [],
    mediaSettings: [],
    qualityDefinitions: [],
    metadataProfiles: [{ id: 9, name: 'Standard', section: 'metadataProfiles', arrType: 'lidarr', databaseId: 1 }],
  };

  const result = matchLidarrStartupResources(input, snapshot, candidates);
  assertEquals(result.status, 'success');
  assertEquals(result.envelope.counters.imported, 1);
  assertEquals(result.matches[0]?.section, 'metadataProfiles');
});

Deno.test('matchRadarrStartupResources rejects non-radarr arr_type', () => {
  assertThrows(() => {
    matchRadarrStartupResources(
      {
        instanceId: 11,
        instanceName: 'wrong',
        arrType: 'sonarr',
        url: 'http://bad.local',
        databaseIds: [1],
      },
      {
        supportedSections: [],
        unsupportedSections: [],
        resources: {
          qualityProfiles: [],
          delayProfiles: [],
          naming: [],
          mediaSettings: [],
          qualityDefinitions: [],
          metadataProfiles: [],
        },
      },
      {
        qualityProfiles: [],
        delayProfiles: [],
        naming: [],
        mediaSettings: [],
        qualityDefinitions: [],
        metadataProfiles: [],
      }
    );
  }, Error);
});

Deno.test('matchSonarrStartupResources rejects non-sonarr arr_type', () => {
  assertThrows(() => {
    matchSonarrStartupResources(
      {
        instanceId: 11,
        instanceName: 'wrong',
        arrType: 'lidarr',
        url: 'http://bad.local',
        databaseIds: [1],
      },
      {
        supportedSections: [],
        unsupportedSections: [],
        resources: {
          qualityProfiles: [],
          delayProfiles: [],
          naming: [],
          mediaSettings: [],
          qualityDefinitions: [],
          metadataProfiles: [],
        },
      },
      {
        qualityProfiles: [],
        delayProfiles: [],
        naming: [],
        mediaSettings: [],
        qualityDefinitions: [],
        metadataProfiles: [],
      }
    );
  }, Error);
});

Deno.test('matchLidarrStartupResources rejects non-lidarr arr_type', () => {
  assertThrows(() => {
    matchLidarrStartupResources(
      {
        instanceId: 12,
        instanceName: 'wrong',
        arrType: 'radarr',
        url: 'http://bad.local',
        databaseIds: [1],
      },
      {
        supportedSections: [],
        unsupportedSections: [],
        resources: {
          qualityProfiles: [],
          delayProfiles: [],
          naming: [],
          mediaSettings: [],
          qualityDefinitions: [],
          metadataProfiles: [],
        },
      },
      {
        qualityProfiles: [],
        delayProfiles: [],
        naming: [],
        mediaSettings: [],
        qualityDefinitions: [],
        metadataProfiles: [],
      }
    );
  }, Error);
});
