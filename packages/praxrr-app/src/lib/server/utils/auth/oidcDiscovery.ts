/**
 * OIDC discovery: fetches, validates, and caches the provider's discovery document.
 */

import { isSecureOidcEndpoint } from '#shared/security/oidcEndpoint.ts';

export interface DiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

// Cache discovery document (doesn't change often)
const DISCOVERY_TTL_MS = 60 * 60 * 1000;
let cachedDiscovery: {
  url: string;
  doc: DiscoveryDocument;
  expires: number;
} | null = null;

/** Endpoints from a parsed discovery document, with the discovery URL they were fetched from. */
export interface OidcDiscoveryEndpoints {
  url: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
}

/** Endpoints from the most recently parsed discovery document, recorded before transport checks run. */
let lastDiscoveryEndpoints: OidcDiscoveryEndpoints | null = null;

/** Upper bound for each outbound OIDC request (discovery, token exchange, JWKS). */
export const OIDC_FETCH_TIMEOUT_MS = 10_000;

/**
 * Fetch and cache OIDC discovery document.
 *
 * The discovery URL, the authorization endpoint, the token endpoint, and the JWKS URI must all be
 * `https:` (loopback `http:` excepted): the client secret, authorization code, and signing keys
 * travel over them.
 */
export async function getDiscoveryDocument(url: string): Promise<DiscoveryDocument> {
  if (cachedDiscovery && cachedDiscovery.url === url && Date.now() < cachedDiscovery.expires) {
    return cachedDiscovery.doc;
  }

  if (!isSecureOidcEndpoint(url)) {
    throw new Error('OIDC discovery URL must use https (http is only allowed for loopback hosts)');
  }

  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(OIDC_FETCH_TIMEOUT_MS) });
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`Failed to fetch OIDC discovery: ${response.status} (redirects are not followed)`);
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch OIDC discovery: ${response.status}`);
  }

  const doc = (await response.json()) as DiscoveryDocument;

  if (!doc || typeof doc !== 'object') {
    throw new Error('Invalid OIDC discovery document');
  }
  if (typeof doc.issuer !== 'string' || doc.issuer.length === 0) {
    throw new Error('Invalid OIDC discovery document: missing issuer');
  }
  if (typeof doc.authorization_endpoint !== 'string' || doc.authorization_endpoint.length === 0) {
    throw new Error('Invalid OIDC discovery document: missing authorization_endpoint');
  }
  if (!doc.token_endpoint) {
    throw new Error('Invalid OIDC discovery document');
  }
  if (typeof doc.jwks_uri !== 'string' || doc.jwks_uri.length === 0) {
    throw new Error('Invalid OIDC discovery document: missing jwks_uri');
  }
  lastDiscoveryEndpoints = {
    url,
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
    jwksUri: doc.jwks_uri,
  };
  if (!isSecureOidcEndpoint(doc.authorization_endpoint)) {
    throw new Error('OIDC authorization endpoint must use https (http is only allowed for loopback hosts)');
  }
  if (!isSecureOidcEndpoint(doc.token_endpoint)) {
    throw new Error('OIDC token endpoint must use https (http is only allowed for loopback hosts)');
  }
  if (!isSecureOidcEndpoint(doc.jwks_uri)) {
    throw new Error('OIDC jwks_uri must use https (http is only allowed for loopback hosts)');
  }

  cachedDiscovery = {
    url,
    doc,
    expires: Date.now() + DISCOVERY_TTL_MS,
  };

  return doc;
}

/**
 * Endpoints from the most recently parsed discovery document, or null when none has been parsed
 * since the cache was cleared. Recorded before the transport checks run, so endpoints from a
 * document that was then refused are still available for reporting.
 */
export function getLastDiscoveryEndpoints(): OidcDiscoveryEndpoints | null {
  return lastDiscoveryEndpoints;
}

/**
 * Clear the cached discovery document
 */
export function clearDiscoveryCache(): void {
  cachedDiscovery = null;
  lastDiscoveryEndpoints = null;
}
