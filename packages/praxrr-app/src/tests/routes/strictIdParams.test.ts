// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assertEquals } from '@std/assert';
import { DELETE as DELETE_LIBRARY, GET as GET_LIBRARY } from '../../routes/api/v1/arr/library/+server.ts';
import { GET as GET_EPISODES } from '../../routes/api/v1/arr/library/episodes/+server.ts';
import { GET as GET_RELEASES } from '../../routes/api/v1/arr/releases/+server.ts';
import { GET as GET_DRIFT, POST as POST_DRIFT } from '../../routes/api/v1/drift/[instanceId]/+server.ts';
import { GET as GET_DRIFT_POLICY } from '../../routes/api/v1/drift/[instanceId]/remediation-policy/+server.ts';
import { PUT as PUT_SUPPRESSION } from '../../routes/api/v1/drift/[instanceId]/suppression/+server.ts';
import { GET as GET_PCD_EXPORT } from '../../routes/api/v1/pcd/export/+server.ts';
import { GET as GET_SYNC_HISTORY } from '../../routes/api/v1/sync-history/+server.ts';
import { GET as GET_SYNC_HISTORY_DETAIL } from '../../routes/api/v1/sync-history/[id]/+server.ts';
import { GET as GET_SYNC_HISTORY_EXPORT } from '../../routes/api/v1/sync-history/export/+server.ts';
import { GET as GET_ANNOTATIONS } from '../../routes/api/v1/timeline/annotations/+server.ts';

type Handler = (event: never) => Response | Promise<Response>;

/** Forms that `Number()` or `parseInt()` would coerce into a valid id. */
const COERCIBLE_IDS = ['1e2', '1.0', ' 5 ', '5abc'];

const withParams = (params: Record<string, string>) => ({ params });
const withQuery = (query: Record<string, string>) => ({
  url: new URL(`http://localhost/?${new URLSearchParams(query)}`),
});

const CASES: { name: string; handler: Handler; event: (id: string) => unknown; error: string }[] = [
  ...(
    [
      ['GET drift', GET_DRIFT],
      ['POST drift', POST_DRIFT],
      ['GET drift remediation policy', GET_DRIFT_POLICY],
      ['PUT drift suppression', PUT_SUPPRESSION],
    ] as [string, Handler][]
  ).map(([name, handler]) => ({
    name,
    handler,
    event: (instanceId: string) => withParams({ instanceId }),
    error: 'Invalid instance id',
  })),
  {
    name: 'GET sync-history detail',
    handler: GET_SYNC_HISTORY_DETAIL,
    event: (id) => withParams({ id }),
    error: 'Invalid sync history id',
  },
  {
    name: 'GET sync-history',
    handler: GET_SYNC_HISTORY,
    event: (instanceId) => withQuery({ instanceId }),
    error: 'Invalid instanceId',
  },
  {
    name: 'GET sync-history export',
    handler: GET_SYNC_HISTORY_EXPORT,
    event: (instanceId) => withQuery({ instanceId }),
    error: 'instanceId must be a positive integer',
  },
  {
    name: 'GET arr library',
    handler: GET_LIBRARY,
    event: (instanceId) => withQuery({ instanceId }),
    error: 'Invalid instanceId',
  },
  {
    name: 'DELETE arr library',
    handler: DELETE_LIBRARY,
    event: (instanceId) => withQuery({ instanceId }),
    error: 'Invalid instanceId',
  },
  {
    name: 'GET arr episodes',
    handler: GET_EPISODES,
    event: (seriesId) => withQuery({ instanceId: '1', seriesId }),
    error: 'Invalid seriesId',
  },
  {
    name: 'GET arr releases',
    handler: GET_RELEASES,
    event: (itemId) => withQuery({ instanceId: '1', itemId }),
    error: 'Invalid itemId',
  },
  {
    name: 'GET pcd export',
    handler: GET_PCD_EXPORT,
    event: (databaseId) => withQuery({ databaseId, entityType: 'custom_format', name: 'x' }),
    error: 'Invalid databaseId',
  },
  {
    name: 'GET timeline annotations',
    handler: GET_ANNOTATIONS,
    event: (eventId) => withQuery({ source: 'sync', eventId }),
    error: 'Invalid eventId',
  },
];

for (const { name, handler, event, error } of CASES) {
  Deno.test(`${name} rejects coercible id forms with 400`, async () => {
    for (const id of COERCIBLE_IDS) {
      const response = await handler(event(id) as never);
      assertEquals(response.status, 400, id);
      assertEquals(((await response.json()) as { error: string }).error, error, id);
    }
  });
}
