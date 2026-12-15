import type { Handle } from '@sveltejs/kit/hooks';
import { currentRequestId, REQUEST_ID_HEADER, resolveRequestId, runWithRequestId } from '#logger/requestContext.ts';

/**
 * Assign every request an ID, expose it to the logger for the whole request, and return it as
 * `X-Request-Id`. Must be the first hook so rejections by later hooks are correlated too.
 *
 * SvelteKit builds redirect and 304 responses after the hooks return, without this header;
 * `server-entry.js` sets it on the socket response so production replies always carry it.
 */
export const requestIdHandle: Handle = ({ event, resolve }) => {
  // Internal `event.fetch` sub-requests belong to the request that made them.
  const parentId = event.isSubRequest ? currentRequestId() : undefined;
  const requestId = parentId ?? resolveRequestId(event.request.headers.get(REQUEST_ID_HEADER));

  return runWithRequestId(requestId, async () => {
    const response = await resolve(event);
    try {
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch {
      // Responses passed through from `fetch` have immutable headers.
      const copy = new Response(response.body, response);
      copy.headers.set(REQUEST_ID_HEADER, requestId);
      return copy;
    }
  });
};
