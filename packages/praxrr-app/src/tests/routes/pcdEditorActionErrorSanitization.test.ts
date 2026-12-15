/**
 * PCD editor page actions must not return raw exception or writer error text on 500: the raw
 * error is logged, the form gets a fixed message. Known 400 cases keep their message.
 */

import { assert, assertEquals } from '@std/assert';
import { internalActionFailure } from '#http/actionFailure.ts';
import { logger } from '#logger/logger.ts';
import type { LogOptions } from '#logger/types.ts';
import { QUALITY_DEFINITION_UNMAPPED_ERROR_PREFIX } from '#pcd/entities/mediaManagement/quality-definitions/create.ts';
import { failWithDomainError } from '../../routes/media-management/[databaseId]/quality-definitions/domainError.ts';

const SECRET = 'SQLITE_ERROR near "DROP": /var/lib/praxrr/secret.db';

const EDITOR_ROUTE_DIRS = [
  'custom-formats',
  'regular-expressions',
  'quality-profiles',
  'delay-profiles',
  'media-management',
  'metadata-profiles',
];

async function withCapturedErrorLogs<T>(
  run: (logged: { message: string; options?: LogOptions }[]) => Promise<T>
): Promise<T> {
  const logged: { message: string; options?: LogOptions }[] = [];
  const original = logger.error;
  logger.error = (async (message: string, options?: LogOptions) => {
    logged.push({ message, options });
  }) as typeof logger.error;
  try {
    return await run(logged);
  } finally {
    logger.error = original;
  }
}

function loggedError(logged: { options?: LogOptions }[]): unknown {
  return (logged[0]?.options?.meta as Record<string, unknown> | undefined)?.error;
}

Deno.test('internalActionFailure returns a fixed 500 message and logs the raw error', async () => {
  await withCapturedErrorLogs(async (logged) => {
    const thrown = new Error(SECRET);
    const result = await internalActionFailure(thrown, { message: 'Failed to update thing', source: 'test' });

    assertEquals(result.status, 500);
    assertEquals(result.data, { error: 'Failed to update thing' });
    assertEquals(logged.length, 1);
    assertEquals(logged[0].options?.source, 'test');
    assertEquals(loggedError(logged), thrown);
  });
});

Deno.test('internalActionFailure hides a writer result error string', async () => {
  await withCapturedErrorLogs(async (logged) => {
    const result = await internalActionFailure(`Validation failed: ${SECRET}`, {
      message: 'Failed to delete thing',
      source: 'test',
    });

    assertEquals(result.data, { error: 'Failed to delete thing' });
    assert(String(loggedError(logged)).includes(SECRET));
  });
});

Deno.test('failWithDomainError keeps known 400 messages', async () => {
  await withCapturedErrorLogs(async (logged) => {
    const message = `${QUALITY_DEFINITION_UNMAPPED_ERROR_PREFIX} Bluray-9000p`;
    const result = await failWithDomainError(new Error(message), 'Failed to create', 'test');

    assertEquals(result.status, 400);
    assertEquals(result.data.error, message);
    assertEquals((result.data as { code?: string }).code, 'quality_definitions_unmapped');
    assertEquals(logged.length, 0);
  });
});

Deno.test('failWithDomainError returns the fallback, not the raw message, on 500', async () => {
  await withCapturedErrorLogs(async (logged) => {
    const result = await failWithDomainError(new Error(SECRET), 'Failed to create', 'test');

    assertEquals(result.status, 500);
    assertEquals(result.data, { error: 'Failed to create' });
    assertEquals(logged.length, 1);
  });
});

Deno.test('PCD editor routes only return fixed messages on 500', async () => {
  const routesRoot = new URL('../../routes/', import.meta.url);
  const offenders: string[] = [];

  async function scan(dir: URL, relative: string): Promise<void> {
    for await (const entry of Deno.readDir(dir)) {
      const childRelative = `${relative}/${entry.name}`;
      if (entry.isDirectory) {
        await scan(new URL(`${encodeURIComponent(entry.name)}/`, dir), childRelative);
      } else if (entry.name.endsWith('.ts')) {
        const source = await Deno.readTextFile(new URL(encodeURIComponent(entry.name), dir));
        for (const match of source.matchAll(/fail\(\s*500\s*,([^)]*)\)/g)) {
          if (!/^\s*\{\s*error:\s*'[^']*'\s*\}\s*$/.test(match[1])) {
            offenders.push(`${childRelative}: ${match[0].replace(/\s+/g, ' ')}`);
          }
        }
      }
    }
  }

  for (const dir of EDITOR_ROUTE_DIRS) {
    await scan(new URL(`${dir}/`, routesRoot), dir);
  }

  assertEquals(offenders, [], 'Use internalActionFailure for 500s that would carry dynamic error text');
});
