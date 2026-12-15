<script lang="ts">
  import { AlertTriangle, Check, Loader2 } from 'lucide-svelte';
  import type { components } from '#api/v1.d.ts';
  import Button from '#ui/button/Button.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import Modal from '#ui/modal/Modal.svelte';

  export let open = false;
  export let instanceId: number;

  type Candidate = components['schemas']['AdoptCandidate'];
  type AdoptResult = components['schemas']['AdoptResult'];
  type Phase = 'idle' | 'scanning' | 'preview' | 'adopting' | 'results';

  const GROUPS: { entityType: Candidate['entityType']; label: string }[] = [
    { entityType: 'qualityProfile', label: 'Quality profiles' },
    { entityType: 'customFormat', label: 'Custom formats' },
    { entityType: 'metadataProfile', label: 'Metadata profiles' },
  ];

  let phase: Phase = 'idle';
  // Bumped on every request and on close, so a late response never updates a newer view.
  let requestId = 0;
  let candidates: Candidate[] = [];
  let selected = new Set<string>();
  let result: AdoptResult | null = null;
  let error: string | null = null;

  const keyOf = (item: Candidate) => `${item.entityType}:${item.id}`;

  $: busy = phase === 'scanning' || phase === 'adopting';
  $: canAdopt = phase === 'preview' && !error && candidates.length > 0;
  $: allSelected = candidates.length > 0 && selected.size === candidates.length;
  $: groups = GROUPS.map((group) => ({
    ...group,
    items: candidates.filter((item) => item.entityType === group.entityType),
  })).filter((group) => group.items.length > 0);
  $: confirmText =
    phase === 'scanning'
      ? 'Scanning...'
      : phase === 'adopting'
        ? 'Adopting...'
        : canAdopt
          ? `Adopt ${selected.size} selected`
          : 'Close';

  $: if (open && phase === 'idle') void scan();

  async function post<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
    const res = await fetch('/api/v1/arr/adopt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instanceId, ...body }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || fallback);
    }
    return await res.json();
  }

  async function scan() {
    const current = ++requestId;
    phase = 'scanning';
    try {
      const data = await post<components['schemas']['AdoptScanResult']>({ action: 'scan' }, 'Scan failed');
      if (current !== requestId) return;
      candidates = data.candidates;
    } catch (err) {
      if (current !== requestId) return;
      error = err instanceof Error ? err.message : 'Scan failed';
    }
    phase = 'preview';
  }

  async function adopt() {
    const current = ++requestId;
    phase = 'adopting';
    const items = candidates
      .filter((item) => selected.has(keyOf(item)))
      .map(({ entityType, id, name }) => ({ entityType, id, name }));
    try {
      const data = await post<AdoptResult>({ action: 'execute', items }, 'Adoption failed');
      if (current !== requestId) return;
      result = data;
    } catch (err) {
      if (current !== requestId) return;
      error = err instanceof Error ? err.message : 'Adoption failed';
    }
    phase = 'results';
  }

  function toggle(item: Candidate) {
    const key = keyOf(item);
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    selected = next;
  }

  function toggleAll() {
    selected = allSelected ? new Set() : new Set(candidates.map(keyOf));
  }

  function close() {
    open = false;
    requestId += 1;
    phase = 'idle';
    candidates = [];
    selected = new Set();
    result = null;
    error = null;
  }

  function handleConfirm() {
    if (canAdopt) void adopt();
    else close();
  }
</script>

<Modal
  {open}
  header="Adopt into Praxrr Management"
  size="lg"
  {confirmText}
  confirmDisabled={busy || (canAdopt && selected.size === 0)}
  loading={busy}
  on:confirm={handleConfirm}
  on:cancel={close}
>
  <div slot="body">
    {#if error}
      <div
        role="alert"
        class="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-950"
      >
        <AlertTriangle size={20} class="mt-0.5 flex-shrink-0 text-red-500" />
        <p class="text-sm text-red-600 dark:text-red-400">{error}</p>
      </div>
    {:else if busy}
      <div class="flex flex-col items-center gap-3 py-8">
        <Loader2 size={32} class="animate-spin text-neutral-400" />
        <p class="text-sm text-neutral-500 dark:text-neutral-400">
          {phase === 'scanning' ? 'Looking for items to adopt...' : 'Adopting selected items...'}
        </p>
      </div>
    {:else if phase === 'preview' && candidates.length === 0}
      <div class="flex flex-col items-center gap-3 py-8">
        <Check size={32} class="text-emerald-500" />
        <p class="max-w-md text-center text-sm text-neutral-600 dark:text-neutral-400">
          Nothing to adopt. Every item your sync selections expect is already managed, or does not exist in Arr yet.
        </p>
      </div>
    {:else if phase === 'preview'}
      <div class="space-y-4">
        <p class="text-sm text-neutral-600 dark:text-neutral-400">
          Praxrr synced these items before it tracked ownership. Adopting changes nothing in Arr now. It lets Praxrr
          prune or clean up an item after you stop syncing it. Items you made by hand are not listed.
        </p>
        <Button text={allSelected ? 'Clear selection' : 'Select all'} size="xs" on:click={toggleAll} />
        {#each groups as group (group.entityType)}
          <section>
            <h3 class="mb-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
              {group.label} ({group.items.length})
            </h3>
            <ul class="space-y-2">
              {#each group.items as item (keyOf(item))}
                <li class="flex items-center gap-3">
                  <IconCheckbox
                    label={`Adopt ${item.strippedName}`}
                    checked={selected.has(keyOf(item))}
                    icon={Check}
                    on:click={() => toggle(item)}
                  />
                  <div class="min-w-0">
                    <p class="text-sm break-words text-neutral-800 dark:text-neutral-200">{item.strippedName}</p>
                    <p class="text-xs text-neutral-500 dark:text-neutral-400">
                      {item.sourceKind === 'trash' ? 'TRaSH source' : 'Database'}: {item.sourceName} · Arr ID {item.id}
                    </p>
                  </div>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {:else if phase === 'results' && result}
      <div class="space-y-3 text-sm text-neutral-700 dark:text-neutral-300">
        <p>Adopted {result.adopted.length} item{result.adopted.length === 1 ? '' : 's'}.</p>
        {#if result.skipped.length > 0}
          <p>
            Skipped {result.skipped.length} item{result.skipped.length === 1 ? '' : 's'} that changed since the scan. Open
            Adopt again to see the current list.
          </p>
        {/if}
      </div>
    {/if}
  </div>
</Modal>
