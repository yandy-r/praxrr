/**
 * Test runner script that allows running specific test files or directories
 *
 * Usage:
 *   deno task test              # Run all tests
 *   deno task test filters      # Run packages/praxrr-app/src/tests/upgrades/filters.test.ts
 *   deno task test upgrades     # Run all tests in packages/praxrr-app/src/tests/upgrades/
 *   deno task test logger       # Run all tests in packages/praxrr-app/src/tests/logger/
 *   deno task test:coverage     # Run all tests and collect coverage into dist/coverage/raw
 *                               # (then `deno task coverage:check` enforces the floors)
 */

const aliases: Record<string, string> = {
  // Individual test files
  'arr-adapters':
    'packages/praxrr-app/src/tests/arr/arrVersion.test.ts,packages/praxrr-app/src/tests/arr/arrCompatibilityResolver.test.ts,packages/praxrr-app/src/tests/db/arrInstanceVersion.test.ts,packages/praxrr-app/src/tests/routes/arrCompatibilityApi.test.ts,packages/praxrr-app/src/tests/jobs/arrSyncVersionGate.test.ts',
  backup:
    'packages/praxrr-app/src/tests/jobs/createBackup.test.ts,packages/praxrr-app/src/tests/jobs/createBackupSnapshot.test.ts,packages/praxrr-app/src/tests/backups',
  bundles: 'packages/praxrr-app/src/tests/pcd/bundles,packages/praxrr-app/src/tests/shared/pcd/bundle.test.ts',
  canary:
    'packages/praxrr-app/src/tests/jobs/canaryRollout.test.ts,packages/praxrr-app/src/tests/db/canaryQueries.test.ts,packages/praxrr-app/src/tests/db/canaryMigration.test.ts',
  cleanup: 'packages/praxrr-app/src/tests/logger/cleanupLogs.test.ts',
  'config-health':
    'packages/praxrr-app/src/tests/shared/health,packages/praxrr-app/src/tests/health,packages/praxrr-app/src/tests/db/configHealthSnapshots.test.ts,packages/praxrr-app/src/tests/db/configHealthSettings.test.ts,packages/praxrr-app/src/tests/routes/configHealth.test.ts,packages/praxrr-app/src/tests/jobs/configHealthSnapshot.test.ts,packages/praxrr-app/src/tests/jobs/configHealthCleanup.test.ts,packages/praxrr-app/src/tests/db/configHealthNotificationState.test.ts,packages/praxrr-app/src/tests/server/health/gatherTrashRecommended.test.ts',
  complexity:
    'packages/praxrr-app/src/tests/complexity,packages/praxrr-app/src/tests/routes/complexityTiersApi.test.ts',
  'env-instances': 'packages/praxrr-app/src/tests/base/envInstances.test.ts',
  events: 'packages/praxrr-app/src/tests/events,packages/praxrr-app/src/tests/jobs/dispatcherEvents.test.ts',
  filters: 'packages/praxrr-app/src/tests/upgrades/filters.test.ts',
  impactSimulator:
    'packages/praxrr-app/src/tests/routes/impactSimulatorRoute.test.ts,packages/praxrr-app/src/tests/pcd/sandbox,packages/praxrr-app/src/tests/pcd/simulate,packages/praxrr-app/src/tests/pcd/scoring,packages/praxrr-app/src/tests/shared/thresholdState.test.ts',
  mcp: 'packages/praxrr-app/src/tests/mcp',
  normalize: 'packages/praxrr-app/src/tests/upgrades/normalize.test.ts',
  notifications:
    'packages/praxrr-app/src/tests/notifications/manager.test.ts,packages/praxrr-app/src/tests/notifications/delivery.test.ts,packages/praxrr-app/src/tests/shared/health/degradation.test.ts,packages/praxrr-app/src/tests/jobs/configHealthSnapshot.test.ts,packages/praxrr-app/src/tests/notifications/providers.test.ts,packages/praxrr-app/src/tests/notifications/webhookContract.test.ts,packages/praxrr-app/src/tests/notifications/registry.test.ts',
  overrides:
    'packages/praxrr-app/src/tests/pcd/overrides,packages/praxrr-app/src/tests/pcd/ops/writerActionId.test.ts,packages/praxrr-app/src/tests/routes/pcdOverridesApi.test.ts,packages/praxrr-app/src/tests/routes/revertToUpstreamEditPages.test.ts,packages/praxrr-app/src/tests/client/overridesApi.test.ts',
  parity:
    'packages/praxrr-app/src/tests/arr/parityMap.test.ts,packages/praxrr-app/src/tests/pcd/qualityProfileCompatibility.test.ts,packages/praxrr-app/src/tests/routes/parityMapApi.test.ts',
  phase3:
    'packages/praxrr-app/src/tests/routes/scoreSimulatorPhase3Helpers.test.ts,packages/praxrr-app/src/tests/routes/scoreSimulatorUrlState.test.ts',
  plugins:
    'packages/praxrr-app/src/tests/shared/plugins,packages/praxrr-app/src/tests/plugins,packages/praxrr-app/src/tests/db/pluginRegistryQueries.test.ts,packages/praxrr-app/src/tests/routes/plugins.test.ts,packages/praxrr-app/src/tests/routes/pluginManagementContract.test.ts,packages/praxrr-app/src/tests/routes/pluginManagementPresentation.test.ts,packages/praxrr-app/src/tests/mcp/mcp.test.ts',
  resolvedConfig:
    'packages/praxrr-app/src/tests/pcd/resolved,packages/praxrr-app/src/tests/routes/resolvedConfigApi.test.ts',
  'security-posture':
    'packages/praxrr-app/src/tests/shared/security,packages/praxrr-app/src/tests/shared/scoring/rollup.test.ts,packages/praxrr-app/src/tests/routes/securityPosture.test.ts,packages/praxrr-app/src/tests/logger/sanitizerRegression.test.ts,packages/praxrr-app/src/tests/base/trustedProxyConfig.test.ts,packages/praxrr-app/src/tests/base/networkTrust.test.ts,packages/praxrr-app/src/tests/server/security,packages/praxrr-app/src/tests/server/utils/auth,packages/praxrr-app/src/tests/server/utils/config,packages/praxrr-app/src/tests/server/utils/http',
  'home-dashboard':
    'packages/praxrr-app/src/tests/routes/homeDashboard.test.ts,packages/praxrr-app/src/tests/base/navigationShellLayout.test.ts,packages/praxrr-app/src/tests/base/navigationScopeFiltering.test.ts',
  selectors: 'packages/praxrr-app/src/tests/upgrades/selectors.test.ts',
  'setup-wizard':
    'packages/praxrr-app/src/tests/routes/setupWizard.test.ts,packages/praxrr-app/src/tests/base/setupProgress.test.ts,packages/praxrr-app/src/tests/routes/instanceFormSectionModes.test.ts',
  'sync-history':
    'packages/praxrr-app/src/tests/db/syncHistoryQueries.test.ts,packages/praxrr-app/src/tests/db/syncHistoryRetention.test.ts,packages/praxrr-app/src/tests/sync/syncHistoryRecord.test.ts,packages/praxrr-app/src/tests/sync/syncHistoryFailure.test.ts,packages/praxrr-app/src/tests/routes/syncHistory.test.ts,packages/praxrr-app/src/tests/jobs/syncHistoryCleanup.test.ts,packages/praxrr-app/src/tests/jobs/arrSyncSanitizedErrors.test.ts',
  'trusted-proxy':
    'packages/praxrr-app/src/tests/shared/security/trustedProxy.test.ts,packages/praxrr-app/src/tests/base/trustedProxyConfig.test.ts,packages/praxrr-app/src/tests/base/networkTrust.test.ts,packages/praxrr-app/src/tests/routes/securityPosture.test.ts',
  timeline:
    'packages/praxrr-app/src/tests/db/timelineFeedQueries.test.ts,packages/praxrr-app/src/tests/routes/timeline.test.ts',
  'url-state': 'packages/praxrr-app/src/tests/routes/scoreSimulatorUrlState.test.ts',
  'what-if': 'packages/praxrr-app/src/tests/routes/scoreSimulatorPhase3Helpers.test.ts',
  search:
    'packages/praxrr-app/src/tests/routes/search.test.ts,packages/praxrr-app/src/tests/routes/commandPaletteRecents.test.ts,packages/praxrr-app/src/tests/base/commandPalette.test.ts',

  // Directories
  jobs: 'packages/praxrr-app/src/tests/jobs',
  logger: 'packages/praxrr-app/src/tests/logger',
  sync: 'packages/praxrr-app/src/tests/sync',
  upgrades: 'packages/praxrr-app/src/tests/upgrades',
};

