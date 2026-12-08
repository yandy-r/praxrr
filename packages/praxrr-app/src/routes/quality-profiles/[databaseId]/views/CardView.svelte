<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { QualityProfileTableRow } from '#shared/pcd/display.ts';
  import type { SourceRef } from '#shared/sources/types.ts';
  import { page } from '#stores/page.ts';
  import { BookOpenText, Gauge, Earth, Copy, Download, DatabaseZap, ClipboardCopy } from 'lucide-svelte';
  import CardGrid from '#ui/card/CardGrid.svelte';
  import Card from '#ui/card/Card.svelte';
  import Label from '#ui/label/Label.svelte';
  import SourceBadge from '#ui/badge/SourceBadge.svelte';
  import Button from '#ui/button/Button.svelte';
  import { createProgressiveList } from '#lib/client/utils/progressiveList.ts';
  import LocallyModifiedBadge from '#ui/badge/LocallyModifiedBadge.svelte';
  import { sanitizeHtml } from '#shared/markdown/markdown.ts';

  export let profiles: QualityProfileTableRow[];
  export let availableSources: SourceRef[] = [];
  export let showSourceBadges = false;
  export let currentDatabaseId: number;

  const dispatch = createEventDispatcher<{
    clone: { name: string };
    export: { name: string };
    copy: { name: string };
    clipboard: { name: string };
  }>();

  $: databaseId = $page.params.databaseId;
  $: sourceMap = new Map(availableSources.map((source) => [`${source.type}:${source.id}`, source]));

  const { visibleCount, sentinel, reset, setTotalCount } = createProgressiveList({ pageSize: 30 });
  $: setTotalCount(profiles.length);
  $: {
    void profiles;
    reset();
  }
  $: visibleProfiles = profiles.slice(0, $visibleCount);

  function resolveSource(profile: QualityProfileTableRow): SourceRef | null {
    const fallbackDatabaseId = Number(databaseId);
    const sourceType = profile.sourceType ?? 'pcd';
    const sourceDatabaseId =
      profile.sourceDatabaseId != null
        ? profile.sourceDatabaseId
        : Number.isFinite(fallbackDatabaseId)
          ? fallbackDatabaseId
          : null;

    if (sourceDatabaseId == null) return null;

    const sourceKey = `${sourceType}:${sourceDatabaseId}`;
    const matchedSource = sourceMap.get(sourceKey);
    if (matchedSource) return matchedSource;

    if (sourceType === 'pcd' && profile.sourceDatabaseName) {
      return {
        type: 'pcd',
        id: sourceDatabaseId,
        name: profile.sourceDatabaseName,
      };
    }

    return null;
  }

  function resolveSourceDatabaseId(profile: QualityProfileTableRow): number {
    if (profile.sourceType === 'pcd' && typeof profile.sourceDatabaseId === 'number') {
      return profile.sourceDatabaseId;
    }

    const fallbackDatabaseId = Number(databaseId);
    if (Number.isInteger(fallbackDatabaseId)) {
      return fallbackDatabaseId;
    }

    return currentDatabaseId;
  }

  function isTrashRow(profile: QualityProfileTableRow): boolean {
    return profile.sourceType === 'trash';
  }

  function isEditableRow(profile: QualityProfileTableRow): boolean {
    return !isTrashRow(profile) && resolveSourceDatabaseId(profile) === currentDatabaseId;
  }

  function showLocallyModified(profile: QualityProfileTableRow): boolean {
    return isEditableRow(profile) && profile.locallyModified === true;
  }

  function getCardHref(profile: QualityProfileTableRow): string | undefined {
    if (isTrashRow(profile)) {
      return profile.trashId
        ? `/databases/trash/${profile.sourceDatabaseId}/quality-profiles/${profile.trashId}/`
        : undefined;
    }

    return `/quality-profiles/${resolveSourceDatabaseId(profile)}/${profile.id}/general`;
  }
</script>

