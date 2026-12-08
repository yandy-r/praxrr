import { json } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { db } from '#db/db.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { getRegisteredCache } from '#pcd/database/registry.ts';

export function isHealthProbe(method: string, pathname: string): boolean {
  return (
    (method === 'GET' || method === 'HEAD') &&
    (pathname === '/api/v1/health/live' || pathname === '/api/v1/health/ready')
  );
}

export function liveness(): Response {
  let status: components['schemas']['LivenessResponse']['status'];
  try {
    db.queryFirst('SELECT 1');
    status = 'live';
  } catch {
    status = 'unavailable';
  }
  return json(
    { status },
    {
      status: status === 'live' ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export function readiness(): Response {
  let status: components['schemas']['ReadinessResponse']['status'];
  try {
    // The server hook awaits migrations before dispatching requests. Check local caches
    // individually because initialization can finish despite a failed compile.
    const enabled = databaseInstancesQueries.getEnabled();
    status = enabled.every(({ id }) => getRegisteredCache(id)?.isBuilt()) ? 'ready' : 'not_ready';
  } catch {
    status = 'not_ready';
  }
  return json(
    { status },
    {
      status: status === 'ready' ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
