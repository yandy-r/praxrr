/**
 * Runtime, proxy-aware CSRF origin gate.
 *
 * SvelteKit's built-in `csrf.trustedOrigins` is a build-time constant baked into the generated
 * server bundle, so it cannot read runtime env vars. Before the runtime gate, `trustedOrigins: ['*']`
 * disabled SvelteKit's check with nothing in its place, letting cross-site form/`text/plain`
 * requests (including `text/plain` bodies containing JSON) reach every form action and
 * `+server.ts` handler.
 *
 * This module replaces that check at runtime in `hooks.server.ts` (SvelteKit's own check stays
 * compiled out via `csrf.trustedOrigins: ['*']` in `vite.config.ts`, so this hook is the single
 * source of truth):
 *
 * - EVERY mutating request (POST/PUT/PATCH/DELETE) is rejected with 403 when the `Origin` header
 *   is present and does not match an expected origin, regardless of `Content-Type`. Handlers call
 *   `request.json()` without validating `Content-Type`, and a browser can send a cross-site
 *   no-cors `fetch` with no/`text/plain`/blob body (no preflight, cookies attached), so gating on
 *   content type would leave a bypass.
 * - Requests without an `Origin` header (curl, API keys, server-to-server, native apps) pass; the
 *   auth middleware remains the gate for them. This mirrors the existing MCP and plugin endpoint
 *   checks.
 * - Expected origins = the listener origin (`url.origin`) + the public origin derived from
 *   `X-Forwarded-Proto`/`X-Forwarded-Host` (honored ONLY when the direct socket peer is a
 *   `TRUSTED_PROXY`-allowlisted reverse proxy, same contract as `getClientIp`) + the explicit
 *   `PRAXRR_TRUSTED_ORIGINS` allowlist.
 *
 * OPERATOR CONTRACT: a trusted proxy MUST overwrite (not append to) `X-Forwarded-Proto` and
 * `X-Forwarded-Host`; the first token is used, so an appended client-supplied value would win.
 */

import type { Handle } from '@sveltejs/kit/hooks';
import { config } from '#config';
import { logger } from '#logger/logger.ts';
import { firstForwardedValue } from '#http/forwardedHeader.ts';
import { isTrustedProxyPeer, normalizeOrigin, type TrustedProxyConfig } from '#shared/security/index.ts';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface ExpectedOriginsInput {
  /** Listener origin of the request URL (`event.url.origin`). */
  urlOrigin: string;
  /** First token of `X-Forwarded-Proto`, if any. */
  forwardedProto: string | null;
  /** First token of `X-Forwarded-Host`, if any. */
  forwardedHost: string | null;
  /** Whether the direct socket peer is a `TRUSTED_PROXY`-allowlisted reverse proxy. */
  peerIsTrustedProxy: boolean;
  /** Explicit `PRAXRR_TRUSTED_ORIGINS` allowlist (already normalized). */
  trustedOrigins: readonly string[];
}

/**
 * Origins whose requests are accepted. The listener origin is always trusted. Forwarded
 * proto/host are honored ONLY from a trusted proxy peer, and only when they form a sane origin
 * (fail-closed: malformed forwarded headers shrink the trusted set rather than widening it).
 */
export function resolveExpectedOrigins(input: ExpectedOriginsInput): string[] {
  const origins: string[] = [input.urlOrigin];
  if (input.peerIsTrustedProxy && input.forwardedProto && input.forwardedHost) {
    const proto = input.forwardedProto.toLowerCase();
    if (proto === 'http' || proto === 'https') {
      const origin = normalizeOrigin(`${proto}://${input.forwardedHost}`);
      if (origin && !origins.includes(origin)) origins.push(origin);
    }
  }
  for (const origin of input.trustedOrigins) {
    if (!origins.includes(origin)) origins.push(origin);
  }
  return origins;
}

export interface CrossOriginMutationInput {
  method: string;
  origin: string | null;
  expectedOrigins: readonly string[];
}

/**
 * True when the request is a mutating cross-origin request that must be rejected with 403.
 * Absent `Origin` (non-browser clients) passes — authentication gates those requests, and a
 * cross-site browser always attaches `Origin` to a mutating navigation/fetch.
 */
