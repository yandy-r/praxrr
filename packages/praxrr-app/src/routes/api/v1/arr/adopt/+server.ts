import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import type { BaseArrClient } from '#utils/arr/base.ts';
import { adoptEntities, scanAdoptCandidates } from '#sync/ownership/adopt.ts';
import { parseAdoptRequest } from '#sync/ownership/adoptRequest.ts';
import type { ArrType } from '#utils/arr/types.ts';
import { logger } from '#logger/logger.ts';

type ErrorResponse = components['schemas']['ErrorResponse'];
type AdoptScanResult = components['schemas']['AdoptScanResult'];
type AdoptResult = components['schemas']['AdoptResult'];

const ADOPT_FAILED_MESSAGE = 'Adoption failed. Check the server logs for details.';

/**
 * POST /api/v1/arr/adopt
 *
 * List (`scan`) or adopt (`execute`) live Arr entities that Praxrr created before the ownership
 * ledger existed. Never writes to the Arr instance; execute re-scans and records ledger rows only
 * for requested items that are still candidates.
 */
export const POST: RequestHandler = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Request body must be valid JSON' } satisfies ErrorResponse, { status: 400 });
  }

  const parsed = parseAdoptRequest(body);
  if (!parsed.ok) return json({ error: parsed.error } satisfies ErrorResponse, { status: 400 });
  const adoptRequest = parsed.request;

  const instance = arrInstancesQueries.getById(adoptRequest.instanceId);
  if (!instance) return json({ error: 'Instance not found' } satisfies ErrorResponse, { status: 404 });

  let client: BaseArrClient | null = null;
  try {
    client = await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url);
    if (adoptRequest.action === 'scan') {
      return json((await scanAdoptCandidates(client, instance.id)) satisfies AdoptScanResult);
    }
    return json((await adoptEntities(client, instance.id, adoptRequest.items)) satisfies AdoptResult);
  } catch (err) {
    await logger.error('Arr adoption failed', {
      source: 'arr/adopt',
      meta: { instanceId: adoptRequest.instanceId, action: adoptRequest.action, error: err },
    });
    return json({ error: ADOPT_FAILED_MESSAGE, code: 'adopt_failed' } satisfies ErrorResponse, { status: 500 });
  } finally {
    client?.close();
  }
};
