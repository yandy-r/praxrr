import { assert, assertEquals, assertMatch, assertStringIncludes } from '@std/assert';
import type { UpgradeJobLog, UpgradeSelectionItem } from '#lib/server/upgrades/types.ts';
import { upgrade } from '#notifications/definitions/upgrade.ts';

const item: UpgradeSelectionItem = {
  id: 1,
  title: 'Example Movie',
  original: {
    fileName: 'Example Movie.mkv',
    formats: ['Original format'],
    score: 0,
  },
  upgrade: {
    release: 'Example Movie 1080p',
    formats: ['Upgrade format'],
    score: 10,
  },
  scoreDelta: 10,
};

function buildFields(selection: UpgradeSelectionItem, errors: string[] = []) {
  const log: UpgradeJobLog = {
    id: 'upgrade-run',
    configId: 1,
    instanceId: 1,
    instanceName: 'Radarr',
    startedAt: '2026-01-01T00:00:00Z',
    completedAt: '2026-01-01T00:00:01Z',
    status: errors.length > 0 ? 'partial' : 'success',
    config: {
      schedule: 60,
      filterMode: 'selected',
      selectedFilter: 'example',
      dryRun: false,
    },
    library: { totalItems: 1, fetchDurationMs: 1 },
    filter: {
      id: 'example',
      name: 'Example filter',
      rules: { type: 'group', match: 'all', children: [] },
      matchedCount: 1,
      afterCooldown: 1,
      dryRunExcluded: 0,
    },
    selection: {
      method: 'random',
      requestedCount: 1,
      actualCount: 1,
      items: [selection],
    },
    results: {
      searchesTriggered: 1,
      successful: 1,
      failed: errors.length,
      errors,
    },
  };

  return (
    upgrade({ log })
      .build()
      .discord?.embeds.flatMap((embed) => embed.fields ?? []) ?? []
  );
}

Deno.test('upgrade notification truncates item details inside the Discord code fence', () => {
  const fields = buildFields({
    ...item,
    upgrade: {
      release: 'Long release '.repeat(100),
      formats: ['Upgrade format'],
      score: 10,
    },
  });

  const details = fields.find((field) => field.name === 'Example Movie (+10)')?.value;
  assert(details);
  assertEquals(details.length, 1024);
  assertMatch(details, /^```\n\[Current\][\s\S]+…\n```$/);
});

Deno.test('upgrade notification bounds Errors and keeps each displayed error and the overflow count', () => {
  const errors = Array.from({ length: 6 }, (_, index) => `HTTP 500: Error ${index + 1} | ${'details '.repeat(150)}`);
  const fields = buildFields(item, ['[DRY RUN] skipped', ...errors]);
  const errorField = fields.find((field) => field.name === 'Errors')?.value;

  assert(errorField);
  assert(errorField.length <= 1024);
  const lines = errorField.split('\n');
  assertEquals(lines.length, 6);
  for (let i = 0; i < 5; i++) {
    assertStringIncludes(lines[i], `HTTP 500: Error ${i + 1} |`);
    assert(lines[i].endsWith('…'));
  }
  assertEquals(lines[5], '...and 1 more');
});

Deno.test('upgrade notification preserves Discord fields that already fit', () => {
  const fields = buildFields(item, ['Short error', 'Another error']);

  assertEquals(
    fields.find((field) => field.name === 'Example Movie (+10)')?.value,
    [
      '```',
      '[Current]',
      'File: Example Movie.mkv',
      'Score: 0',
      'Formats: Original format',
      '',
      '[Upgrade]',
      'Release: Example Movie 1080p',
      'Score: 10',
      'Formats: Upgrade format',
      '```',
    ].join('\n')
  );
  assertEquals(fields.find((field) => field.name === 'Errors')?.value, '• Short error\n• Another error');
});
