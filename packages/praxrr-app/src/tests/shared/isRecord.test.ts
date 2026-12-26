import { assertEquals } from '@std/assert';
import { isPlainObject, isRecord } from '#shared/utils/isRecord.ts';

const NON_RECORDS: readonly unknown[] = [null, undefined, 'text', 1, true, () => {}, [], [{}]];
const PLAIN_OBJECTS: readonly unknown[] = [{}, { a: 1 }, Object.create(null), JSON.parse('{"a":1}')];
const CLASS_INSTANCES: readonly unknown[] = [new Date(), new Map(), new Set(), /x/, new (class Foo {})()];

Deno.test('isRecord accepts any non-array object', () => {
  for (const value of [...PLAIN_OBJECTS, ...CLASS_INSTANCES]) assertEquals(isRecord(value), true);
  for (const value of NON_RECORDS) assertEquals(isRecord(value), false);
});

Deno.test('isPlainObject rejects class instances that isRecord accepts', () => {
  for (const value of PLAIN_OBJECTS) assertEquals(isPlainObject(value), true);
  for (const value of [...NON_RECORDS, ...CLASS_INSTANCES]) assertEquals(isPlainObject(value), false);
});
