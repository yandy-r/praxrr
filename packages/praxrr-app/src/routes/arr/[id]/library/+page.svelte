<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as pageStore } from '#stores/page.ts';
  import { browser } from '$app/env';
  import type { PageData } from './$types';
  import type { RadarrLibraryItem, SonarrLibraryItem, SonarrEpisodeItem, LidarrLibraryItem } from '#utils/arr/types.ts';
  import { getPersistentSearchStore, type SearchStore } from '#stores/search.ts';
  import { libraryCache } from '#stores/libraryCache.ts';
  import { isArrAppType, supportsArrWorkflow } from '#shared/arr/capabilities.ts';
  import { resolveInstanceBrowserUrl } from '#shared/arr/instanceUrl.ts';
  import {
    buildLibraryUrl,
    DEFAULT_LIBRARY_PAGE,
    DEFAULT_LIBRARY_PAGE_SIZE,
    type LibraryApiResponse,
    parsePositiveInt,
    parseMetadataBoolean,
    readLibraryResponseMetadata,
    getFilterSignature,
    normalizeLibraryQuery,
    getLibraryUnsupportedMessage,
    getLibraryErrorMessage,
    isUnsupportedLibraryError,
    type FilterOperator,
    type FilterField,
    type ActiveFilter,
  } from './libraryApi';
  import LibraryDisplay from './components/LibraryDisplay.svelte';

  export let data: PageData;

  $: instance = data?.instance;
  $: instanceId = instance?.id ?? null;
  $: instanceType = instance?.type ?? '';
  $: instanceName = instance?.name ?? 'Arr';
  $: instanceUrl = resolveInstanceBrowserUrl({
    url: instance?.url ?? '',
    external_url: instance?.external_url ?? null,
  }).replace(/\/$/, '');
  $: appType = instanceType && isArrAppType(instanceType) ? instanceType : null;
  $: supportsLibraryWorkflow = appType ? supportsArrWorkflow(appType, 'library') : false;
  $: isRadarr = instanceType === 'radarr';
  $: isSonarr = instanceType === 'sonarr';
  $: isLidarr = instanceType === 'lidarr';

  let searchStore: SearchStore;
  $: searchStore = getPersistentSearchStore(`arrLibrarySearch:${instanceId ?? 'unknown'}`, {
    debounceMs: 150,
  });

  let activeSearchQuery: string | undefined = undefined;
  $: activeSearchQuery = normalizeLibraryQuery($searchStore.query);

  const buildLibraryRequestContext = (params?: { page?: number; pageSize?: number; query?: string }) => ({
    page: params?.page ?? page,
    pageSize: params?.pageSize ?? pageSize,
    query: params?.query ?? activeSearchQuery,
  });

  const requestToLibraryCacheKey = (
    targetInstanceId: number,
    params?: { page?: number; pageSize?: number; query?: string }
  ) => libraryCache.buildKey(targetInstanceId, buildLibraryRequestContext(params));
  const updateUrlParams = (updates: { page?: number; pageSize?: number }) => {
    if (!browser || !instanceId) {
      return;
    }

    const currentUrl = new URL($pageStore.url.href);
    const url = new URL(currentUrl);
    if (updates.page === undefined) {
      url.searchParams.delete('page');
    } else {
      url.searchParams.set('page', String(updates.page));
    }

    if (updates.pageSize === undefined) {
      url.searchParams.delete('pageSize');
    } else {
      url.searchParams.set('pageSize', String(updates.pageSize));
    }

    if (url.toString() === currentUrl.toString()) {
      return;
    }

    goto(url.toString(), {
      replace: true,
      // Kit 3 replaced noScroll/keepFocus with `reset`.
      reset: false,
      refreshAll: true,
    });
  };

  const syncPaginationFromUrl = (target: URL) => {
    const nextPage = parsePositiveInt(target.searchParams.get('page'), DEFAULT_LIBRARY_PAGE);
    const nextPageSize = parsePositiveInt(target.searchParams.get('pageSize'), DEFAULT_LIBRARY_PAGE_SIZE);
    const nextQuery = target.searchParams.get('query');

    if (nextQuery !== null && normalizeLibraryQuery($searchStore.query) !== normalizeLibraryQuery(nextQuery)) {
      searchStore.setQuery(nextQuery);
    }

    if (nextPageSize !== pageSize && nextPage !== DEFAULT_LIBRARY_PAGE) {
      pageSize = nextPageSize;
      page = DEFAULT_LIBRARY_PAGE;
      updateUrlParams({ page, pageSize });
      return;
    }

    if (nextPageSize !== pageSize) {
      pageSize = nextPageSize;
    }

    if (nextPage !== page) {
      page = nextPage;
    }
  };

  let page = DEFAULT_LIBRARY_PAGE;
  let pageSize = DEFAULT_LIBRARY_PAGE_SIZE;
  let totalRecords = 0;
  let totalPages = 0;
  let hasNext = false;
  $: totalRecordCount = Math.max(0, totalRecords);
  $: currentPageStart = totalRecordCount > 0 ? (page - 1) * pageSize + 1 : 0;
  $: currentPageEnd = totalRecordCount > 0 ? Math.min(page * pageSize, totalRecordCount) : 0;
  $: hasMorePages = page < totalPages || hasNext;

  let lastLibraryRequestKey = '';
  let lastFilterSignature: string | null = null;

  let library: RadarrLibraryItem[] | SonarrLibraryItem[] | LidarrLibraryItem[] = [];
  let libraryError: string | null = null;
  let libraryCapabilityError: string | null = null;
  let profilesByDatabase: { databaseId: number; databaseName: string; profiles: string[] }[] = [];
  let loading = true;
  let refreshing = false;

  $: defaultUnsupportedLibraryMessage = getLibraryUnsupportedMessage(instanceType);
  $: libraryUnavailableMessage = !supportsLibraryWorkflow ? defaultUnsupportedLibraryMessage : libraryCapabilityError;

  async function fetchLibrary(force = false) {
    if (!browser) {
      return;
    }

    if (!instanceId) {
      library = [];
      profilesByDatabase = [];
      libraryError = null;
      libraryCapabilityError = null;
      loading = false;
      refreshing = false;
      return;
    }

    if (!supportsLibraryWorkflow) {
      library = [];
      profilesByDatabase = [];
      libraryError = null;
      libraryCapabilityError = null;
      loading = false;
      refreshing = false;
      return;
    }

    libraryCapabilityError = null;
    const request = buildLibraryRequestContext();

    if (!force) {
      const cachedEntry = libraryCache.get(instanceId, request);
      if (cachedEntry) {
        library = cachedEntry.data;
        profilesByDatabase = cachedEntry.profilesByDatabase;
        page = cachedEntry.query.page;
        pageSize = cachedEntry.query.pageSize;
        totalRecords = cachedEntry.totalRecords;
        totalPages = cachedEntry.totalPages;
        hasNext = cachedEntry.hasNext;
        libraryError = null;
        libraryCapabilityError = null;
        loading = false;
        refreshing = false;
        return;
      }
    }

    const requestUrl = buildLibraryUrl(instanceId, request);

    if (force) {
      libraryCache.invalidate(instanceId);
    }

    // Fetch from API
    try {
      if (force) {
        await fetch(`${requestUrl}`, { method: 'DELETE' });
      }

      const response = await fetch(requestUrl);
      if (!response.ok) {
        const message = await getLibraryErrorMessage(response);
        if (isUnsupportedLibraryError(response.status, message)) {
          library = [];
          profilesByDatabase = [];
          libraryError = null;
          libraryCapabilityError = defaultUnsupportedLibraryMessage;
          return;
        }
        throw new Error(message);
      }

      const result = (await response.json()) as LibraryApiResponse;
      switch (result.type) {
        case 'radarr':
          library = result.items;
          break;
        case 'sonarr':
          library = result.items;
          break;
        case 'lidarr':
          library = result.items;
          break;
      }
      libraryError = null;
      libraryCapabilityError = null;
      profilesByDatabase = result.profilesByDatabase;
      const nextPage = readLibraryResponseMetadata(result.page, request.page);
      const nextPageSize = readLibraryResponseMetadata(result.pageSize, request.pageSize);
      const nextTotalRecords = readLibraryResponseMetadata(result.totalRecords, 0);
      const nextTotalPages = readLibraryResponseMetadata(result.totalPages, 0);
      const nextHasNext = parseMetadataBoolean(result.hasNext, false);
      page = nextPage;
      pageSize = nextPageSize;
      totalRecords = nextTotalRecords;
      totalPages = nextTotalPages;
      hasNext = nextHasNext;
      libraryCache.set(instanceId, result.items, result.profilesByDatabase, request, {
        totalRecords: nextTotalRecords,
        totalPages: nextTotalPages,
        hasNext: nextHasNext,
      });
    } catch (err) {
      libraryError = err instanceof Error ? err.message : 'Failed to fetch library';
      libraryCapabilityError = null;
    } finally {
      loading = false;
      refreshing = false;
    }
  }

  async function handleRefresh() {
    if (!instanceId) {
      return;
    }

    refreshing = true;
    libraryCache.invalidate(instanceId);
    // Clear episode cache on refresh too
    if (isSonarr) {
      episodeCache = new Map();
      episodeLoadingSet = new Set();
    }
    await fetchLibrary(true);
  }

  function handlePreviousPage() {
    if (loading || page <= 1) {
      return;
    }

    updateUrlParams({ page: page - 1 });
  }

  function handleNextPage() {
    if (loading || !hasMorePages) {
      return;
    }

    updateUrlParams({ page: page + 1 });
  }

  function handlePageSizeChange(nextSize: number) {
    if (nextSize <= 0) {
      return;
    }

    updateUrlParams({ pageSize: nextSize, page: 1 });
  }

  let currentInstanceId: number | null = null;

  $: if (browser) {
    syncPaginationFromUrl(new URL($pageStore.url.href));
  }

  $: {
    const filterSignature = `${activeSearchQuery ?? ''}|${getFilterSignature(activeFilters)}`;
    if (lastFilterSignature === null) {
      lastFilterSignature = filterSignature;
    } else if (filterSignature !== lastFilterSignature) {
      lastFilterSignature = filterSignature;
      if (page !== DEFAULT_LIBRARY_PAGE) {
        page = DEFAULT_LIBRARY_PAGE;
        updateUrlParams({ page, pageSize });
      } else {
        // Force request-key recomputation/fetch when query/filter changes on page 1.
        lastLibraryRequestKey = '';
      }
    }
  }

  $: if (browser && instanceId) {
    const requestKey = requestToLibraryCacheKey(instanceId, { page, pageSize, query: activeSearchQuery });
    if (requestKey !== lastLibraryRequestKey) {
      lastLibraryRequestKey = requestKey;
      fetchLibrary();
    }
  }

  // Refetch if instance changes (navigation between instances)
  $: if (browser && instanceId && instanceId !== currentInstanceId) {
    currentInstanceId = instanceId;
    loading = true;
    lastLibraryRequestKey = '';
    lastFilterSignature = null;
    episodeCache = new Map();
    episodeLoadingSet = new Set();
  }

  let activeFilters: ActiveFilter[] = [];

  // Radarr filters
  $: radarrLibrary = library as RadarrLibraryItem[];
  $: uniqueQualities = isRadarr
    ? [...new Set(radarrLibrary.filter((m) => m.qualityName).map((m) => m.qualityName!))].sort()
    : [];
  $: uniqueProfiles = [
    ...new Set((library as Array<{ qualityProfileName: string }>).map((m) => m.qualityProfileName)),
  ].sort();

  function toggleFilter(field: FilterField, operator: FilterOperator, value: string | number | boolean, label: string) {
    const existingIndex = activeFilters.findIndex((f) => f.field === field && f.value === value);
    if (existingIndex >= 0) {
      activeFilters = activeFilters.filter((_, i) => i !== existingIndex);
    } else {
      activeFilters = [...activeFilters, { field, operator, value, label }];
    }
  }

  function applyFilters<T extends object>(items: T[]): T[] {
    if (activeFilters.length === 0) return items;

    const filtersByField = new Map<FilterField, ActiveFilter[]>();
    for (const filter of activeFilters) {
      const existing = filtersByField.get(filter.field) || [];
      existing.push(filter);
      filtersByField.set(filter.field, existing);
    }

    return items.filter((item) => {
      return [...filtersByField.entries()].every(([field, filters]) => {
        const itemValue = (item as Record<string, unknown>)[field];
        return filters.some((filter) => {
          if (filter.operator === 'eq') return itemValue === filter.value;
          if (filter.operator === 'neq') return itemValue !== filter.value;
          return true;
        });
      });
    });
  }

  $: baseUrl = instanceUrl;
  $: hasSearchQuery = Boolean(activeSearchQuery);

  // Radarr
  $: allMoviesWithFiles = isRadarr ? radarrLibrary.filter((m) => m.hasFile) : [];

  $: moviesWithFiles = (() => {
    if (!isRadarr) return [];
    return applyFilters(allMoviesWithFiles);
  })();

  $: sonarrLibrary = library as SonarrLibraryItem[];

  $: filteredSeries = (() => {
    if (!isSonarr) return [];
    return applyFilters(sonarrLibrary);
  })();

  $: lidarrLibrary = library as LidarrLibraryItem[];

  $: filteredAlbums = (() => {
    if (!isLidarr) return [];
    return applyFilters(lidarrLibrary);
  })();

  let episodeCache: Map<number, SonarrEpisodeItem[]> = new Map();
  let episodeLoadingSet: Set<number> = new Set();

  async function loadEpisodes(seriesId: number) {
    if (!instanceId) return;
    if (episodeCache.has(seriesId) || episodeLoadingSet.has(seriesId)) return;

    episodeLoadingSet.add(seriesId);
    episodeLoadingSet = episodeLoadingSet;

    try {
      const response = await fetch(`/api/v1/arr/library/episodes?instanceId=${instanceId}&seriesId=${seriesId}`);
      if (!response.ok) throw new Error('Failed to fetch episodes');
      const result = await response.json();
      episodeCache.set(seriesId, result.episodes);
      episodeCache = episodeCache;
    } catch (err) {
      console.error(`Failed to load episodes for series ${seriesId}:`, err);
    } finally {
      episodeLoadingSet.delete(seriesId);
      episodeLoadingSet = episodeLoadingSet;
    }
  }

  // Reactive episode grouping - Svelte tracks episodeCache dependency
  $: episodesBySeriesAndSeason = (() => {
    const result = new Map<number, Map<number, SonarrEpisodeItem[]>>();
    for (const [seriesId, episodes] of episodeCache) {
      const seasonMap = new Map<number, SonarrEpisodeItem[]>();
      for (const ep of episodes) {
        const existing = seasonMap.get(ep.seasonNumber) ?? [];
        existing.push(ep);
        seasonMap.set(ep.seasonNumber, existing);
      }
      result.set(seriesId, seasonMap);
    }
    return result;
  })();

  let sonarrExpandedRows: Set<string | number> = new Set();

  // Watch for expansion changes to trigger lazy loading
  $: if (isSonarr && sonarrExpandedRows.size > 0) {
    for (const id of sonarrExpandedRows) {
      const numId = typeof id === 'string' ? parseInt(id) : id;
      loadEpisodes(numId);
    }
  }
</script>

<svelte:head>
  <title>{instanceName} - Library - Praxrr</title>
</svelte:head>

<LibraryDisplay
  {libraryUnavailableMessage}
  {libraryError}
  {loading}
  {searchStore}
  {activeFilters}
  {uniqueQualities}
  {uniqueProfiles}
  {toggleFilter}
  {handleRefresh}
  {instanceUrl}
  {page}
  {pageSize}
  {totalRecords}
  {totalPages}
  {hasNext}
  {supportsLibraryWorkflow}
  {handlePreviousPage}
  {handleNextPage}
  {handlePageSizeChange}
  {instanceType}
  {isRadarr}
  {isSonarr}
  {isLidarr}
  {library}
  {allMoviesWithFiles}
  {hasSearchQuery}
  {moviesWithFiles}
  {baseUrl}
  {sonarrLibrary}
  {filteredSeries}
  bind:sonarrExpandedRows
  {episodeLoadingSet}
  {episodesBySeriesAndSeason}
  {lidarrLibrary}
  {filteredAlbums}
  {currentPageStart}
  {currentPageEnd}
  {totalRecordCount}
  {hasMorePages}
/>
