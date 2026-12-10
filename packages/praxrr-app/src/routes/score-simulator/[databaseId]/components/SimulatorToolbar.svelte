<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Link, Shield } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import type { ShareLinkMode } from '../urlState.ts';

  export let tabs: ComponentProps<Tabs>['tabs'];
  export let onCopyLink: (mode: ShareLinkMode) => void;
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <Tabs {tabs} responsive />
  <div class="flex items-center gap-2">
    <Button text="Copy Full Link" variant="secondary" size="xs" icon={Link} on:click={() => onCopyLink('full')} />
    <Button text="Copy Safe Link" variant="secondary" size="xs" icon={Shield} on:click={() => onCopyLink('safe')} />
  </div>
</div>
