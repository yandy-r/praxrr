<script lang="ts">
  import Badge from '#ui/badge/Badge.svelte';
  import { isArrAppType } from '#shared/arr/capabilities.ts';
  import { getArrTypeLabel } from './rows.ts';

  export let arrType: string;
</script>

<Badge variant={isArrAppType(arrType) ? arrType : 'warning'} size="sm">{getArrTypeLabel(arrType)}</Badge>
