<script lang="ts">
  import { Eye, EyeOff, Copy } from 'lucide-svelte';
  import FormInput from '#ui/form/FormInput.svelte';

  export let storedApiKeyDisplayValue: string;
  export let hasStoredApiKey: boolean;
  export let revealInProgress: boolean;
  export let isStoredApiKeyRevealed: boolean;
  export let copyStoredApiKey: () => void;
  export let toggleStoredApiKeyReveal: () => void;
</script>

<div class="mb-3">
  <FormInput
    label="Stored API Key"
    name="stored_api_key"
    value={storedApiKeyDisplayValue}
    placeholder={hasStoredApiKey ? '••••••••' : 'No API key configured'}
    description={hasStoredApiKey
      ? 'Stored key is masked by default. Use the icons to reveal/hide or copy.'
      : 'No API key configured'}
    readonly
    mono
    inputClass="pr-24"
  >
    <svelte:fragment slot="suffix">
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex h-6 w-6 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          aria-label="Copy stored API key"
          title="Copy"
          disabled={!hasStoredApiKey || revealInProgress}
          on:click={copyStoredApiKey}
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          class="inline-flex h-6 w-6 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          aria-label={isStoredApiKeyRevealed ? 'Hide stored API key' : 'Reveal stored API key'}
          title={isStoredApiKeyRevealed ? 'Hide' : 'Reveal'}
          disabled={!hasStoredApiKey || revealInProgress}
          on:click={toggleStoredApiKeyReveal}
        >
          {#if isStoredApiKeyRevealed}
            <EyeOff size={14} />
          {:else}
            <Eye size={14} />
          {/if}
        </button>
      </div>
    </svelte:fragment>
  </FormInput>
</div>