export function isCrossOriginMutation(input: CrossOriginMutationInput): boolean {
  if (!MUTATING_METHODS.has(input.method.toUpperCase())) return false;
  if (input.origin === null) return false;
  // Duplicate Origin headers join into a comma list; a browser never sends that, so reject it.
  if (input.origin.includes(',')) return true;
  const origin = normalizeOrigin(input.origin);
  // A present-but-unparseable Origin (including the literal `null` sent for sandboxed contexts)
  // never matches: it cannot be proven same-site, so the request is rejected.
  if (origin === null) return true;
  return !input.expectedOrigins.includes(origin);
}

export interface ProxyOriginHintInput {
  /** Raw `Origin` header of the rejected request. */
  origin: string | null;
  /** Listener origin of the request URL (`event.url.origin`). */
  urlOrigin: string;
  /** First token of `X-Forwarded-Host`, if any (untrusted: used only to word the hint). */
  forwardedHost: string | null;
}

/**
 * Operator hint for a rejected mutation whose `Origin` names the host Praxrr is being reached on,
 * which is almost always a reverse proxy (TLS termination, forward-auth) whose public origin is not
 * configured. Diagnostic only: it never affects the accept/reject decision. Returns null when the
 * origin is unrelated to the request host.
 */
export function proxyOriginHint(input: ProxyOriginHintInput): string | null {
  if (input.origin === null) return null;
  const origin = normalizeOrigin(input.origin);
  if (origin === null) return null;
  const originHost = new URL(origin).host;
  const requestHosts = [new URL(input.urlOrigin).host];
  if (input.forwardedHost) requestHosts.push(input.forwardedHost.toLowerCase());
  if (!requestHosts.includes(originHost)) return null;
  return (
    `Origin ${origin} matches the requested host, so Praxrr is probably behind a reverse proxy whose ` +
    `public origin is not configured. Set PRAXRR_TRUSTED_ORIGINS=${origin}, or set TRUSTED_PROXY to the ` +
    `proxy address so its X-Forwarded-Proto/X-Forwarded-Host are honored.`
  );
}

/** Read the direct socket peer without letting prerender-time throws deny trust by accident. */
function safeClientAddress(event: { getClientAddress: () => string }): string {
  try {
    return event.getClientAddress();
  } catch {
    return 'unknown';
  }
}

/** Build the expected-origins set for an incoming request from live config + request headers. */
export function expectedOriginsForEvent(
  event: {
    url: URL;
    request: Request;
    getClientAddress: () => string;
  },
  trustedProxy: TrustedProxyConfig = config.trustedProxy,
  trustedOrigins: readonly string[] = config.trustedOrigins
): string[] {
  return resolveExpectedOrigins({
    urlOrigin: event.url.origin,
    forwardedProto: firstForwardedValue(event.request.headers.get('x-forwarded-proto')),
    forwardedHost: firstForwardedValue(event.request.headers.get('x-forwarded-host')),
    peerIsTrustedProxy: isTrustedProxyPeer(safeClientAddress(event), trustedProxy),
    trustedOrigins,
  });
}

/**
 * CSRF guard hook. Sequenced BEFORE the auth handler so cross-origin mutations are rejected
 * regardless of auth state (they must not reach `needsSetup` flows, login actions, or API
 * endpoints). Requests without `Origin` continue to the auth middleware as before.
 */
export const csrfGuard: Handle = async ({ event, resolve }) => {
  const expectedOrigins = expectedOriginsForEvent(event);
  if (
    isCrossOriginMutation({
      method: event.request.method,
      origin: event.request.headers.get('origin'),
      expectedOrigins,
    })
  ) {
    void logger.warn('Rejected cross-origin mutation', {
      source: 'CSRF',
      meta: {
        method: event.request.method,
        path: event.url.pathname,
        origin: event.request.headers.get('origin')?.slice(0, 200),
        ip: safeClientAddress(event),
        hint: proxyOriginHint({
          origin: event.request.headers.get('origin'),
          urlOrigin: event.url.origin,
          forwardedHost: firstForwardedValue(event.request.headers.get('x-forwarded-host')),
        }),
      },
    });
    const message = `Cross-site ${event.request.method.toUpperCase()} submissions are forbidden`;
    if (event.url.pathname.startsWith('/api') || event.request.headers.get('accept') === 'application/json') {
      return new Response(JSON.stringify({ error: message }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(message, { status: 403 });
  }
  return resolve(event);
};
