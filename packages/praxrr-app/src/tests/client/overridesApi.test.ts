import { assertEquals } from '@std/assert';
import { revertOverrides } from '#lib/client/overrides/api.ts';
import type { RevertTarget } from '#ui/overrides/overrideTarget.ts';

const NAMING: RevertTarget = {
  entity: { entityType: 'naming', arrType: 'sonarr', name: 'A/B name', kind: 'modified' },
  opIds: null,
  cascadeGroup: false,
};

async function revertWith(target: RevertTarget, status: number, body: BodyInit) {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response(body, { status }));
  }) as typeof globalThis.fetch;
  try {
    return { outcome: await revertOverrides(7, target), calls };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test('revertOverrides targets the exact name and Arr, and omits opIds for a full revert', async () => {
  const { outcome, calls } = await revertWith(NAMING, 200, JSON.stringify({ revertedOpIds: [1] }));
  assertEquals(outcome.type, 'reverted');
  assertEquals(calls, [
    { url: '/api/v1/pcd/7/overrides/naming/A%2FB%20name/revert?arrType=sonarr', body: { cascadeGroup: false } },
  ]);
});

Deno.test('revertOverrides sends selected ops and no arrType for arr-agnostic entities', async () => {
  const target: RevertTarget = {
    entity: { entityType: 'customFormat', arrType: null, name: 'CF', kind: 'modified' },
    opIds: [3, 4],
    cascadeGroup: true,
  };
  const { calls } = await revertWith(target, 200, JSON.stringify({ revertedOpIds: [3, 4] }));
  assertEquals(calls, [
    { url: '/api/v1/pcd/7/overrides/customFormat/CF/revert', body: { cascadeGroup: true, opIds: [3, 4] } },
  ]);
});

Deno.test('revertOverrides turns a group dependency into a follow-up confirmation', async () => {
  const entities = [{ entityType: 'qualityProfile', arrType: null, name: 'QP' }];
  const { outcome } = await revertWith(
    NAMING,
    409,
    JSON.stringify({ error: 'Saved together', reason: 'group_dependency', entities })
  );
  assertEquals(outcome, { type: 'group', entities, message: 'Saved together' } as typeof outcome);
});

Deno.test('revertOverrides reports other 409 reasons as one readable message', async () => {
  const { outcome } = await revertWith(
    NAMING,
    409,
    JSON.stringify({ error: 'Other local operations depend on it', reason: 'dependent_ops', blockingOpIds: [8, 9] })
  );
  assertEquals(outcome, {
    type: 'rejected',
    status: 409,
    message: 'Other local operations depend on it. Blocking operation IDs: 8, 9.',
  });
});

Deno.test('revertOverrides falls back to the HTTP status when the error body is not JSON', async () => {
  const { outcome } = await revertWith(NAMING, 502, '<html>');
  assertEquals(outcome, { type: 'rejected', status: 502, message: 'Failed to revert (HTTP 502).' });
});
