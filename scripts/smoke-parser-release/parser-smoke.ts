import { fail } from './options.ts';

export async function fetchJSON(url: string, init: RequestInit, timeoutMs: number): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status !== 200) {
    fail(`${new URL(url).pathname} returned HTTP ${response.status}: ${await response.text()}`);
  }
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    fail(`${new URL(url).pathname} must return an object`);
  }
  return body as Record<string, unknown>;
}

export async function waitForHealth(baseURL: string, expectedVersion: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'listener did not respond';
  while (Date.now() < deadline) {
    try {
      const health = await fetchJSON(`${baseURL}/health`, {}, Math.min(1_000, timeoutMs));
      if (health.status === 'healthy' && health.version === expectedVersion) {
        return;
      }
      lastError = JSON.stringify(health);
    } catch (error: unknown) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  fail(`/health did not report healthy version ${expectedVersion}: ${lastError}`);
}

export async function postJSON(
  baseURL: string,
  path: string,
  body: unknown,
  timeoutMs: number
): Promise<Record<string, unknown>> {
  return await fetchJSON(
    `${baseURL}${path}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs
  );
}

export async function verifyParserAPI(baseURL: string, timeoutMs: number): Promise<void> {
  const parsed = await postJSON(
    baseURL,
    '/parse',
    {
      title: 'The.Matrix.1999.1080p.BluRay.x264-GROUP',
      type: 'movie',
    },
    timeoutMs
  );
  if (parsed.source !== 'Bluray' || parsed.resolution !== 1080 || parsed.releaseGroup !== 'GROUP') {
    fail(`/parse returned unexpected semantics: ${JSON.stringify(parsed)}`);
  }
  const parsedBatch = await postJSON(
    baseURL,
    '/parse/batch',
    {
      items: [
        { title: 'The.Matrix.1999.1080p.BluRay.x264-GROUP', type: 'movie' },
        { title: ' ', type: 'movie' },
      ],
    },
    timeoutMs
  );
  const parsedItems = parsedBatch.results as Array<Record<string, unknown>> | undefined;
  const firstItem = parsedItems?.[0]?.result as Record<string, unknown> | null | undefined;
  if (parsedItems?.length !== 2 || firstItem?.source !== 'Bluray' || parsedItems[1].errorClass !== 'title_required') {
    fail(`/parse/batch returned unexpected semantics: ${JSON.stringify(parsedBatch)}`);
  }
  const matched = await postJSON(
    baseURL,
    '/match',
    {
      text: 'The.Matrix.1999.1080p.BluRay.x264-GROUP',
      patterns: ['(?i)bluray', '(?i)web[ ._-]?dl'],
    },
    timeoutMs
  );
  const matchResults = matched.results as Record<string, unknown> | undefined;
  if (!matchResults || matchResults['(?i)bluray'] !== true || matchResults['(?i)web[ ._-]?dl'] !== false) {
    fail(`/match returned unexpected semantics: ${JSON.stringify(matched)}`);
  }
  const batch = await postJSON(
    baseURL,
    '/match/batch',
    {
      texts: ['Film.2020.1080p.WEB-DL-GROUP', 'Film.2020.1080p.BluRay-GROUP'],
      patterns: ['(?i)web[ ._-]?dl', '(?i)bluray'],
    },
    timeoutMs
  );
  const results = batch.results as Record<string, Record<string, unknown>> | undefined;
  if (
    !results ||
    results['Film.2020.1080p.WEB-DL-GROUP']?.['(?i)web[ ._-]?dl'] !== true ||
    results['Film.2020.1080p.BluRay-GROUP']?.['(?i)bluray'] !== true
  ) {
    fail(`/match/batch returned unexpected semantics: ${JSON.stringify(batch)}`);
  }
}

export async function waitForExit(child: Deno.ChildProcess, timeoutMs: number): Promise<Deno.CommandStatus> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      child.status,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`process ${child.pid} did not exit`)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function terminateProcess(child: Deno.ChildProcess, includeTree: boolean): Promise<void> {
  if (Deno.build.os !== 'windows') {
    try {
      child.kill('SIGTERM');
    } catch (error: unknown) {
      if (includeTree && error instanceof Error && error.message === 'Child process has already terminated') {
        return;
      }
      throw error;
    }
    return;
  }
  const args = ['/PID', String(child.pid), '/F'];
  if (includeTree) args.push('/T');
  const output = await new Deno.Command('taskkill.exe', {
    args,
    stdout: 'piped',
    stderr: 'piped',
  }).output();
  if (!output.success) {
    const message = new TextDecoder().decode(output.stderr).trim();
    if (/process .* not found/i.test(message)) return;
    fail(`taskkill failed for process ${child.pid}: ${message || `exit ${output.code}`}`);
  }
}

export async function smokeParser(binary: string, expectedVersion: string, timeoutMs: number): Promise<void> {
  const output: string[] = [];
  const child = new Deno.Command(binary, {
    env: { PARSER_ADDR: '127.0.0.1:0' },
    stdout: 'null',
    stderr: 'piped',
  }).spawn();
  const stderrPump = pump(child.stderr.getReader(), output);
  try {
    const port = await Promise.race([
      waitForParserListener(output, timeoutMs),
      child.status.then(async (status) => {
        await stderrPump;
        fail(`parser exited before opening its listener with code ${status.code}: ${output.join('').slice(-4_000)}`);
      }),
    ]);
    const baseURL = `http://127.0.0.1:${port}`;
    try {
      await waitForHealth(baseURL, expectedVersion, timeoutMs);
    } catch (error: unknown) {
      fail(
        `${error instanceof Error ? error.message : String(error)}; parser output: ${output.join('').slice(-4_000)}`
      );
    }
    await verifyParserAPI(baseURL, timeoutMs);
    await terminateProcess(child, false);
    const status = await waitForExit(child, timeoutMs);
    if (Deno.build.os !== 'windows' && !status.success) {
      fail(`parser exited after shutdown with code ${status.code}`);
    }
  } finally {
    try {
      child.kill('SIGKILL');
    } catch {
      // The expected graceful path has already reaped the process.
    }
    await child.status.catch(() => undefined);
    await Promise.race([stderrPump, new Promise<void>((resolve) => setTimeout(resolve, Math.min(timeoutMs, 2_000)))]);
  }
}

export async function pump(reader: ReadableStreamDefaultReader<Uint8Array>, output: string[]): Promise<void> {
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      output.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    output.push(decoder.decode());
    reader.releaseLock();
  }
}

export async function waitForParserListener(output: readonly string[], timeoutMs: number): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const line of output.join('').split(/\r?\n/)) {
      try {
        const entry = JSON.parse(line) as { msg?: unknown; addr?: unknown };
        if (entry.msg !== 'parser server listening' || typeof entry.addr !== 'string') continue;
        const match = entry.addr.match(/:(\d+)$/);
        if (match) return Number(match[1]);
      } catch {
        // The final log line may still be arriving in another stream chunk.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  fail(`parser did not report its listener address: ${output.join('').slice(-4_000)}`);
}

export async function waitForAdjacentParser(output: readonly string[], timeoutMs: number): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = output.join('').match(/\[parser\].*Ready on port (\d+)/);
    if (match) return Number(match[1]);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  fail(`app did not discover its adjacent parser: ${output.join('').slice(-4_000)}`);
}

export async function waitForParserStop(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(300),
      });
      await response.body?.cancel();
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  fail(`adjacent parser on port ${port} survived parent termination`);
}
