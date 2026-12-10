/**
 * Base64url and JWT segment decoding helpers for OIDC.
 */

/** Encode bytes as unpadded base64url. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decode base64url (padded or unpadded) to bytes. Rejects characters outside the base64url
 * alphabet and impossible lengths instead of silently producing garbage.
 */
export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const unpadded = input.replace(/={0,2}$/, '');
  if (!/^[A-Za-z0-9_-]*$/.test(unpadded) || unpadded.length % 4 === 1) {
    throw new Error('Invalid base64url encoding');
  }
  const standard = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Decode a base64url JWT segment as UTF-8 JSON that must be a plain object. */
export function decodeJwtSegment(segment: string): Record<string, unknown> {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(base64UrlDecode(segment));
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JWT segment must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}
