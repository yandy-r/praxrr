import { assert, assertEquals, assertThrows } from '@std/assert';
import { registerHooks } from 'node:module';
import type { SectionKey, UiPreferenceMode } from '#shared/disclosure/sectionKeys.ts';

/** Readable/writable shapes used here, declared locally because the store module imports `$app/env`. */
interface Observable<T> {
  subscribe: (run: (value: T) => void) => () => void;
}

interface SectionStore {
  mode: Observable<UiPreferenceMode> & {
    set: (mode: UiPreferenceMode) => void;
    update: (updater: (mode: UiPreferenceMode) => UiPreferenceMode) => void;
  };
  persisted: Observable<boolean>;
  isSyncing: Observable<boolean>;
  updatedAt: Observable<string | null>;
  refresh: () => Promise<void>;
  cleanup: () => void;
}

interface PreferencesModule {
  userInterfacePreferencesStore: { clearOnAuthChange: () => void };
  getUserInterfacePreferenceSectionStore: (key: SectionKey, defaultMode?: UiPreferenceMode) => SectionStore;
}

interface PatchBody {
  section_key: string;
  mode: UiPreferenceMode;
  expected_updated_at: string | null;
}

const KEY = 'settings:general:logging' as SectionKey;
const STUBS: Record<string, string> = {
  '$app/env': 'export const browser = true;',
  '#alerts/store.ts':
    'export const alertStore = { add: (type, message) => globalThis.__preferenceAlerts.push([type, message]) };',
};

const alerts: [string, string][] = [];
Object.assign(globalThis, { __preferenceAlerts: alerts });

/** Load the browser-only store with SvelteKit's `$app/env` and the alert store stubbed. */
async function loadStore(): Promise<PreferencesModule> {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const stub = STUBS[specifier];
      if (stub === undefined) return nextResolve(specifier, context);
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    },
  });
  try {
    // A computed specifier keeps `deno test` type checking from resolving `$app/env`.
    const url = new URL('../../lib/client/stores/userInterfacePreferences.ts', import.meta.url).href;
    return await import(url);
  } finally {
    hooks.deregister();
  }
}

const { userInterfacePreferencesStore, getUserInterfacePreferenceSectionStore } = await loadStore();

function read<T>(store: Observable<T>): T {
  let current!: T;
  store.subscribe((value) => (current = value))();
  return current;
}

function reply(mode: UiPreferenceMode, updatedAt: string | null, persisted = true): Response {
  return Response.json({ section_key: KEY, mode, updated_at: updatedAt, persisted });
}

/** Timers run only through `advance`, so debounce and retry delays are asserted exactly. */
class ManualTimers {
  now = 0;
  private nextId = 1;
  private readonly queue = new Map<number, { at: number; run: () => void }>();

  set = (run: () => void, ms = 0): number => {
    const id = this.nextId++;
    this.queue.set(id, { at: this.now + ms, run });
    return id;
  };

  clear = (id?: number): void => {
    if (id !== undefined) this.queue.delete(id);
  };

  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    await settle();
    while (true) {
      const due = [...this.queue].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.queue.delete(due[0]);
      this.now = due[1].at;
      due[1].run();
      await settle();
    }
    this.now = end;
  }
}

