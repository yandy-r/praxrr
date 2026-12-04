/**
 * YAN-3107: SvelteKit reuses the Arr sync page component when only `[id]` changes (for example
 * `/arr/1/sync` to `/arr/2/sync`). The live subscription must follow `data.instance.id`, and the form
 * state, child save baselines and dirty store must be rebuilt for the new instance.
 */
import { assertEquals, assertMatch, assertNotMatch } from '@std/assert';
import { createInstanceFollower } from '$lib/client/events/instanceFollower.ts';

const SYNC_ROUTE = new URL('../../routes/arr/[id]/sync/', import.meta.url);

async function source(path: string): Promise<string> {
  return await Deno.readTextFile(new URL(path, SYNC_ROUTE));
}

function recordingSubscribe() {
  const log: string[] = [];
  const subscribe = (id: number) => {
    log.push(`subscribe:${id}`);
    return () => log.push(`unsubscribe:${id}`);
  };
  return { log, subscribe };
}

Deno.test('createInstanceFollower re-subscribes only when the instance id changes', () => {
  const { log, subscribe } = recordingSubscribe();
  const follower = createInstanceFollower(subscribe, true);

  follower.follow(1);
  follower.follow(1); // same instance (e.g. a load re-run): keep the existing subscription
  follower.follow(2); // `[id]` changed: drop instance 1, bind instance 2
  follower.stop();
  follower.stop(); // idempotent

  assertEquals(log, ['subscribe:1', 'unsubscribe:1', 'subscribe:2', 'unsubscribe:2']);
});

Deno.test('createInstanceFollower can re-follow the same instance after stop', () => {
  const { log, subscribe } = recordingSubscribe();
  const follower = createInstanceFollower(subscribe, true);

  follower.follow(3);
  follower.stop();
  follower.follow(3);

  assertEquals(log, ['subscribe:3', 'unsubscribe:3', 'subscribe:3']);
});

Deno.test('createInstanceFollower is a no-op when disabled (SSR)', () => {
  const { log, subscribe } = recordingSubscribe();
  const follower = createInstanceFollower(subscribe, false);

  follower.follow(1);
  follower.follow(2);
  follower.stop();

  assertEquals(log, []);
});

Deno.test('sync page follows data.instance.id reactively and remounts the editor per instance', async () => {
  const page = await source('+page.svelte');
  assertMatch(page, /const liveSync = createInstanceSyncSubscription\(\);/);
  assertMatch(page, /\$: liveSync\.follow\(data\.instance\.id\);/);
  assertMatch(page, /onDestroy\(liveSync\.stop\)/);
  assertMatch(page, /\{#key data\.instance\.id\}\s*<SyncConfigEditor \{data\} \/>\s*\{\/key\}/);
  assertNotMatch(page, /onMount/);

  const liveSync = await source('liveSync.ts');
  assertMatch(liveSync, /createInstanceFollower\(subscribeInstanceSync, browser\)/);
});

Deno.test('sync editor resets dirty tracking per mount and no longer subscribes in onMount', async () => {
  const editor = await source('SyncConfigEditor.svelte');
  assertNotMatch(editor, /subscribeInstanceSync/);
  assertMatch(editor, /onMount\(\(\) => \{\s*initEdit\(\{ anyDirty: false \}\);\s*return \(\) => clear\(\);\s*\}\);/);
});
