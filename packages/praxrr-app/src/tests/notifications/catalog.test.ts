import { assert, assertEquals } from '@std/assert';
import { NotificationTypes } from '#notifications/types.ts';
import { notificationTypes } from '#shared/notifications/types.ts';

const SERVER_ROOT = new URL('../../lib/server/', import.meta.url);

/** Statuses of the upgrade and rename logs that `notify(`prefix.${log.status}`)` can send. */
const TEMPLATE_STATUSES = ['success', 'partial', 'failed'];

/** Source of the server files that call `notify()`, without comments. */
async function readSenderSource(dir: URL = SERVER_ROOT): Promise<string> {
  const sources: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, dir);
    if (entry.isDirectory) {
      sources.push(await readSenderSource(url));
    } else if (entry.name.endsWith('.ts')) {
      const text = await Deno.readTextFile(url);
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/\bnotify\(/.test(code)) sources.push(code);
    }
  }
  return sources.join('\n');
}

/** True when the ID appears as a literal, through its constant, or as `prefix.${status}`. */
function isEmitted(id: string, source: string): boolean {
  const constant = Object.entries(NotificationTypes).find(([, value]) => value === id)?.[0];
  const split = id.lastIndexOf('.');
  const prefix = id.slice(0, split);
  return (
    source.includes(`'${id}'`) ||
    (TEMPLATE_STATUSES.includes(id.slice(split + 1)) && source.includes(`notify(\`${prefix}.\${`)) ||
    (constant !== undefined && new RegExp(`NotificationTypes\\.${constant}\\b`).test(source))
  );
}

Deno.test('every subscribable notification type is sent somewhere', async () => {
  const source = await readSenderSource();
  assert(source.length > 0);

  const unsent = notificationTypes.map((type) => type.id).filter((id) => !isEmitted(id, source));
  assertEquals(unsent, []);
});

Deno.test('the emitter check rejects types that no sender supports', async () => {
  const source = await readSenderSource();
  assert(!isEmitted('upgrade.cancelled', source));
  assert(!isEmitted('pcd.sync_failed', source));
});

Deno.test('subscribable notification types match the server constants', () => {
  assertEquals(notificationTypes.map((type) => type.id).sort(), Object.values(NotificationTypes).sort());
});
