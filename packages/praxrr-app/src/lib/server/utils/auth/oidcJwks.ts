/**
 * OIDC ID token signature verification against the provider's JWKS (WebCrypto, algorithm allowlist).
 */

import { isSecureOidcEndpoint } from '#shared/security/oidcEndpoint.ts';
import { base64UrlDecode, decodeJwtSegment } from './oidcBase64Url.ts';
import { OIDC_FETCH_TIMEOUT_MS } from './oidcDiscovery.ts';

/** How long a fetched JWKS is reused. */
const JWKS_TTL_MS = 60 * 60 * 1000;
/** Minimum spacing between forced JWKS refreshes (unknown `kid`) per `jwks_uri`. */
const JWKS_FORCED_REFRESH_INTERVAL_MS = 60 * 1000;

interface JwkEntry {
  kty?: string;
  kid?: string;
  use?: string;
  alg?: string;
  crv?: string;
  n?: string;
  e?: string;
  x?: string;
  y?: string;
}

interface JwksCacheEntry {
  keys: JwkEntry[];
  expires: number;
  lastForcedRefresh: number;
}

const jwksCache = new Map<string, JwksCacheEntry>();

interface AlgorithmSpec {
  kty: 'RSA' | 'EC' | 'OKP';
  crv?: string;
  importParams: AlgorithmIdentifier | RsaHashedImportParams | EcKeyImportParams;
  verifyParams: AlgorithmIdentifier | RsaPssParams | EcdsaParams;
}

/** Allowlist of accepted JWS algorithms. Anything absent (`none`, `HS*`, …) is rejected. */
const ALGORITHMS: Record<string, AlgorithmSpec> = {
  RS256: {
    kty: 'RSA',
    importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    verifyParams: { name: 'RSASSA-PKCS1-v1_5' },
  },
  RS384: {
    kty: 'RSA',
    importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' },
    verifyParams: { name: 'RSASSA-PKCS1-v1_5' },
  },
  RS512: {
    kty: 'RSA',
    importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
    verifyParams: { name: 'RSASSA-PKCS1-v1_5' },
  },
  PS256: {
    kty: 'RSA',
    importParams: { name: 'RSA-PSS', hash: 'SHA-256' },
    verifyParams: { name: 'RSA-PSS', saltLength: 32 },
  },
  PS384: {
    kty: 'RSA',
    importParams: { name: 'RSA-PSS', hash: 'SHA-384' },
    verifyParams: { name: 'RSA-PSS', saltLength: 48 },
  },
  PS512: {
    kty: 'RSA',
    importParams: { name: 'RSA-PSS', hash: 'SHA-512' },
    verifyParams: { name: 'RSA-PSS', saltLength: 64 },
  },
  ES256: {
    kty: 'EC',
    crv: 'P-256',
    importParams: { name: 'ECDSA', namedCurve: 'P-256' },
    verifyParams: { name: 'ECDSA', hash: 'SHA-256' },
  },
  ES384: {
    kty: 'EC',
    crv: 'P-384',
    importParams: { name: 'ECDSA', namedCurve: 'P-384' },
    verifyParams: { name: 'ECDSA', hash: 'SHA-384' },
  },
  ES512: {
    kty: 'EC',
    crv: 'P-521',
    importParams: { name: 'ECDSA', namedCurve: 'P-521' },
    verifyParams: { name: 'ECDSA', hash: 'SHA-512' },
  },
  EdDSA: {
    kty: 'OKP',
    crv: 'Ed25519',
    importParams: { name: 'Ed25519' },
    verifyParams: { name: 'Ed25519' },
  },
};

