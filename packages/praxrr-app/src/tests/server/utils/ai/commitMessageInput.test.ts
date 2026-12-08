import { assertEquals, assertThrows } from '@std/assert';
import {
  type CommitMessageChange,
  describeSelectedChanges,
  InvalidCommitMessageRequestError,
  parseGenerateCommitMessageRequest,
} from '#utils/ai/commitMessageInput.ts';

const change = (overrides: Partial<CommitMessageChange>): CommitMessageChange => ({
  entity: 'custom_format',
  name: 'HDR',
  operation: 'create',
  summary: '',
  changedFields: [],
  ops: [],
  ...overrides,
});

Deno.test('commit message input: describes only changes owning a selected op', () => {
  const changes = [
    change({ name: 'HDR', ops: [{ id: 1 }], summary: 'Created', changedFields: ['name', 'conditions'] }),
    change({ entity: 'quality_profile', name: 'HD', operation: 'update', ops: [{ id: 2 }, { id: 3 }] }),
    change({ entity: 'delay_profile', name: 'Skipped', operation: 'delete', ops: [{ id: 4 }] }),
    change({ entity: 'file', name: 'README.md', ops: [{ id: 3 }] }),
  ];

  assertEquals(
    describeSelectedChanges(changes, [3, 1]),
    ['1.create-custom_format-HDR.sql (Created; fields: name, conditions)', '2.update-quality_profile-HD.sql'].join('\n')
  );
});

Deno.test('commit message input: no matching ops yields empty text', () => {
  assertEquals(describeSelectedChanges([change({ ops: [{ id: 1 }] })], [99]), '');
});

Deno.test('commit message input: parses op ids and files', () => {
  assertEquals(parseGenerateCommitMessageRequest({ opIds: [1, 2], files: ['a.yml'] }), {
    opIds: [1, 2],
    files: ['a.yml'],
  });
  assertEquals(parseGenerateCommitMessageRequest({ files: ['a.yml'] }), { opIds: [], files: ['a.yml'] });
});

Deno.test('commit message input: rejects malformed bodies', () => {
  for (const body of [
    null,
    [],
    'x',
    {},
    { opIds: [] },
    { opIds: ['1'] },
    { opIds: [0] },
    { opIds: [1.5] },
    { files: [''] },
    { files: 'a' },
  ]) {
    assertThrows(() => parseGenerateCommitMessageRequest(body), InvalidCommitMessageRequestError);
  }
});
