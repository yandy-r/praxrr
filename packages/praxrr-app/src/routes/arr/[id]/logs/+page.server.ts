import { error, isHttpError, isRedirect } from '@sveltejs/kit';
import type { ServerLoad } from '@sveltejs/kit';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { getArrInstanceClient } from '#arr/arrInstanceClients.ts';
import type { ArrType } from '#arr/types.ts';
import { HttpError } from '#http/types.ts';
import { logger } from '#logger/logger.ts';

interface ArrLogsLoadFailure {
  status: number;
  message: string;
}

/**
 * Map a caught Arr log-fetch error to a safe HTTP status and fixed user-facing message.
 * Classification is anchored on error type and numeric HTTP status only so raw exception
 * text or upstream response bodies never reach the page.
 */
function classifyArrLogsFailure(err: unknown): ArrLogsLoadFailure {
  if (err instanceof HttpError) {
    if (err.status === 0) {
      return {
        status: 502,
        message: 'Could not reach the Arr instance. Check that it is running and reachable from Praxrr.',
      };
    }
    if (err.status === 408 || err.status === 504) {
      return {
        status: 504,
        message: 'The Arr instance did not respond in time. Try again later.',
      };
    }
    if (err.status === 401 || err.status === 403) {
      return {
        status: 502,
        message: 'The Arr instance rejected the API key. Check the instance credentials in settings.',
      };
    }
    if (err.status === 404) {
      return {
        status: 502,
        message: 'The Arr instance log endpoint was not found. Verify the instance URL and API version.',
      };
    }
    if (err.status >= 500) {
      return {
        status: 502,
        message: 'The Arr instance returned an error while fetching logs. Check the instance status and try again.',
      };
    }
    if (err.status >= 400 && err.status < 500) {
      return {
        status: 502,
        message: 'The Arr instance rejected the log request.',
      };
    }
    return {
      status: 502,
      message: 'Failed to fetch logs from the Arr instance. Check the server logs for details.',
    };
  }

  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return {
      status: 504,
      message: 'The Arr instance did not respond in time. Try again later.',
    };
  }

  return {
    status: 500,
    message: 'Failed to fetch logs. Check the server logs for details.',
  };
}

export const load: ServerLoad = async ({ params, url }) => {
  const id = parseInt(params.id || '', 10);

  if (isNaN(id)) {
    error(404, `Invalid instance ID: ${params.id}`);
  }

  const instance = arrInstancesQueries.getById(id);

  if (!instance) {
    error(404, `Instance not found: ${id}`);
  }

  const page = parseInt(url.searchParams.get('page') || '1', 10);
  const pageSize = parseInt(url.searchParams.get('pageSize') || '50', 10);
  const level = url.searchParams.get('level') || undefined;

  let client;
  try {
    client = await getArrInstanceClient(instance.type as ArrType, instance.id, instance.url);

    const logs = await client.getLogs({
      page,
      pageSize,
      sortKey: 'time',
      sortDirection: 'descending',
      level: level as 'Trace' | 'Debug' | 'Info' | 'Warn' | 'Error' | 'Fatal' | undefined,
    });

    return {
      instance,
      logs,
      filters: {
        page,
        pageSize,
        level,
      },
    };
  } catch (err) {
    if (isHttpError(err) || isRedirect(err)) {
      throw err;
    }

    await logger.error('Failed to fetch Arr logs', {
      source: 'arr/logs',
      meta: { instanceId: id, arrType: instance.type, error: err },
    });

    const failure = classifyArrLogsFailure(err);
    error(failure.status, failure.message);
  } finally {
    // `client` may be unset if `getArrInstanceClient` itself threw (e.g. an SSRF-guard
    // rejection from `assertSafeArrUrl`) before ever constructing a client to close.
    client?.close();
  }
};
