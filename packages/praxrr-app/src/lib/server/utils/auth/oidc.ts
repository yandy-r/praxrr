/**
 * OIDC (OpenID Connect) utilities
 * Handles discovery, PKCE/nonce helpers, token exchange, and ID token verification
 *
 * ID tokens are verified against the provider's JWKS (WebCrypto, algorithm allowlist) before any
 * claim is trusted. No external dependencies - just native fetch and crypto.
 */

import { base64UrlEncode, decodeJwtSegment } from './oidcBase64Url.ts';
import { OIDC_FETCH_TIMEOUT_MS } from './oidcDiscovery.ts';

export { base64UrlDecode, base64UrlEncode } from './oidcBase64Url.ts';
export {
  clearDiscoveryCache,
  getDiscoveryDocument,
  getLastDiscoveryEndpoints,
  type DiscoveryDocument,
  type OidcDiscoveryEndpoints,
} from './oidcDiscovery.ts';
export { clearJwksCache, verifyIdTokenSignature } from './oidcJwks.ts';

export interface TokenResponse {
  access_token: string;
  id_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
}

export interface IdTokenClaims {
  sub: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  /** Some providers send a string; only `true` / `'true'` count as verified. */
  email_verified?: boolean | string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  /** Any other claim the provider includes (groups, roles, …). */
  [claim: string]: unknown;
}

/**
 * Generate a random state token for CSRF protection
 */
export function generateState(): string {
  return crypto.randomUUID();
}

/** Generate a PKCE code verifier (RFC 7636): 32 random bytes as 43-char base64url. */
export function generateCodeVerifier(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

/** PKCE S256 code challenge: BASE64URL(SHA256(ASCII(verifier))). */
export async function codeChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Generate a random nonce binding the ID token to this login attempt. */
export function generateNonce(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Build the authorization URL
 */
export function buildAuthorizationUrl(
  authorizationEndpoint: string,
  opts: {
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    codeChallenge: string;
    scope?: string;
  }
): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: opts.scope || 'openid email profile',
    state: opts.state,
    nonce: opts.nonce,
    code_challenge: opts.codeChallenge,
    code_challenge_method: 'S256',
  });

  return `${authorizationEndpoint}?${params.toString()}`;
}

/**
 * Exchange authorization code for tokens
 */
export async function exchangeCode(
  tokenEndpoint: string,
  code: string,
  opts: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    codeVerifier: string;
  }
): Promise<TokenResponse> {
  const response = await fetch(tokenEndpoint, {
    signal: AbortSignal.timeout(OIDC_FETCH_TIMEOUT_MS),
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      redirect_uri: opts.redirectUri,
      code_verifier: opts.codeVerifier,
    }),
  });

  if (response.status >= 300 && response.status < 400) {
    throw new Error(`Token exchange failed: ${response.status} - redirects are not followed`);
  }
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token exchange failed: ${response.status} - ${error}`);
  }

  const data = await response.json();

  if (data.error) {
    throw new Error(`Token exchange error: ${data.error}`);
  }

  return data as TokenResponse;
}

/**
 * Decode a JWT payload and extract claims. This performs NO signature check; call
 * `verifyIdTokenSignature` first.
 */
export function decodeIdToken(idToken: string): IdTokenClaims {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT format');
  }

  return decodeJwtSegment(parts[1]) as IdTokenClaims;
}

/**
 * Verify basic claims on the ID token
 */
export function verifyIdToken(
  claims: IdTokenClaims,
  opts: {
    clientId: string;
    issuer: string;
  }
): void {
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
    throw new Error('ID token must contain a non-empty subject');
  }
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) {
    throw new Error('ID token must contain a numeric expiration');
  }
  if (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat)) {
    throw new Error('ID token must contain a numeric iat claim');
  }

  // Verify issuer
  if (claims.iss !== opts.issuer) {
    throw new Error(`Invalid issuer: expected ${opts.issuer}, got ${claims.iss}`);
  }

  // Verify audience and, when present, the authorized party (OIDC Core 3.1.3.7).
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(opts.clientId)) {
    throw new Error(`Invalid audience: token not issued for ${opts.clientId}`);
  }
  const azp = claims.azp;
  if (azp !== undefined && azp !== opts.clientId) {
    throw new Error('Invalid azp: token authorized party does not match the client');
  }
  if (audiences.length > 1 && azp !== opts.clientId) {
    throw new Error('Invalid azp: multi-audience token must carry an azp matching the client');
  }

  // Verify expiration and that the token was not issued far in the future.
  const now = Math.floor(Date.now() / 1000);
  if (claims.exp < now) {
    throw new Error('ID token has expired');
  }
  if (claims.iat > now + 300) {
    throw new Error('ID token iat is in the future');
  }
}

/**
 * Require the ID token's `nonce` claim to equal the nonce stored for this login attempt.
 */
export function verifyIdTokenNonce(claims: IdTokenClaims, expectedNonce: string): void {
  const nonce = claims.nonce;
  if (typeof nonce !== 'string' || nonce.length === 0) {
    throw new Error('ID token is missing the nonce claim');
  }
  const a = new TextEncoder().encode(nonce);
  const b = new TextEncoder().encode(expectedNonce);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ (b[i] ?? 0);
  }
  if (diff !== 0) {
    throw new Error('ID token nonce does not match');
  }
}
