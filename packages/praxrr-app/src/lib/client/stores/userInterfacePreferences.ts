import { browser } from '$app/env';
import { get, type Readable, type Writable } from 'svelte/store';
import type { SectionKey, UiPreferenceMode } from '#shared/disclosure/sectionKeys.ts';
import { createDebouncedSectionSync } from './sectionDebouncedSync.ts';

const UI_PREFERENCE_ENDPOINT = '/api/v1/ui-preferences';

interface UserInterfacePreferenceRecord {
  sectionKey: string;
  mode: UiPreferenceMode;
  updatedAt: string | null;
  persisted: boolean;
}

interface UserInterfacePreferenceStore {
  section: (sectionKey: SectionKey, defaultMode?: UiPreferenceMode) => UserInterfaceSectionPreferenceStore;
  /** Clear all section cache and timers. Call on logout or when auth identity changes so another user does not inherit cached preferences. */
  clearOnAuthChange: () => void;
}

interface UserInterfaceSectionPreferenceStore {
  readonly mode: Writable<UiPreferenceMode>;
  readonly persisted: Readable<boolean>;
  readonly isSyncing: Readable<boolean>;
  readonly updatedAt: Readable<string | null>;
  readonly refresh: () => Promise<void>;
  readonly cleanup: () => void;
}

type UiPreferencePayload = {
  section_key: string;
  mode: UiPreferenceMode;
  updated_at: string | null;
  persisted: boolean;
};

const isUiPreferenceMode = (value: unknown): value is UiPreferenceMode => {
  return value === 'basic' || value === 'advanced';
};

const isPreferenceRecord = (value: unknown): value is UiPreferencePayload => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    typeof record.section_key === 'string' &&
    isUiPreferenceMode(record.mode) &&
    (record.updated_at === null || typeof record.updated_at === 'string') &&
    typeof record.persisted === 'boolean'
  );
};

const toRecord = (response: UiPreferencePayload): UserInterfacePreferenceRecord => ({
  sectionKey: response.section_key,
  mode: response.mode,
  updatedAt: response.updated_at,
  persisted: response.persisted,
});

const buildQueryUrl = (sectionKey: SectionKey): string => {
  const params = new URLSearchParams({ section_key: sectionKey, strict: 'false' });
  return `${UI_PREFERENCE_ENDPOINT}?${params.toString()}`;
};

const parsePreferenceResponse = async (response: Response): Promise<UserInterfacePreferenceRecord> => {
  const payload = await response.json();

  if (!isPreferenceRecord(payload)) {
    throw new Error('Invalid preference payload');
  }

  return toRecord(payload);
};

const sectionSync = createDebouncedSectionSync<UiPreferenceMode, UserInterfacePreferenceRecord>({
  authRequiredMessage: 'Authentication required to sync preferences',
  hydrateFailureLog: 'Failed to hydrate UI preference section',
  persistFailureLog: 'Failed to persist UI preference section',
  persistAlert: (sectionKey) =>
    `Unable to sync disclosure preferences for section "${sectionKey}". Changes may revert if offline.`,
  buildQueryUrl,
  parseResponse: parsePreferenceResponse,
  extractSyncFields: (record) => ({
    value: record.mode,
    updatedAt: record.updatedAt,
    persisted: record.persisted,
  }),
  writeRequest: (sectionKey, mode, expectedUpdatedAt) =>
    fetch(UI_PREFERENCE_ENDPOINT, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        section_key: sectionKey,
        mode,
        expected_updated_at: expectedUpdatedAt,
      }),
    }),
});

const createSectionStore = (
  sectionKey: string,
  defaultMode: UiPreferenceMode = 'basic'
): UserInterfaceSectionPreferenceStore => {
  const resolved = sectionSync.parseSectionKey(sectionKey);
  let state = sectionSync.sectionStates.get(resolved);

  if (!state) {
    state = sectionSync.createSectionState(resolved, defaultMode);
    sectionSync.sectionStates.set(resolved, state);
    void sectionSync.hydrate(state);
  }

  state.refCount += 1;

  const setMode = (mode: UiPreferenceMode): void => {
    sectionSync.setPendingValue(state, mode);
  };

  const updateMode = (updater: (value: UiPreferenceMode) => UiPreferenceMode): void => {
    setMode(updater(get(state.valueStore)));
  };

  const refresh = async (): Promise<void> => {
    if (!browser) {
      return;
    }

    await sectionSync.hydrate(state);
  };

  const writablePreference: Writable<UiPreferenceMode> = {
    subscribe: state.valueStore.subscribe,
    set: setMode,
    update: updateMode,
  };

  const cleanup = (): void => {
    sectionSync.decrementRefAndCleanup(state);
  };

  return {
    mode: writablePreference,
    persisted: {
      subscribe: state.persisted.subscribe,
    },
    isSyncing: {
      subscribe: state.isSyncing.subscribe,
    },
    updatedAt: {
      subscribe: state.updatedAt.subscribe,
    },
    refresh,
    cleanup,
  };
};

const createUserInterfacePreferencesStore = (): UserInterfacePreferenceStore => ({
  section: createSectionStore,
  clearOnAuthChange: sectionSync.clearOnAuthChange,
});

export const userInterfacePreferencesStore = createUserInterfacePreferencesStore();

export const getUserInterfacePreferenceSectionStore = (
  sectionKey: SectionKey,
  defaultMode: UiPreferenceMode = 'basic'
): UserInterfaceSectionPreferenceStore => {
  return userInterfacePreferencesStore.section(sectionKey, defaultMode);
};
