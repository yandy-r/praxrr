import { assert, assertEquals, assertThrows } from '@std/assert';

// YAN-490: SvelteKit already decodes `params`. Decoding `params.name` again throws
// `URIError` for names containing '%' (e.g. "Usenet 100%") and turns "A%41" into "AA",
// so `[name]` route loads/actions must use the param as-is.

const ROUTES_DIR = new URL('../../routes/', import.meta.url);

async function* serverFiles(dir: URL, rel = ''): AsyncGenerator<string> {
  for await (const entry of Deno.readDir(dir)) {
    const path = `${rel}${entry.name}`;
    if (entry.isDirectory) {
      yield* serverFiles(new URL(`${encodeURIComponent(entry.name)}/`, dir), `${path}/`);
    } else if (entry.name.endsWith('.server.ts')) {
      yield path;
    }
  }
}

Deno.test('a second decode of an already-decoded route param is unsafe', () => {
  const routeParam = decodeURIComponent(encodeURIComponent('Usenet 100%'));
  assertEquals(routeParam, 'Usenet 100%');
  assertThrows(() => decodeURIComponent(routeParam), URIError);
  assertEquals(decodeURIComponent(decodeURIComponent(encodeURIComponent('A%41'))), 'AA');
});

Deno.test('[name] route server files do not decode route params a second time', async () => {
  const offenders: string[] = [];
  let scanned = 0;
  for await (const path of serverFiles(ROUTES_DIR)) {
    if (!path.includes('[name]/')) continue;
    scanned++;
    const source = await Deno.readTextFile(new URL(path.split('/').map(encodeURIComponent).join('/'), ROUTES_DIR));
    if (source.includes('decodeURIComponent(')) {
      offenders.push(path);
    }
  }
  assert(scanned > 0, 'expected to scan [name] route server files');
  assertEquals(offenders, []);
});