/** Drain promise chains (fetch, body parsing, finally handlers) without using timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
}

interface Harness {
  timers: ManualTimers;
  gets: string[];
  patches: PatchBody[];
  onGet: () => Response | Promise<Response>;
  onPatch: (body: PatchBody) => Response | Promise<Response>;
}

function storeTest(name: string, body: (harness: Harness) => Promise<void>): void {
  Deno.test(`userInterfacePreferences: ${name}`, async () => {
    const original = {
      fetch: globalThis.fetch,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      warn: console.warn,
      error: console.error,
    };
    const timers = new ManualTimers();
    const harness: Harness = {
      timers,
      gets: [],
      patches: [],
      onGet: () => reply('basic', null, false),
      onPatch: ({ mode }) => reply(mode, 't1'),
    };
    alerts.length = 0;
    console.warn = () => {};
    console.error = () => {};
    Object.assign(globalThis, {
      setTimeout: timers.set,
      clearTimeout: timers.clear,
      fetch: async (url: string, init?: RequestInit) => {
        if (init?.method !== 'PATCH') {
          harness.gets.push(url);
          return await harness.onGet();
        }
        const patch = JSON.parse(String(init.body)) as PatchBody;
        harness.patches.push(patch);
        return await harness.onPatch(patch);
      },
    });
    try {
      await body(harness);
    } finally {
      userInterfacePreferencesStore.clearOnAuthChange();
      console.warn = original.warn;
      console.error = original.error;
      Object.assign(globalThis, {
        fetch: original.fetch,
        setTimeout: original.setTimeout,
        clearTimeout: original.clearTimeout,
      });
    }
  });
}

storeTest('hydrates the section from the API', async (h) => {
  h.onGet = () => reply('advanced', 't0');
  const section = getUserInterfacePreferenceSectionStore(KEY);
  assertEquals(read(section.mode), 'basic');
  await settle();

  assertEquals(h.gets, ['/api/v1/ui-preferences?section_key=settings%3Ageneral%3Alogging&strict=false']);
  assertEquals(read(section.mode), 'advanced');
  assertEquals(read(section.persisted), true);
  assertEquals(read(section.updatedAt), 't0');
});

storeTest('keeps the default mode when hydration fails or returns a bad payload', async (h) => {
  for (const response of [new Response(null, { status: 500 }), Response.json({ mode: 'expert' })]) {
    h.onGet = () => response;
    const requestsBefore = h.gets.length;
    const section = getUserInterfacePreferenceSectionStore(KEY, 'advanced');
    await settle();
    assertEquals(h.gets.length, requestsBefore + 1);
    assertEquals(read(section.mode), 'advanced');
    assertEquals(read(section.persisted), false);
    userInterfacePreferencesStore.clearOnAuthChange();
  }
});

storeTest('debounces changes into one PATCH with the acknowledged timestamp', async (h) => {
  h.onGet = () => reply('basic', 't0');
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();

  section.mode.set('advanced');
  await h.timers.advance(200);
  section.mode.set('basic');
  section.mode.update(() => 'advanced');
  await h.timers.advance(299);
  assertEquals(h.patches, []);

  await h.timers.advance(1);
  assertEquals(h.patches, [{ section_key: KEY, mode: 'advanced', expected_updated_at: 't0' }]);
  assertEquals(read(section.mode), 'advanced');
  assertEquals(read(section.updatedAt), 't1');
  assertEquals(read(section.isSyncing), false);
});

storeTest('sends nothing when the mode returns to the acknowledged value', async (h) => {
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  section.mode.set('advanced');
  section.mode.set('basic');
  await h.timers.advance(5_000);
  assertEquals(h.patches, []);
});

storeTest('retries server errors after 300, 600 and 1200 ms, then reverts and warns', async (h) => {
  const attempts: number[] = [];
  h.onPatch = () => {
    attempts.push(h.timers.now);
    return new Response(null, { status: 503 });
  };
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  section.mode.set('advanced');
  await h.timers.advance(300);
  assertEquals(read(section.isSyncing), true);
  await h.timers.advance(10_000);

  assertEquals(attempts, [300, 600, 1200, 2400]);
  assertEquals(read(section.mode), 'basic');
  assertEquals(read(section.isSyncing), false);
  assertEquals(alerts, [
    ['warning', `Unable to sync disclosure preferences for section "${KEY}". Changes may revert if offline.`],
  ]);
});

storeTest('does not retry a conflict', async (h) => {
  h.onPatch = () => new Response(null, { status: 409 });
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  section.mode.set('advanced');
  await h.timers.advance(10_000);

  assertEquals(h.patches.length, 1);
  assertEquals(read(section.mode), 'basic');
  assertEquals(alerts.length, 1);
});

storeTest('drops the cached section without an alert or retry on 401', async (h) => {
  h.onPatch = () => new Response(null, { status: 401 });
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  section.mode.set('advanced');
  await h.timers.advance(10_000);
  assertEquals(h.patches.length, 1);
  assertEquals(alerts, []);

  getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  assertEquals(h.gets.length, 2);
});

storeTest('shares one section between components and flushes on the last cleanup', async (h) => {
  const first = getUserInterfacePreferenceSectionStore(KEY);
  const second = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  assertEquals(h.gets.length, 1);

  first.mode.set('advanced');
  assertEquals(read(second.mode), 'advanced');
  first.cleanup();
  assertEquals(h.patches.length, 0);
  second.cleanup();
  assertEquals(h.patches.length, 1);
  await settle();

  getUserInterfacePreferenceSectionStore(KEY);
  assertEquals(h.gets.length, 2);
  await settle();
});

storeTest('clearOnAuthChange cancels the pending write and forgets the section', async (h) => {
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  section.mode.set('advanced');
  userInterfacePreferencesStore.clearOnAuthChange();
  await h.timers.advance(5_000);
  assertEquals(h.patches, []);

  const next = getUserInterfacePreferenceSectionStore(KEY);
  assertEquals(read(next.mode), 'basic');
  await settle();
});

storeTest('refresh re-reads the section', async (h) => {
  const section = getUserInterfacePreferenceSectionStore(KEY);
  await settle();
  h.onGet = () => reply('advanced', 't2');
  await section.refresh();
  assertEquals(read(section.mode), 'advanced');
  assertEquals(read(section.updatedAt), 't2');
});

storeTest('rejects malformed section keys', async (h) => {
  assertThrows(() => getUserInterfacePreferenceSectionStore('not a key' as SectionKey), Error, 'format');
  assert(h.gets.length === 0);
  await settle();
});
