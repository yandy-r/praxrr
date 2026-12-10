import { basename, validateLayout } from './smoke-parser-release/layout.ts';
import { fail, parseOptions } from './smoke-parser-release/options.ts';
import { smokeParser } from './smoke-parser-release/parser-smoke.ts';
import { smokeAdjacentApp, type AppHTTPSmoke } from './smoke-parser-release/app-smoke.ts';

export function reserveLoopbackPort(): number {
  for (let attempt = 0; attempt < 100; attempt++) {
    const random = crypto.getRandomValues(new Uint16Array(1))[0];
    const port = 20_000 + (random % 10_000);
    try {
      const listener = Deno.listen({ hostname: '127.0.0.1', port });
      listener.close();
      return port;
    } catch (error: unknown) {
      if (!(error instanceof Deno.errors.AddrInUse)) throw error;
    }
  }
  fail('could not reserve a parent application port below the OS ephemeral range');
}

async function main(): Promise<void> {
  const options = parseOptions(Deno.args);
  const layout = await validateLayout(options);
  let adjacent: (AppHTTPSmoke & { parserPort: number }) | undefined;
  if (options.native) {
    await smokeParser(layout.parser, options.expectedVersion, options.timeoutMs);
  }
  if (options.adjacent) {
    adjacent = await smokeAdjacentApp(layout.app, await Deno.realPath(options.directory), options.timeoutMs);
  }
  console.log(
    JSON.stringify({
      kind: 'parser-release-smoke',
      platform: options.platform,
      archive: basename(options.archive),
      sha256: layout.digest,
      layout: options.adjacent ? 'adjacent' : 'archive',
      nativeSmoke: options.native,
      adjacentSmoke: options.adjacent,
      version: options.expectedVersion,
      adjacentParserPort: adjacent?.parserPort,
      parentChildTermination: options.adjacent,
      appHTTPSmoke: adjacent
        ? {
            health: 200,
            immutableAsset: adjacent.immutableAsset,
            localBypassIgnoresForwardedFor: true,
            sigtermExit: 0,
            shutdownMs: adjacent.shutdownMs,
          }
        : undefined,
    })
  );
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    Deno.exit(1);
  });
}
