import { assertEquals, assertRejects, assertThrows } from '@std/assert';
import { parseJsonArray, toDbBoolean } from '#db/rowValues.ts';
import { parsePositiveInt, parsePositiveInteger, toPositiveInteger } from '#http/params.ts';
import { stripBrackets } from '#shared/security/ip.ts';
import { pathExists } from '#utils/pathExists.ts';

Deno.test('parsePositiveInteger accepts digits only and rejects coercion forms', () => {
  assertEquals(parsePositiveInteger('42', 'id'), { value: 42 });
  for (const raw of ['1e2', '1.0', ' 5 ', '5abc', '0', '-1', String(Number.MAX_SAFE_INTEGER + 1)]) {
    assertEquals(parsePositiveInteger(raw, 'id'), { error: 'Invalid id' }, raw);
  }
  for (const raw of [undefined, null, '']) {
    assertEquals(parsePositiveInteger(raw, 'id'), { error: 'Missing id' });
  }
});

Deno.test('parsePositiveInt falls back when absent, caps at max and throws on invalid input', () => {
  assertEquals(parsePositiveInt(null, 7, 'page'), 7);
  assertEquals(parsePositiveInt('500', 7, 'pageSize', 250), 250);
  for (const raw of ['', '0', '1e2', '1.0', '5abc']) {
    assertThrows(() => parsePositiveInt(raw, 7, 'page'), Error, 'Invalid page');
  }
});

Deno.test('toPositiveInteger accepts numbers only', () => {
  assertEquals(toPositiveInteger(3), 3);
  for (const value of ['3', 0, -1, 1.5, Number.NaN, null, undefined]) {
    assertEquals(toPositiveInteger(value), null);
  }
});

Deno.test('row value helpers encode booleans and decode JSON arrays', () => {
  assertEquals([toDbBoolean(true), toDbBoolean(false)], [1, 0]);
  assertEquals(parseJsonArray<number>('[1,2]'), [1, 2]);
  assertEquals(parseJsonArray('{"a":1}'), []);
  assertEquals(parseJsonArray('not json'), []);
});

Deno.test('stripBrackets unwraps only a fully bracketed host', () => {
  assertEquals(stripBrackets('[::1]'), '::1');
  assertEquals(stripBrackets('radarr.local'), 'radarr.local');
  assertEquals(stripBrackets('[::1'), '[::1');
});

Deno.test('pathExists follows symlinks unless told otherwise', async () => {
  const dir = await Deno.makeTempDir();
  try {
    const file = `${dir}/file`;
    const dangling = `${dir}/dangling`;
    await Deno.writeTextFile(file, '');
    await Deno.symlink(`${dir}/missing`, dangling);

    assertEquals(await pathExists(file), true);
    assertEquals(await pathExists(`${dir}/missing`), false);
    assertEquals(await pathExists(dangling), false);
    assertEquals(await pathExists(dangling, { followSymlinks: false }), true);
    await assertRejects(() => pathExists(`${file}/child`));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
