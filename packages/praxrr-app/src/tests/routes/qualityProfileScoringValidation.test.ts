/**
 * YAN-495: the scoring action must validate score fields as entered, not coerce 0/empty/garbage
 * into defaults (`|| 1` turned an increment of 0 into 1 and reported success).
 */
import { assertEquals } from '@std/assert';
import { pcdManager } from '#pcd/index.ts';
import { actions } from '../../routes/quality-profiles/[databaseId]/[id]/scoring/+page.server.ts';

type ActionResult = { status?: number; data?: { error?: string } };

/** Cache stub: the profile lookup finds nothing, so a request that passes validation ends in 404. */
const cacheStub = {
  kb: {
    selectFrom: () => ({
      select: () => ({ where: () => ({ executeTakeFirst: () => Promise.resolve(undefined) }) }),
    }),
  },
};

async function submit(fields: Record<string, string>): Promise<ActionResult> {
  const original = pcdManager.getCache;
  pcdManager.getCache = (() => cacheStub) as unknown as typeof pcdManager.getCache;
  try {
    const body = new FormData();
    body.set('layer', 'user');
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const request = new Request('http://localhost/quality-profiles/1/2/scoring?/update', { method: 'POST', body });
    const event = { request, params: { databaseId: '1', id: '2' } } as unknown as Parameters<typeof actions.update>[0];
    return (await actions.update(event)) as ActionResult;
  } finally {
    pcdManager.getCache = original;
  }
}

const valid = { minimumScore: '0', upgradeUntilScore: '100', upgradeScoreIncrement: '1' };

Deno.test('upgrade score increment of 0 is rejected, not saved as 1', async () => {
  const result = await submit({ ...valid, upgradeScoreIncrement: '0' });
  assertEquals(result.status, 400);
  assertEquals(result.data?.error, 'Upgrade score increment must be at least 1');
});

for (const raw of ['', 'abc', '1.5', '-3']) {
  Deno.test(`upgrade score increment ${JSON.stringify(raw)} is rejected`, async () => {
    const result = await submit({ ...valid, upgradeScoreIncrement: raw });
    assertEquals(result.status, 400);
  });
}

for (const field of ['minimumScore', 'upgradeUntilScore'] as const) {
  for (const raw of ['', 'abc', '2.5']) {
    Deno.test(`${field} ${JSON.stringify(raw)} is rejected instead of coerced to 0`, async () => {
      const result = await submit({ ...valid, [field]: raw });
      assertEquals(result.status, 400);
    });
  }

  Deno.test(`${field} missing is rejected`, async () => {
    const fields: Record<string, string> = { ...valid };
    delete fields[field];
    const result = await submit(fields);
    assertEquals(result.status, 400);
  });
}

Deno.test('valid scores (including negative minimum and zero) pass validation', async () => {
  const result = await submit({ minimumScore: '-50', upgradeUntilScore: '0', upgradeScoreIncrement: ' 5 ' });
  // Validation passed; the stubbed profile lookup is what stops the request.
  assertEquals(result.status, 404);
});
