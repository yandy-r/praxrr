<script lang="ts">
  import { Wifi, Loader2 } from 'lucide-svelte';
  import { update } from '#lib/client/stores/dirty.ts';
  import FormInput from '#ui/form/FormInput.svelte';
  import Button from '#ui/button/Button.svelte';
  import InstanceStoredApiKeyField from './InstanceStoredApiKeyField.svelte';

  export let mode: 'create' | 'edit';
  export let type: string;
  export let url: string;
  export let apiKey: string;
  export let urlPlaceholder: string;
  export let urlDescription: string;
  export let lockCoreFields: boolean;
  export let canEditCoreConnectionFields: boolean;
  export let testing: boolean;
  export let testConnection: () => void;
  export let storedApiKeyDisplayValue: string;
  export let hasStoredApiKey: boolean;
  export let revealInProgress: boolean;
  export let isStoredApiKeyRevealed: boolean;
  export let copyStoredApiKey: () => void;
  export let toggleStoredApiKeyReveal: () => void;
</script>

<!-- URL Row -->
<FormInput
  label="URL"
  name="url"
  type="url"
  value={url}
  placeholder={urlPlaceholder}
  description={urlDescription}
  required
  disabled={lockCoreFields}
  on:input={(e) => update('url', e.detail)}
/>
<!-- API Key + Test Connection Row -->
<div class="flex flex-col gap-4 md:flex-row md:items-end">
  <div class="flex-1">
    {#if mode === 'edit'}
      <InstanceStoredApiKeyField
        {storedApiKeyDisplayValue}
        {hasStoredApiKey}
        {revealInProgress}
        {isStoredApiKeyRevealed}
        {copyStoredApiKey}
        {toggleStoredApiKeyReveal}
      />
    {/if}
    <FormInput
      label={mode === 'edit' ? 'New API Key' : 'API Key'}
      name="api_key"
      value={apiKey}
      placeholder={mode === 'create' ? 'Enter API key' : '••••••••'}
      description={mode === 'edit'
        ? canEditCoreConnectionFields
          ? 'Re-enter API key to save changes'
          : 'API key is managed by environment variables and cannot be edited'
        : ''}
      required
      private_={canEditCoreConnectionFields}
      showPrivateToggle={canEditCoreConnectionFields}
      disabled={lockCoreFields}
      on:input={(e) => update('apiKey', e.detail)}
    />
  </div>
  <Button
    text={testing ? 'Testing...' : 'Test Connection'}
    icon={testing ? Loader2 : Wifi}
    disabled={testing || lockCoreFields || !apiKey || !url || (mode === 'create' && !type)}
    on:click={testConnection}
  />
</div>
