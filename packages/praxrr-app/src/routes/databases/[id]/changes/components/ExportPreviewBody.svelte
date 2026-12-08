<script lang="ts">
  // Export preview modal body for the database changes page.
  import type { ExportPreview } from './exportTypes';
  import Badge from '#ui/badge/Badge.svelte';
  import CodeBlock from '#ui/meta/CodeBlock.svelte';
  import { FileText } from 'lucide-svelte';
  import { formatExportedAt } from './changesHelpers';

  export let previewing: boolean;
  export let previewError: string | null;
  export let previewData: ExportPreview | null;
  export let commitMessage: string;
  export let previewOpCount: number;
  export let selectedOpCount: number;
  export let previewSelectionMismatch: boolean;
  export let previewMessageMismatch: boolean;
</script>

{#if previewing}
  <div class="flex items-center gap-3 text-sm text-neutral-600 dark:text-neutral-400">
    <div class="h-4 w-4 animate-spin rounded-full border-2 border-neutral-400 border-t-transparent"></div>
    Preparing preview...
  </div>
{:else if previewError}
  <p class="text-sm text-red-600 dark:text-red-400">Preview failed: {previewError}</p>
{:else if previewData}
  <div class="space-y-4">
    <div class="space-y-1 text-sm text-neutral-600 dark:text-neutral-400">
      <span class="font-medium text-neutral-900 dark:text-neutral-100">Commit message</span>
      <code
        class="block rounded bg-neutral-100 px-3 py-2 font-mono text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
      >
        {commitMessage.trim()}
      </code>
    </div>

    <div class="flex flex-wrap gap-2 text-sm text-neutral-600 dark:text-neutral-400">
      {#if previewOpCount > 0 || selectedOpCount > 0}
        <Badge variant="neutral" size="md" mono>
          SQL: {previewData.ok ? (previewData.filepath ?? 'ops/unknown.sql') : '-'}
        </Badge>
      {/if}
      <Badge variant="neutral" size="md" mono>
        Ops: {previewData.ok ? previewOpCount : selectedOpCount}
      </Badge>
      {#if (previewData.filePaths?.length ?? 0) > 0}
        <Badge variant="neutral" size="md" mono>
          Files: {previewData.filePaths?.length}
        </Badge>
      {/if}
      <Badge variant="neutral" size="md">
        Exported: {formatExportedAt(previewData.exportedAt)}
      </Badge>
      <Badge variant="neutral" size="md">
        Identity: {previewData.gitIdentity?.name ?? '-'} ({previewData.gitIdentity?.email ?? '-'})
      </Badge>
    </div>

    <div class="rounded-lg border border-neutral-200 bg-white p-3 text-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div class="mb-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
        Preflight
      </div>
      <div class="grid gap-2 text-xs text-neutral-600 md:grid-cols-2 dark:text-neutral-400">
        <div class="flex items-center justify-between">
          <span>Repo clean</span>
          <Badge variant={previewData.checks.clean ? 'success' : 'danger'} size="sm">
            {previewData.checks.clean ? 'OK' : 'Dirty'}
          </Badge>
        </div>
        <div class="flex items-center justify-between">
          <span>Up to date</span>
          <Badge variant={previewData.checks.upToDate ? 'success' : 'warning'} size="sm" mono>
            {previewData.checks.upToDate ? 'OK' : `A${previewData.checks.ahead}/B${previewData.checks.behind}`}
          </Badge>
        </div>
        <div class="flex items-center justify-between">
          <span>Remote reachable</span>
          <Badge variant={previewData.checks.remoteReachable ? 'success' : 'danger'} size="sm">
            {previewData.checks.remoteReachable ? 'OK' : 'Failed'}
          </Badge>
        </div>
        <div class="flex items-center justify-between">
          <span>Manifest valid</span>
          <Badge variant={previewData.checks.manifestValid ? 'success' : 'danger'} size="sm">
            {previewData.checks.manifestValid ? 'OK' : 'Invalid'}
          </Badge>
        </div>
        <div class="flex items-center justify-between">
          <span>Identity set</span>
          <Badge variant={previewData.checks.identitySet ? 'success' : 'danger'} size="sm">
            {previewData.checks.identitySet ? 'OK' : 'Missing'}
          </Badge>
        </div>
        <div class="flex items-center justify-between">
          <span>Can publish</span>
          <Badge variant={previewData.checks.canWriteToBase ? 'success' : 'danger'} size="sm">
            {previewData.checks.canWriteToBase ? 'OK' : 'Blocked'}
          </Badge>
        </div>
      </div>

      {#if previewData.errors.length > 0}
        <div
          class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200"
        >
          {#each previewData.errors as error}
            <div>{error}</div>
          {/each}
        </div>
      {/if}

      {#if previewSelectionMismatch}
        <div
          class="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Selection changed since preview. Preview again before exporting.
        </div>
      {/if}

      {#if previewMessageMismatch}
        <div
          class="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Commit message changed since preview. Preview again before exporting.
        </div>
      {/if}
    </div>

    {#if previewData.ok && previewData.content}
      <CodeBlock code={previewData.content} language="sql" label="Exported SQL">
        <svelte:fragment slot="icon">
          <FileText size={14} />
        </svelte:fragment>
      </CodeBlock>
    {:else if previewData.ok && (previewData.filePaths?.length ?? 0) > 0}
      <div
        class="rounded border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400"
      >
        <div class="mb-1 font-semibold">Files to commit:</div>
        {#each previewData.filePaths ?? [] as fp}
          <code class="block font-mono">{fp}</code>
        {/each}
      </div>
    {:else if !previewData.ok}
      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        Resolve the preflight errors, then preview again to see the export output.
      </p>
    {/if}
  </div>
{:else}
  <p class="text-sm text-neutral-600 dark:text-neutral-400">No preview data returned.</p>
{/if}
