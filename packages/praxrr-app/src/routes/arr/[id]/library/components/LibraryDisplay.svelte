<script lang="ts">
  import type { SearchStore } from '#stores/search.ts';
  import type { LidarrLibraryItem, RadarrLibraryItem, SonarrEpisodeItem, SonarrLibraryItem } from '#utils/arr/types.ts';
  import type { ActiveFilter, FilterField, FilterOperator } from '../libraryApi';
  import { AlertTriangle, Film, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-svelte';
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import LibraryActionBar from './LibraryActionBar.svelte';
  import MovieRow from './MovieRow.svelte';
  import MovieRowSkeleton from './MovieRowSkeleton.svelte';
  import SeriesRow from './SeriesRow.svelte';
  import SeriesRowSkeleton from './SeriesRowSkeleton.svelte';
  import SeasonTable from './SeasonTable.svelte';
  import {
    RADARR_TOGGLEABLE_COLUMNS,
    type RadarrToggleableColumn,
    loadRadarrColumnVisibility,
    saveRadarrColumnVisibility,
    radarrColumnLabels,
    SONARR_TOGGLEABLE_COLUMNS,
    type SonarrToggleableColumn,
    loadSonarrColumnVisibility,
    saveSonarrColumnVisibility,
    sonarrColumnLabels,
    LIDARR_TOGGLEABLE_COLUMNS,
    type LidarrToggleableColumn,
    loadLidarrColumnVisibility,
    saveLidarrColumnVisibility,
    lidarrColumnLabels,
    allRadarrColumns,
    radarrDefaultSort,
    radarrSkeletonData,
    allSonarrColumns,
    sonarrDefaultSort,
    sonarrSkeletonData,
    allLidarrColumns,
    lidarrDefaultSort,
    lidarrSkeletonData,
  } from '../libraryColumns';
  import AlbumCell from './AlbumCell.svelte';
  import { formatShortDate } from '#lib/client/utils/format.ts';

  export let libraryUnavailableMessage: string | null;
  export let libraryError: string | null;
  export let loading: boolean;
  export let searchStore: SearchStore;
  export let activeFilters: ActiveFilter[];
  export let uniqueQualities: string[];
  export let uniqueProfiles: string[];
  export let toggleFilter: (
    field: FilterField,
    operator: FilterOperator,
    value: string | number | boolean,
    label: string
  ) => void;
  export let handleRefresh: () => Promise<void>;
  export let instanceUrl: string;
  export let page: number;
  export let pageSize: number;
  export let totalRecords: number;
  export let totalPages: number;
  export let hasNext: boolean;
  export let supportsLibraryWorkflow: boolean;
  export let handlePreviousPage: () => void;
  export let handleNextPage: () => void;
  export let handlePageSizeChange: (pageSize: number) => void;
  export let instanceType: string;
  export let isRadarr: boolean;
  export let isSonarr: boolean;
  export let isLidarr: boolean;
  export let library: RadarrLibraryItem[] | SonarrLibraryItem[] | LidarrLibraryItem[];
  export let allMoviesWithFiles: RadarrLibraryItem[];
  export let hasSearchQuery: boolean;
  export let moviesWithFiles: RadarrLibraryItem[];
  export let baseUrl: string;
  export let sonarrLibrary: SonarrLibraryItem[];
  export let filteredSeries: SonarrLibraryItem[];
  export let sonarrExpandedRows: Set<string | number>;
  export let episodeLoadingSet: Set<number>;
  export let episodesBySeriesAndSeason: Map<number, Map<number, SonarrEpisodeItem[]>>;
  export let lidarrLibrary: LidarrLibraryItem[];
  export let filteredAlbums: LidarrLibraryItem[];
  export let currentPageStart: number;
  export let currentPageEnd: number;
  export let totalRecordCount: number;
  export let hasMorePages: boolean;

  let radarrVisibleColumns = loadRadarrColumnVisibility();

  function toggleRadarrColumn(key: string) {
    const colKey = key as RadarrToggleableColumn;
    if (radarrVisibleColumns.has(colKey)) {
      radarrVisibleColumns.delete(colKey);
    } else {
      radarrVisibleColumns.add(colKey);
    }
    radarrVisibleColumns = radarrVisibleColumns;
    saveRadarrColumnVisibility(radarrVisibleColumns);
  }

  let sonarrVisibleColumns = loadSonarrColumnVisibility();

  function toggleSonarrColumn(key: string) {
    const colKey = key as SonarrToggleableColumn;
    if (sonarrVisibleColumns.has(colKey)) {
      sonarrVisibleColumns.delete(colKey);
    } else {
      sonarrVisibleColumns.add(colKey);
    }
    sonarrVisibleColumns = sonarrVisibleColumns;
    saveSonarrColumnVisibility(sonarrVisibleColumns);
  }

  let lidarrVisibleColumns = loadLidarrColumnVisibility();

  function toggleLidarrColumn(key: string) {
    const colKey = key as LidarrToggleableColumn;
    if (lidarrVisibleColumns.has(colKey)) {
      lidarrVisibleColumns.delete(colKey);
    } else {
      lidarrVisibleColumns.add(colKey);
    }
    lidarrVisibleColumns = lidarrVisibleColumns;
    saveLidarrColumnVisibility(lidarrVisibleColumns);
  }

  $: activeToggleableColumns = isRadarr
    ? RADARR_TOGGLEABLE_COLUMNS
    : isSonarr
      ? SONARR_TOGGLEABLE_COLUMNS
      : LIDARR_TOGGLEABLE_COLUMNS;
  $: activeColumnLabels = isRadarr ? radarrColumnLabels : isSonarr ? sonarrColumnLabels : lidarrColumnLabels;
  $: activeVisibleColumns = isRadarr
    ? new Set([...radarrVisibleColumns])
    : isSonarr
      ? new Set([...sonarrVisibleColumns])
      : new Set([...lidarrVisibleColumns]);

  function toggleColumn(key: string) {
    if (isRadarr) {
      toggleRadarrColumn(key);
    } else if (isSonarr) {
      toggleSonarrColumn(key);
    } else {
      toggleLidarrColumn(key);
    }
  }

  $: radarrColumns = allRadarrColumns.filter(
    (col) =>
      col.key === 'title' ||
      col.key === 'qualityProfileName' ||
      radarrVisibleColumns.has(col.key as RadarrToggleableColumn)
  );

  $: sonarrColumns = allSonarrColumns.filter(
    (col) =>
      col.key === 'title' ||
      col.key === 'qualityProfileName' ||
      sonarrVisibleColumns.has(col.key as SonarrToggleableColumn)
  );

  $: lidarrColumns = allLidarrColumns.filter(
    (col) =>
      col.key === 'title' ||
      col.key === 'qualityProfileName' ||
      lidarrVisibleColumns.has(col.key as LidarrToggleableColumn)
  );
</script>

<div class="mt-6 space-y-6">
  {#if libraryUnavailableMessage}
    <div class="rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
      <div class="flex items-center gap-3">
        <Film class="h-5 w-5 text-neutral-400" />
        <div>
          <h3 class="font-medium text-neutral-900 dark:text-neutral-50">Library view not available</h3>
          <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {libraryUnavailableMessage}
          </p>
        </div>
      </div>
    </div>
  {:else if libraryError && !loading}
    <div class="rounded-lg border border-red-200 bg-red-50 p-6 dark:border-red-800 dark:bg-red-950/40">
      <div class="flex items-center gap-3">
        <AlertTriangle class="h-5 w-5 text-red-600 dark:text-red-400" />
        <div>
          <h3 class="font-medium text-red-800 dark:text-red-200">Failed to load library</h3>
          <p class="mt-1 text-sm text-red-600 dark:text-red-400">{libraryError}</p>
        </div>
      </div>
    </div>
  {:else}
    <LibraryActionBar
      {searchStore}
      visibleColumns={activeVisibleColumns}
      toggleableColumns={activeToggleableColumns}
      columnLabels={activeColumnLabels}
      {activeFilters}
      uniqueQualities={loading ? [] : uniqueQualities}
      uniqueProfiles={loading ? [] : uniqueProfiles}
      onToggleColumn={toggleColumn}
      onToggleFilter={toggleFilter}
      onRefresh={handleRefresh}
      openUrl={instanceUrl}
      {page}
      {pageSize}
      {totalRecords}
      {totalPages}
      {hasNext}
      isPaginationLoading={loading}
      disablePaginationControls={loading || !supportsLibraryWorkflow}
      onPreviousPage={handlePreviousPage}
      onNextPage={handleNextPage}
      onChangePageSize={handlePageSizeChange}
      {instanceType}
    />

    {#if isRadarr}
      <!-- ============================================================ -->
      <!-- Radarr Library -->
      <!-- ============================================================ -->
      {#if allMoviesWithFiles.length === 0 && !loading && activeFilters.length === 0 && !hasSearchQuery}
        <div class="rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
          <div class="flex items-center gap-3">
            <Film class="h-5 w-5 text-neutral-400" />
            <div>
              <h3 class="font-medium text-neutral-900 dark:text-neutral-50">No movies with files</h3>
              <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                This library has {library.length} movies but none have downloaded files yet.
              </p>
            </div>
          </div>
        </div>
      {:else}
        <div class="transition-all duration-300 {loading ? 'opacity-60' : 'opacity-100'}">
          <ExpandableTable
            columns={radarrColumns}
            data={loading ? radarrSkeletonData : moviesWithFiles}
            getRowId={(row) => row.id}
            compact={true}
            defaultSort={radarrDefaultSort}
            responsive
            emptyMessage={activeFilters.length > 0 || hasSearchQuery
              ? 'No movies match the current filters'
              : 'No movies with files'}
          >
            <svelte:fragment slot="cell" let:row let:column>
              {#if loading}
                <MovieRowSkeleton {column} />
              {:else}
                <MovieRow {row} {column} mode="cell" />
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="actions" let:row>
              {#if !loading && row.tmdbId}
                <a
                  href="{baseUrl}/movie/{row.tmdbId}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-neutral-300 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                  title="Open in Radarr"
                  on:click|stopPropagation
                >
                  <ExternalLink size={14} />
                </a>
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="expanded" let:row>
              {#if !loading}
                <MovieRow {row} column={allRadarrColumns[0]} mode="expanded" />
              {/if}
            </svelte:fragment>
          </ExpandableTable>
        </div>
      {/if}
    {:else if isSonarr}
      <!-- ============================================================ -->
      <!-- Sonarr Library -->
      <!-- ============================================================ -->
      {#if sonarrLibrary.length === 0 && !loading && activeFilters.length === 0 && !hasSearchQuery}
        <div class="rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
          <div class="flex items-center gap-3">
            <Film class="h-5 w-5 text-neutral-400" />
            <div>
              <h3 class="font-medium text-neutral-900 dark:text-neutral-50">No series found</h3>
              <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                This Sonarr instance has no series in its library.
              </p>
            </div>
          </div>
        </div>
      {:else}
        <div class="transition-all duration-300 {loading ? 'opacity-60' : 'opacity-100'}">
          <ExpandableTable
            columns={sonarrColumns}
            data={loading ? sonarrSkeletonData : filteredSeries}
            getRowId={(row) => row.id}
            compact={true}
            defaultSort={sonarrDefaultSort}
            responsive
            flushExpanded
            bind:expandedRows={sonarrExpandedRows}
            emptyMessage={activeFilters.length > 0 || hasSearchQuery
              ? 'No series match the current filters'
              : 'No series found'}
          >
            <svelte:fragment slot="cell" let:row let:column>
              {#if loading}
                <SeriesRowSkeleton {column} />
              {:else}
                <SeriesRow {row} {column} />
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="actions" let:row>
              {#if !loading && row.tvdbId}
                <a
                  href="{baseUrl}/series/{row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-neutral-300 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                  title="Open in Sonarr"
                  on:click|stopPropagation
                >
                  <ExternalLink size={14} />
                </a>
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="expanded" let:row>
              {#if !loading}
                {@const seriesId = row.id}
                {@const isEpisodeLoading = episodeLoadingSet.has(seriesId)}
                {@const episodesBySeasonNumber = episodesBySeriesAndSeason.get(seriesId) ?? new Map()}

                {#if isEpisodeLoading}
                  <div class="flex items-center gap-2 p-4 text-sm text-neutral-500 dark:text-neutral-400">
                    <div
                      class="border-t-accent-500 h-4 w-4 animate-spin rounded-full border-2 border-neutral-300"
                    ></div>
                    Loading episodes...
                  </div>
                {:else}
                  <div class="p-4">
                    <SeasonTable seasons={row.seasons} {episodesBySeasonNumber} />
                  </div>
                {/if}
              {/if}
            </svelte:fragment>
          </ExpandableTable>
        </div>
      {/if}
    {:else if isLidarr}
      <!-- ============================================================ -->
      <!-- Lidarr Library -->
      <!-- ============================================================ -->
      {#if lidarrLibrary.length === 0 && !loading && activeFilters.length === 0 && !hasSearchQuery}
        <div class="rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
          <div class="flex items-center gap-3">
            <Film class="h-5 w-5 text-neutral-400" />
            <div>
              <h3 class="font-medium text-neutral-900 dark:text-neutral-50">No albums found</h3>
              <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                This Lidarr instance has no albums in its library.
              </p>
            </div>
          </div>
        </div>
      {:else}
        <div class="transition-all duration-300 {loading ? 'opacity-60' : 'opacity-100'}">
          <ExpandableTable
            columns={lidarrColumns}
            data={loading ? lidarrSkeletonData : filteredAlbums}
            getRowId={(row) => row.id}
            compact={true}
            defaultSort={lidarrDefaultSort}
            responsive
            emptyMessage={activeFilters.length > 0 || hasSearchQuery
              ? 'No albums match the current filters'
              : 'No albums found'}
          >
            <svelte:fragment slot="cell" let:row let:column>
              <AlbumCell {row} {column} {loading} />
            </svelte:fragment>

            <svelte:fragment slot="actions" let:row>
              {#if !loading && row.foreignArtistId}
                <a
                  href="{baseUrl}/artist/{row.foreignArtistId}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-neutral-300 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                  title="Open in Lidarr"
                  on:click|stopPropagation
                >
                  <ExternalLink size={14} />
                </a>
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="expanded" let:row>
              {#if !loading}
                <div class="flex flex-wrap items-center gap-2 p-4">
                  <Badge variant="neutral" mono>{row.artistName}</Badge>
                  {#if row.albumType}
                    <Badge variant="neutral" mono>{row.albumType}</Badge>
                  {/if}
                  {#if row.releaseDate}
                    <Badge variant="neutral" mono>{formatShortDate(row.releaseDate, '-')}</Badge>
                  {/if}
                </div>
              {/if}
            </svelte:fragment>
          </ExpandableTable>
        </div>
      {/if}
    {/if}
  {/if}
  <nav
    aria-label="Library pagination"
    class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-center sm:gap-3"
  >
    <p role="status" aria-live="polite" aria-atomic="true" class="text-sm text-neutral-600 dark:text-neutral-400">
      Showing {currentPageStart}-{currentPageEnd} of {totalRecordCount} records
    </p>
    <div class="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
      <button
        type="button"
        aria-label="Previous page"
        disabled={loading || page <= 1 || !supportsLibraryWorkflow}
        on:click={handlePreviousPage}
        class="rounded px-3 py-1.5 text-sm transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-neutral-700"
      >
        <ChevronLeft size={16} class="inline-block" />
        Previous
      </button>
      <span class="text-sm text-neutral-600 dark:text-neutral-400">Page {page} of {Math.max(1, totalPages)}</span>
      <button
        type="button"
        aria-label="Next page"
        disabled={loading || !hasMorePages || !supportsLibraryWorkflow}
        on:click={handleNextPage}
        class="rounded px-3 py-1.5 text-sm transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-neutral-700"
      >
        Next
        <ChevronRight size={16} class="inline-block" />
      </button>
    </div>
  </nav>
</div>
