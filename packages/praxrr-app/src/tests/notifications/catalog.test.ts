import { assert, assertEquals } from '@std/assert';
import { NotificationTypes } from '#notifications/types.ts';
import { notificationTypes } from '#shared/notifications/types.ts';

const SERVER_ROOT = new URL('../../lib/server/', import.meta.url);
const CONSTANTS_FILE = new URL('notifications/types.ts', SERVER_ROOT).href;

/** All server code that could send a notification, without comments or the constants' own definitions. */
async function readServerSource(dir: URL = SERVER_ROOT): Promise<string> {
  const sources: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, dir);
    if (entry.isDirectory) {
      sources.push(await readServerSource(url));
    } else if (entry.name.endsWith('.ts') && url.href !== CONSTANTS_FILE) {
      const text = await Deno.readTextFile(url);
      sources.push(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
    }
  }
  return sources.join('\n');
}

/** True when the ID appears as a literal, through its constant, or as `prefix.${status}`. */
function isEmitted(id: string, source: string): boolean {
  const constant = Object.entries(NotificationTypes).find(([, value]) => value === id)?.[0];
  const prefix = id.slice(0, id.lastIndexOf('.'));
  return (
    source.includes(`'${id}'`) ||
    source.includes(`notify(\`${prefix}.\${`) ||
    (constant !== undefined && new RegExp(`NotificationTypes\\.${constant}\\b`).test(source))
  );
}

Deno.test('every subscribable notification type is sent somewhere', async () => {
  const source = await readServerSource();
  assert(source.length > 0);

  const unsent = notificationTypes.map((type) => type.id).filter((id) => !isEmitted(id, source));
  assertEquals(unsent, []);
});

Deno.test('subscribable notification types match the server constants', () => {
  assertEquals(notificationTypes.map((type) => type.id).sort(), Object.values(NotificationTypes).sort());
});