<CardGrid flush>
  {#each visibleProfiles as profile}
    <Card hoverable className="relative">
      <a href={getCardHref(profile)} aria-label={profile.name} class="absolute inset-0 rounded-xl"></a>
      <svelte:fragment slot="header">
        <div class="flex items-start justify-between gap-2">
          <div class="flex flex-col">
            <span class="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">{profile.name}</span>
            {#if showLocallyModified(profile)}
              <div class="mt-1">
                <LocallyModifiedBadge />
              </div>
            {/if}
          </div>
          {#if isEditableRow(profile)}
            <div class="relative z-10 flex shrink-0 items-center gap-0.5">
              <Button
                icon={Download}
                size="xs"
                variant="ghost"
                tooltip="Download bundle"
                on:click={() => dispatch('export', { name: profile.name })}
              />
              <Button
                icon={DatabaseZap}
                size="xs"
                variant="ghost"
                tooltip="Copy to database…"
                on:click={() => dispatch('copy', { name: profile.name })}
              />
              <Button
                icon={ClipboardCopy}
                size="xs"
                variant="ghost"
                tooltip="Copy JSON to clipboard"
                on:click={() => dispatch('clipboard', { name: profile.name })}
              />
              <Button
                icon={Copy}
                size="xs"
                variant="ghost"
                tooltip="Clone"
                on:click={() => dispatch('clone', { name: profile.name })}
              />
            </div>
          {/if}
        </div>
      </svelte:fragment>

      <div class="space-y-3">
        {#if profile.tags.length > 0}
          <div class="flex flex-wrap gap-1">
            {#each profile.tags as tag}
              <Label variant="info" size="sm" rounded="md">{tag.name}</Label>
            {/each}
          </div>
        {/if}

        {#if showSourceBadges}
          {@const source = resolveSource(profile)}
          {#if source}
            <SourceBadge
              sourceType={source.type}
              sourceName={source.name}
              arrType={source.type === 'trash' ? source.arrType : null}
            />
          {/if}
        {/if}

        {#if profile.description}
          <div class="description text-xs text-neutral-600 dark:text-neutral-400">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized via $shared/markdown -->
            {@html sanitizeHtml(profile.description)}
          </div>
        {/if}

        <!-- Qualities -->
        <div class="flex flex-wrap items-center gap-1">
          {#each profile.qualities.slice(0, 3) as quality, idx}
            {#if idx > 0}
              <span class="text-xs text-neutral-400">›</span>
            {/if}
            <Label variant={quality.is_upgrade_until ? 'success' : 'secondary'} size="sm" rounded="md" mono>
              {quality.name}
            </Label>
          {/each}
          {#if profile.qualities.length > 3}
            <span class="text-[10px] text-neutral-500 dark:text-neutral-400">
              +{profile.qualities.length - 3} more
            </span>
          {/if}
        </div>
      </div>

      <svelte:fragment slot="footer">
        <div class="flex items-center gap-3 text-xs">
          <div class="flex items-center gap-1">
            <BookOpenText size={12} class="text-neutral-400" />
            <Label variant="secondary" size="sm" rounded="md" mono>{profile.custom_formats.total}</Label>
          </div>
          <div class="flex items-center gap-1">
            <Gauge size={12} class="text-neutral-400" />
            <Label variant="secondary" size="sm" rounded="md" mono>{profile.minimum_custom_format_score}</Label>
          </div>
          <div class="flex items-center gap-1">
            <Earth size={12} class="text-neutral-400" />
            <Label variant="secondary" size="sm" rounded="md">{profile.language ? profile.language.name : 'Any'}</Label>
          </div>
        </div>
      </svelte:fragment>
    </Card>
  {/each}
</CardGrid>
<div use:sentinel></div>

<style>
  .description :global(ul) {
    list-style-type: disc;
    padding-left: 1.5rem;
    margin: 0.5rem 0;
  }

  .description :global(ol) {
    list-style-type: decimal;
    padding-left: 1.5rem;
    margin: 0.5rem 0;
  }

  .description :global(li) {
    margin: 0.25rem 0;
  }

  .description :global(p) {
    margin: 0.5rem 0;
  }

  .description :global(strong) {
    font-weight: 600;
  }
</style>
