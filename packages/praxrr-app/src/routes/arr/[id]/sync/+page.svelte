<script lang="ts">
  import { onDestroy } from 'svelte';
  import DirtyModal from '$ui/modal/DirtyModal.svelte';
  import type { PageData } from './$types';
  import SyncConfigEditor from './SyncConfigEditor.svelte';
  import { createInstanceSyncSubscription } from './liveSync.ts';

  export let data: PageData;

  // Re-run the load when sync events arrive for this instance. SvelteKit reuses this component when only
  // `[id]` changes, so re-subscribe whenever the instance changes.
  const liveSync = createInstanceSyncSubscription();
  $: liveSync.follow(data.instance.id);
  onDestroy(liveSync.stop);
</script>

{#key data.instance.id}
  <SyncConfigEditor {data} />
{/key}

<DirtyModal />