// Get the test target from args; `--coverage` collects V8 coverage into dist/coverage/raw.
const collectCoverage = Deno.args.includes('--coverage');
const target = Deno.args.find((arg) => arg !== '--coverage');
const testPath = target ? (aliases[target] ?? target) : 'packages/praxrr-app/src/tests';
const testPaths = testPath
  .split(',')
  .map((path) => path.trim())
  .filter((path) => path.length > 0);
const repoRoot = Deno.cwd();

// Arr credential encryption requires a master key; default to a fixed test key so the suite
// is hermetic locally and in CI. An explicitly exported key still wins.
const TEST_ARR_MASTER_KEY = 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=';

// Check if it's a valid path
if (target && !aliases[target]) {
  // Check if it's a direct path
  try {
    await Deno.stat(target);
  } catch {
    console.error(`Unknown test target: "${target}"`);
    console.error('\nAvailable aliases:');
    for (const [alias, path] of Object.entries(aliases)) {
      console.error(`  ${alias.padEnd(12)} -> ${path}`);
    }
    Deno.exit(1);
  }
}

console.log(`Running tests: ${testPaths.join(',')}\n`);

const cmd = new Deno.Command('deno', {
  args: [
    'test',
    ...testPaths,
    '--allow-net',
    '--allow-read',
    '--allow-write',
    '--allow-env',
    '--allow-ffi',
    '--allow-run',
    ...(collectCoverage ? [`--coverage=${repoRoot}/dist/coverage/raw`, '--clean'] : []),
  ],
  env: {
    ARR_CREDENTIAL_MASTER_KEY: TEST_ARR_MASTER_KEY,
    ARR_CREDENTIAL_MASTER_KEY_VERSION: 'v1',
    ...Deno.env.toObject(),
    APP_BASE_PATH: `${repoRoot}/dist/test`,
  },
  stdout: 'inherit',
  stderr: 'inherit',
});

const { code } = await cmd.output();
Deno.exit(code);
