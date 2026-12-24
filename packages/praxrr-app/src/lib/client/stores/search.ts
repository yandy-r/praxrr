/**
 * Search store for managing search state
 */

import { writable, derived, get } from 'svelte/store';
import { browser } from '$app/env';

interface SearchState {
  query: string;
  isActive: boolean;
}

interface SearchStoreConfig {
  debounceMs?: number;
}

const persistentStores = new Map<string, SearchStore>();

export function createSearchStore(config: SearchStoreConfig = {}) {
  const { debounceMs = 300 } = config;

  const state = writable<SearchState>({
    query: '',
    isActive: false,
  });

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Derived store for the debounced query
  const debouncedQuery = writable('');

  function setQuery(query: string) {
    state.update((s) => ({ ...s, query, isActive: query.length > 0 }));

    // Debounce the query update
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debouncedQuery.set(query);
    }, debounceMs);
  }

  function clear() {
    state.set({
      query: '',
      isActive: false,
    });
    debouncedQuery.set('');
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
  }

  // Helper function to filter an array of items
  function filterItems<T extends object>(items: T[], searchFields: (keyof T)[]): T[] {
    const currentState = get(state);
    const query = get(debouncedQuery);

    if (!currentState.isActive || !query) {
      return items;
    }

    const needle = query.toLowerCase();
    return items.filter((item) =>
      searchFields.some((field) =>
        String(item[field] ?? '')
          .toLowerCase()
          .includes(needle)
      )
    );
  }

  // Derived store for easy access to whether search is active
  const isActive = derived(state, ($state) => $state.isActive);

  return {
    subscribe: state.subscribe,
    debouncedQuery: { subscribe: debouncedQuery.subscribe },
    isActive: { subscribe: isActive.subscribe },
    setQuery,
    clear,
    filterItems,
  };
}

export type SearchStore = ReturnType<typeof createSearchStore>;

export function getPersistentSearchStore(key: string, config: SearchStoreConfig = {}): SearchStore {
  const existing = persistentStores.get(key);
  if (existing) return existing;

  const store = createSearchStore(config);
  if (browser) {
    const saved = localStorage.getItem(key);
    if (saved) {
      store.setQuery(saved);
    }
    store.subscribe((state) => {
      if (state.query) {
        localStorage.setItem(key, state.query);
      } else {
        localStorage.removeItem(key);
      }
    });
  }

  persistentStores.set(key, store);
  return store;
}
