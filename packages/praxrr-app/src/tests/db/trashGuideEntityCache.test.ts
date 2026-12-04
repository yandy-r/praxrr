import { assertEquals, assertThrows } from '@std/assert';
import { db } from '../../lib/server/db/db.ts';
import { trashGuideEntityCacheQueries } from '../../lib/server/db/queries/trashGuideEntityCache.ts';

type Restore = () => void;

function patchTarget<T extends object, K extends keyof T>(
  target: T,
  key: K,
  replacement: T[K],
  restores: Restore[]
): void {
  const original = target[key];
  target[key] = replacement;
  restores.push(() => {
    target[key] = original;
  });
}

Deno.test('getByKey normalizes trashId lookup to lowercase', () => {
  const restores: Restore[] = [];
  let capturedParams: unknown[] = [];
  patchTarget(
    db,
    'queryFirst',
    ((_sql: string, ...params: unknown[]) => {
      capturedParams = params;
      return {
        id: 1,
        source_id: 44,
        trash_id: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        entity_type: 'custom_format',
        name: 'CF',
        json_data: '{}',
        file_path: 'custom-formats/cf.json',
        content_hash: 'hash-cf',
        fetched_at: '2026-02-27T00:00:00.000Z',
      };
    }) as typeof db.queryFirst,
    restores
  );

  try {
    const row = trashGuideEntityCacheQueries.getByKey(44, ' AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA ', 'custom_format');
    assertEquals(capturedParams, [44, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'custom_format']);
    assertEquals(row?.trashId, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  } finally {
    for (const restore of restores.reverse()) {
      restore();
    }
  }
});

Deno.test('getByKey throws for empty trashId', () => {
  assertThrows(
    () => {
      trashGuideEntityCacheQueries.getByKey(44, '   ', 'custom_format');
    },
    Error,
    'TRaSH cache trash_id must be non-empty (source=44)'
  );
});

Deno.test('getBySourceTypeAndTrashIds normalizes and deduplicates id list', () => {
  const restores: Restore[] = [];
  let capturedSql = '';
  let capturedParams: unknown[] = [];
  patchTarget(
    db,
    'query',
    ((sql: string, ...params: unknown[]) => {
      capturedSql = sql;
      capturedParams = params;
      return [
        {
          id: 1,
          source_id: 12,
          trash_id: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          entity_type: 'custom_format',
          name: 'A',
          json_data: '{}',
          file_path: 'custom-formats/a.json',
          content_hash: 'hash-a',
          fetched_at: '2026-02-27T00:00:00.000Z',
        },
        {
          id: 2,
          source_id: 12,
          trash_id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          entity_type: 'custom_format',
          name: 'B',
          json_data: '{}',
          file_path: 'custom-formats/b.json',
          content_hash: 'hash-b',
          fetched_at: '2026-02-27T00:00:00.000Z',
        },
      ];
    }) as typeof db.query,
    restores
  );

  try {
    const rows = trashGuideEntityCacheQueries.getBySourceTypeAndTrashIds(12, 'custom_format', [
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      ' bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb ',
      'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      ' ',
    ]);

    assertEquals(capturedSql.includes('trash_id IN (?, ?)'), true);
    assertEquals(capturedParams, [
      12,
      'custom_format',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    ]);
    assertEquals(
      rows.map((row) => row.trashId),
      ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb']
    );
  } finally {
    for (const restore of restores.reverse()) {
      restore();
    }
  }
});
