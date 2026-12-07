import { assertEquals } from '@std/assert';
import {
  clampToBounds,
  isPartialNumberInput,
  isWithinBounds,
  resolveBlurValue,
  resolveTypedValue,
} from '#ui/form/numberInputLogic.ts';

// YAN-500: typing must not clamp a prefix that is below `min`, or "2020" with min 1900
// would become 1900 after "2" and then 2100 after "19000".

Deno.test('typing a year whose prefixes are below min emits only the final in-bounds value', () => {
  const emitted = ['2', '20', '202', '2020']
    .map((raw) => resolveTypedValue(raw, 1900, 2100))
    .filter((v) => v !== undefined);
  assertEquals(emitted, [2020]);
});

Deno.test('typing past max emits nothing instead of the clamped max', () => {
  assertEquals(resolveTypedValue('25', 10, 100), 25);
  assertEquals(resolveTypedValue('250', 10, 100), undefined);
  assertEquals(resolveTypedValue('1', 2, undefined), undefined);
});

Deno.test('partial and non-numeric text emits nothing', () => {
  for (const raw of ['', '-', '.', '-.', 'e']) {
    assertEquals(resolveTypedValue(raw, undefined, undefined), undefined, raw);
  }
  assertEquals(resolveTypedValue('-5', undefined, undefined), -5);
});

Deno.test('blur clamps out-of-bounds text and clears partial text', () => {
  assertEquals(resolveBlurValue('2', 1900, 2100), 1900);
  assertEquals(resolveBlurValue('19000', 1900, 2100), 2100);
  assertEquals(resolveBlurValue('2020', 1900, 2100), 2020);
  assertEquals(resolveBlurValue('', 1900, 2100), null);
  assertEquals(resolveBlurValue('-', 1900, 2100), null);
  assertEquals(resolveBlurValue('e', 1900, 2100), undefined);
});

Deno.test('bounds helpers treat missing min/max as open', () => {
  assertEquals(isWithinBounds(5, undefined, undefined), true);
  assertEquals(isWithinBounds(10, 10, 10), true);
  assertEquals(isWithinBounds(9, 10, undefined), false);
  assertEquals(clampToBounds(104, 0, 100), 100);
  assertEquals(clampToBounds(-4, 0, 100), 0);
  assertEquals(clampToBounds(50, undefined, undefined), 50);
  assertEquals(isPartialNumberInput('-.'), true);
  assertEquals(isPartialNumberInput('0'), false);
});