async function fetchJwks(jwksUri: string): Promise<JwkEntry[]> {
  if (!isSecureOidcEndpoint(jwksUri)) {
    throw new Error('OIDC jwks_uri must use https (http is only allowed for loopback hosts)');
  }
  const response = await fetch(jwksUri, { redirect: 'manual', signal: AbortSignal.timeout(OIDC_FETCH_TIMEOUT_MS) });
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`Failed to fetch OIDC JWKS: ${response.status} (redirects are not followed)`);
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch OIDC JWKS: ${response.status}`);
  }
  const body = (await response.json()) as { keys?: unknown };
  if (!body || !Array.isArray(body.keys)) {
    throw new Error('Invalid JWKS document');
  }
  return body.keys.filter((key): key is JwkEntry => key !== null && typeof key === 'object');
}

/** Keys from `keys` that may verify a token with this header `alg` / `kid`. */
function candidateKeys(keys: JwkEntry[], alg: string, spec: AlgorithmSpec, kid: string | undefined): JwkEntry[] {
  return keys.filter((key) => {
    if (key.kty !== spec.kty) return false;
    if (spec.crv && key.crv !== spec.crv) return false;
    if (key.use !== undefined && key.use !== 'sig') return false;
    if (key.alg !== undefined && key.alg !== alg) return false;
    if (kid !== undefined && key.kid !== kid) return false;
    return true;
  });
}

/**
 * Find signing-key candidates for a token, using the cached JWKS. An unknown `kid` (or no
 * matching key) triggers at most one refetch, and forced refetches are spaced per `jwks_uri` so
 * token-supplied `kid` values cannot be used to hammer the provider.
 */
async function resolveSigningKeys(
  jwksUri: string,
  alg: string,
  spec: AlgorithmSpec,
  kid: string | undefined
): Promise<JwkEntry[]> {
  const now = Date.now();
  let entry = jwksCache.get(jwksUri);
  let freshlyFetched = false;

  if (!entry || now >= entry.expires) {
    entry = {
      keys: await fetchJwks(jwksUri),
      expires: now + JWKS_TTL_MS,
      lastForcedRefresh: entry?.lastForcedRefresh ?? 0,
    };
    jwksCache.set(jwksUri, entry);
    freshlyFetched = true;
  }

  let candidates = candidateKeys(entry.keys, alg, spec, kid);
  if (candidates.length > 0 || freshlyFetched) {
    return candidates;
  }

  if (now - entry.lastForcedRefresh < JWKS_FORCED_REFRESH_INTERVAL_MS && entry.lastForcedRefresh !== 0) {
    return candidates;
  }

  // Count the attempt before fetching so a failing provider stays rate limited too.
  entry.lastForcedRefresh = now;
  const refreshed: JwksCacheEntry = {
    keys: await fetchJwks(jwksUri),
    expires: now + JWKS_TTL_MS,
    lastForcedRefresh: now,
  };
  jwksCache.set(jwksUri, refreshed);
  candidates = candidateKeys(refreshed.keys, alg, spec, kid);
  return candidates;
}

/** Import only the public members of a JWK for verification. */
function importPublicKey(jwk: JwkEntry, spec: AlgorithmSpec): Promise<CryptoKey> {
  const publicJwk: JsonWebKey =
    spec.kty === 'RSA'
      ? { kty: 'RSA', n: jwk.n, e: jwk.e }
      : spec.kty === 'EC'
        ? { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y }
        : { kty: 'OKP', crv: jwk.crv, x: jwk.x };
  return crypto.subtle.importKey('jwk', publicJwk, spec.importParams, false, ['verify']);
}

/**
 * Verify the ID token's JWS signature against the provider's `jwks_uri`.
 * Only allowlisted asymmetric algorithms are accepted; the key is chosen by `kid` and key type,
 * never by anything that would let the token pick a symmetric or absent algorithm.
 * Throws on any failure.
 */
export async function verifyIdTokenSignature(idToken: string, jwksUri: string): Promise<void> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT format');
  }

  const header = decodeJwtSegment(parts[0]);
  const alg = header.alg;
  if (typeof alg !== 'string' || !Object.hasOwn(ALGORITHMS, alg)) {
    throw new Error(`Unsupported ID token signing algorithm: ${typeof alg === 'string' ? alg : 'missing'}`);
  }
  const kid = header.kid;
  if (kid !== undefined && typeof kid !== 'string') {
    throw new Error('Invalid ID token key id');
  }

  const spec = ALGORITHMS[alg];
  const signature = base64UrlDecode(parts[2]);
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);

  const candidates = await resolveSigningKeys(jwksUri, alg, spec, kid);
  if (candidates.length === 0) {
    throw new Error('No matching signing key found in JWKS');
  }

  for (const jwk of candidates) {
    let key: CryptoKey;
    try {
      key = await importPublicKey(jwk, spec);
    } catch {
      continue;
    }
    if (await crypto.subtle.verify(spec.verifyParams, key, signature, signedData)) {
      return;
    }
  }

  throw new Error('ID token signature verification failed');
}

/**
 * Clear the cached JWKS documents (and their refresh rate-limit state)
 */
export function clearJwksCache(): void {
  jwksCache.clear();
}
