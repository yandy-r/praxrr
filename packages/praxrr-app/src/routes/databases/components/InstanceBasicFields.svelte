<script lang="ts">
  import { update } from '#lib/client/stores/dirty.ts';
  import FormInput from '#ui/form/FormInput.svelte';

  export let mode: 'create' | 'edit';
  export let name: string;
  export let repositoryUrl: string;
  export let branch: string;
</script>

<!-- Name Row -->
<FormInput
  label="Name"
  name="name"
  value={name}
  placeholder="e.g., Main Database, 4K Profiles"
  description="A friendly name to identify this database"
  required
  on:input={(e) => update('name', e.detail)}
/>

<!-- Repository URL Row -->
<FormInput
  label="Repository URL"
  name="repository_url"
  type="url"
  value={repositoryUrl}
  placeholder="https://github.com/username/database"
  description={mode === 'edit'
    ? 'Repository URL cannot be changed after linking'
    : 'Git repository URL containing the PCD manifest'}
  required
  readonly={mode === 'edit'}
  on:input={(e) => update('repositoryUrl', e.detail)}
/>

<!-- Branch Row (create mode only) -->
{#if mode === 'create'}
  <FormInput
    label="Branch"
    name="branch"
    value={branch}
    placeholder="main"
    description="Branch to checkout on link. Leave empty for the default branch."
    on:input={(e) => update('branch', e.detail)}
  />
{/if}
