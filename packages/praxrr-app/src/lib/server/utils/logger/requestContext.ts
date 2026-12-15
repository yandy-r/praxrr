/**
 * Request correlation: carries the current HTTP request's ID through async work so every log
 * line written on its behalf (route code, Arr calls, jobs it queued) can be tied back to it.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { uuid } from '#shared/utils/uuid.ts';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Incoming IDs are client-controlled and end up in logs and a response header, so only short,
 * plain identifiers are reused (UUIDs, nginx `$request_id`, trace IDs). Keep in sync with
 * `server-entry.js`, which is not bundled and cannot import this module.
 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const requestIdStorage = new AsyncLocalStorage<string | undefined>();

/** Reuse a well-formed incoming `X-Request-Id`; otherwise generate a new one. */
export function resolveRequestId(incoming: string | null | undefined): string {
  return incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : uuid();
}

/** Run `fn` under `requestId`; `undefined` leaves any surrounding request context. */
export function runWithRequestId<T>(requestId: string | undefined, fn: () => T): T {
  return requestIdStorage.run(requestId, fn);
}

/** ID of the request the current code runs for, or undefined outside any request. */
export function currentRequestId(): string | undefined {
  return requestIdStorage.getStore();
}
