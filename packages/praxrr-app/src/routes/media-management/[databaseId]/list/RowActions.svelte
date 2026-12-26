<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { ClipboardCopy, Copy, DatabaseZap, Download } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import type { ListRow } from './rows.ts';
  import type { RowActionDetail } from './sections.ts';

  export let row: ListRow;

  const dispatch = createEventDispatcher<{
    clone: RowActionDetail;
    export: RowActionDetail;
    copy: RowActionDetail;
    clipboard: RowActionDetail;
  }>();

  $: detail = { name: row.name, arr_type: row.arr_type };
</script>

<Button
  icon={Download}
  size="xs"
  variant="ghost"
  tooltip="Download bundle"
  on:click={() => dispatch('export', detail)}
/>
<Button
  icon={DatabaseZap}
  size="xs"
  variant="ghost"
  tooltip="Copy to database…"
  on:click={() => dispatch('copy', detail)}
/>
<Button
  icon={ClipboardCopy}
  size="xs"
  variant="ghost"
  tooltip="Copy JSON to clipboard"
  on:click={() => dispatch('clipboard', detail)}
/>
<Button icon={Copy} size="xs" variant="ghost" tooltip="Clone" on:click={() => dispatch('clone', detail)} />
