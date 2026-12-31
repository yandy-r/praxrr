import { json, type RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { getCachedAvatar } from '#lib/server/utils/github/cache.ts';

type ErrorResponse = components['schemas']['ErrorResponse'];

const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9_-]{1,39}$/;
const ALLOWED_AVATAR_CONTENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

async function hashBytes(bytes: Uint8Array): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fail(status: number, error: string): Response {
  return json({ error } satisfies ErrorResponse, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * GET /api/v1/github/avatar/{owner}
 *
 * Return a cached GitHub avatar for an owner.
 * Supports conditional requests via `If-None-Match` using an ETag of the cached content.
 */
export const GET: RequestHandler<{ owner: string }> = async ({ params, request, fetch }) => {
  const { owner } = params;

  if (!owner) {
    return fail(400, 'Missing owner parameter');
  }
  if (!GITHUB_OWNER_PATTERN.test(owner)) {
    return fail(400, 'Invalid owner parameter');
  }

  const dataUrl = await getCachedAvatar(owner, fetch);

  if (!dataUrl) {
    return fail(404, 'Avatar not found');
  }

  // Parse the data URL to extract content type and base64 data
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return fail(500, 'Invalid cached avatar data');
  }

  const contentType = match[1].trim().toLowerCase();
  const base64Data = match[2];
  if (!ALLOWED_AVATAR_CONTENT_TYPES.has(contentType)) {
    return fail(500, 'Invalid cached avatar data');
  }

  let binaryString: string;
  try {
    binaryString = atob(base64Data);
  } catch {
    return fail(500, 'Invalid cached avatar data');
  }
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const etag = `"${await hashBytes(bytes)}"`;
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        'Cache-Control': 'private, max-age=0, must-revalidate',
        ETag: etag,
      },
    });
  }

  return new Response(bytes, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      ETag: etag,
    },
  });
};
