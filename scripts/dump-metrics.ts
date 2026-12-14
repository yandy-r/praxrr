/**
 * Render a seeded `/api/v1/metrics` exposition to a file, so CI can validate it with
 * `promtool check metrics`.
 *
 * Usage: deno run -A scripts/dump-metrics.ts <output-file>
 *
 * Runs the real route handler in-process against a scratch app DB (full migration chain plus
 * the same fixtures as the route test), with METRICS_ENABLED forced on and DNS stubbed so the
 * scrape stays offline. The body goes to a file because migrations log to stdout.
 */

import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { resetShieldCacheForTest } from '#lib/server/metrics/collect.ts';
import { createDnsTransportResolver, overrideDnsTransportResolverForTest } from '#lib/server/security/dnsTransport.ts';
import { seedHistory, seedInstance } from '../packages/praxrr-app/src/tests/helpers/metricsFixtures.ts';
import { GET } from '../packages/praxrr-app/src/routes/api/v1/metrics/+server.ts';

const outputPath = Deno.args[0];
if (!outputPath) {
  console.error('Usage: deno run -A scripts/dump-metrics.ts <output-file>');
  Deno.exit(2);
}

const tempBasePath = await Deno.makeTempDir({ prefix: 'praxrr-metrics-dump-' });
const restoreResolver = overrideDnsTransportResolverForTest(
  createDnsTransportResolver({ resolveDns: () => Promise.resolve([]) })
);
let exitCode = 0;

try {
  db.close();
  config.setBasePath(tempBasePath);
  await db.initialize();
  await runMigrations();
  resetShieldCacheForTest();

  seedHistory(seedInstance());
  (config as unknown as { metricsEnabled: boolean }).metricsEnabled = true;

  const response = await GET({} as Parameters<typeof GET>[0]);
  const body = await response.text();
  if (response.status !== 200) {
    console.error(`GET /api/v1/metrics returned ${response.status}`);
    exitCode = 1;
  } else {
    await Deno.writeTextFile(outputPath, body);
    console.error(`Wrote ${body.split('\n').length - 1} exposition lines to ${outputPath}`);
  }
} finally {
  restoreResolver();
  db.close();
  await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
}

Deno.exit(exitCode);
