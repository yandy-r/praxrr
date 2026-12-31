/**
 * Central route → scope policy for API token principals.
 *
 * Fail-closed: a mutating request that matches no rule needs `admin`. Rules are anchored regexes
 * over whole path segments so a prefix can never over-match a sibling route. Session and bypass
 * principals hold every scope, so this only constrains tokens.
 *
 * Tokens are only accepted under `/api/v1/` excluding session-only routes such as
 * `/api/v1/backups/download/*` (see `authenticateApiToken` in `middleware.ts`); every other path
 * requires a session. Rules therefore only need to cover token-accessible v1 routes.
 */

import type { RequestEvent } from '@sveltejs/kit';
import { hasScope, type ApiTokenScope } from '#shared/auth/apiTokenScopes.ts';
import { logger } from '#logger/logger.ts';
import type { AuthPrincipal } from './principal.ts';

const SEGMENT = '[^/]+';

const MCP_ROUTE = /^\/api\/v1\/mcp\/?$/;

/** Long-lived SSE stream: read-only hints; any token holding `read` may subscribe. */
const EVENTS_ROUTE = /^\/api\/v1\/events\/?$/;

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * GET/HEAD routes that still need `admin`: `arr/releases` triggers a live indexer search through
 * the Arr instance, and PCD `changes`/`commits` start an uncoalesced remote Git fetch on the shared
 * clone with the stored repository credential, so they are not read-only lookups despite the safe
 * method.
 */
const ADMIN_SAFE_METHOD_ROUTES: readonly RegExp[] = [
  /^\/api\/v1\/arr\/releases\/?$/,
  new RegExp(`^/api/v1/pcd/${SEGMENT}/(?:changes|commits)/?$`),
];

/** POST routes that change Arr instances or PCD state through a reviewed apply/sync flow. */
const SYNC_APPLY_ROUTES: readonly RegExp[] = [
  new RegExp(`^/api/v1/sync/preview/${SEGMENT}/apply/?$`),
  new RegExp(`^/api/v1/trash-guide/sources/${SEGMENT}/sync/?$`),
  /^\/api\/v1\/goals\/apply\/?$/,
  new RegExp(`^/api/v1/pcd/${SEGMENT}/snapshots/${SEGMENT}/rollback/?$`),
  /^\/api\/v1\/canary\/rollouts\/?$/,
  new RegExp(`^/api/v1/canary/rollouts/${SEGMENT}/(?:proceed|abort)/?$`),
];

/**
 * Dry-run POST routes that change no Arr instance, PCD op, or setting: sync preview create and
 * drift reconcile store only an ephemeral in-memory preview; goals preview compiles into a
 * throwaway sandbox cache. Applying a reconcile preview still needs `sync:apply`. Drift
 * suppression / remediation-policy PUTs deliberately match no rule (fail-closed `admin`).
 */
const READ_POST_ROUTES: readonly RegExp[] = [
  /^\/api\/v1\/sync\/preview\/?$/,
  /^\/api\/v1\/goals\/preview\/?$/,
  new RegExp(`^/api/v1/drift/${SEGMENT}/reconcile/?$`),
];

/** Scope a token needs for this request. Fail-closed: unknown mutating routes need `admin`. */
export function requiredScopeFor(method: string, pathname: string): ApiTokenScope {
  const verb = method.toUpperCase();
  if (MCP_ROUTE.test(pathname)) return 'mcp';
  if (EVENTS_ROUTE.test(pathname) && SAFE_METHODS.includes(verb)) return 'read';
  if ((verb === 'GET' || verb === 'HEAD') && ADMIN_SAFE_METHOD_ROUTES.some((route) => route.test(pathname))) {
    return 'admin';
  }
  if (SAFE_METHODS.includes(verb)) return 'read';

  if (verb === 'POST') {
    if (SYNC_APPLY_ROUTES.some((route) => route.test(pathname))) return 'sync:apply';
    if (READ_POST_ROUTES.some((route) => route.test(pathname))) return 'read';
  }

  return 'admin';
}

/**
 * 403 response when a token principal lacks the scope this request needs, else `null`.
 * Session and bypass principals (and unauthenticated requests) always pass through.
 */
export function enforceTokenScope(
  event: Pick<RequestEvent, 'request' | 'url'>,
  principal: AuthPrincipal | null
): Response | null {
  if (principal?.kind !== 'token') return null;

  const method = event.request.method;
  const endpoint = event.url.pathname;
  const requiredScope = requiredScopeFor(method, endpoint);
  if (hasScope(principal.scopes, requiredScope)) return null;

  void logger.warn('API token lacks required scope', {
    source: 'Auth:APIKey',
    meta: { tokenName: principal.tokenName, method, endpoint, requiredScope },
  });
  return new Response(JSON.stringify({ error: 'Forbidden', requiredScope }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  });
}
