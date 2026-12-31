<script lang="ts">
  import { page } from '#stores/page.ts';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import type { PreferredProtocol } from '#shared/pcd/display.ts';
  import { DP_BYPASS_CONDITIONS } from '#shared/disclosure/sectionKeys.ts';
  import type { SectionModeMap } from '#shared/disclosure/sectionKeys.ts';
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';

  // Form data shape
  interface DelayProfileFormData {
    name: string;
    preferredProtocol: PreferredProtocol;
    usenetDelay: number;
    torrentDelay: number;
    bypassIfHighestQuality: boolean;
    bypassIfAboveCfScore: boolean;
    minimumCfScore: number;
    [key: string]: unknown;
  }

  // Props
  export let mode: 'create' | 'edit';
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: DelayProfileFormData;

  // Event handlers
  export let onCancel: () => void;

  const defaults: DelayProfileFormData = {
    name: '',
    preferredProtocol: 'prefer_usenet',
    usenetDelay: 0,
    torrentDelay: 0,
    bypassIfHighestQuality: false,
    bypassIfAboveCfScore: false,
    minimumCfScore: 0,
  };

  $: sectionModes = ($page.data.delayProfileSectionModes ?? {}) as SectionModeMap;

  if (mode === 'create') {
    initCreate(initialData ?? defaults);
  } else {
    initEdit(initialData);
  }

  // Typed accessor for current form data
  $: formData = $current as DelayProfileFormData;

  // Display text based on mode
  $: title = mode === 'create' ? 'New Delay Profile' : 'Edit Delay Profile';
  $: description =
    mode === 'create' ? `Create a new delay profile for ${databaseName}` : `Update delay profile settings`;

  // Computed states based on protocol
  $: usenetEnabled = formData.preferredProtocol !== 'only_torrent';
  $: torrentEnabled = formData.preferredProtocol !== 'only_usenet';

  const protocolOptions: { value: PreferredProtocol; label: string; description: string }[] = [
    {
      value: 'prefer_usenet',
      label: 'Prefer Usenet',
      description: 'Try Usenet first, fall back to Torrent',
    },
    {
      value: 'prefer_torrent',
      label: 'Prefer Torrent',
      description: 'Try Torrent first, fall back to Usenet',
    },
    { value: 'only_usenet', label: 'Only Usenet', description: 'Never use Torrent' },
    { value: 'only_torrent', label: 'Only Torrent', description: 'Never use Usenet' },
  ];

  $: isValid = formData.name.trim() !== '';
</script>

<EntityFormShell
  {mode}
  {title}
  {description}
  {canWriteToBase}
  {actionUrl}
  {isValid}
  {onCancel}
  submitText={mode === 'create' ? 'Create Profile' : 'Save Changes'}
  saveSuccessMessage={mode === 'create' ? 'Delay profile created!' : 'Delay profile updated!'}
  deleteSuccessMessage="Delay profile deleted"
  deleteModalHeader="Delete delay profile"
  deleteModalMessage="This will remove the delay profile and write a delete op. You can recreate it later if needed."
>
  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="preferredProtocol" value={formData.preferredProtocol} />
    <input type="hidden" name="usenetDelay" value={formData.usenetDelay} />
    <input type="hidden" name="torrentDelay" value={formData.torrentDelay} />
    <input type="hidden" name="bypassIfHighestQuality" value={formData.bypassIfHighestQuality} />
    <input type="hidden" name="bypassIfAboveCfScore" value={formData.bypassIfAboveCfScore} />
    <input type="hidden" name="minimumCfScore" value={formData.minimumCfScore} />
  </svelte:fragment>

  <DisclosureSection
    sectionKey={DP_BYPASS_CONDITIONS}
    sectionTitle="Bypass Conditions"
    sectionHint="Skip the delay when specific conditions are met."
    initialMode={sectionModes[DP_BYPASS_CONDITIONS] ?? 'basic'}
  >
    <div class="space-y-6">
      <FormInput
        label="Name"
        name="name"
        placeholder="e.g., Standard Delay"
        required
        value={formData.name}
        on:input={(e) => update('name', e.detail)}
      />

      <div>
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Protocol Preference</h3>
        <div class="mt-2 grid gap-2">
          {#each protocolOptions as option}
            <div>
              <Toggle
                label={option.label}
                checked={formData.preferredProtocol === option.value}
                on:change={() => update('preferredProtocol', option.value)}
              />
              <p class="mt-1 px-3 text-xs text-neutral-500 dark:text-neutral-400">
                {option.description}
              </p>
            </div>
          {/each}
        </div>
      </div>

      <div>
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Delays</h3>
        <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
          Time to wait before downloading from each source. Set to 0 for no delay.
        </p>
        <div class="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label for="usenet-delay" class="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Usenet Delay (minutes)
            </label>
            <div class="mt-1">
              <NumberInput
                name="usenet-delay"
                id="usenet-delay"
                value={formData.usenetDelay}
                onchange={(v) => update('usenetDelay', v)}
                min={0}
                font="mono"
                disabled={!usenetEnabled}
              />
            </div>
          </div>

          <div>
            <label for="torrent-delay" class="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Torrent Delay (minutes)
            </label>
            <div class="mt-1">
              <NumberInput
                name="torrent-delay"
                id="torrent-delay"
                value={formData.torrentDelay}
                onchange={(v) => update('torrentDelay', v)}
                min={0}
                font="mono"
                disabled={!torrentEnabled}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
    <svelte:fragment slot="advanced">
      <div class="space-y-3">
        <div>
          <Toggle
            label="Bypass if Highest Quality"
            checked={formData.bypassIfHighestQuality}
            on:change={() => update('bypassIfHighestQuality', !formData.bypassIfHighestQuality)}
          />
          <p class="mt-1 px-3 text-xs text-neutral-500 dark:text-neutral-400">
            Skip delay when release is already the highest quality in profile
          </p>
        </div>

        <div>
          <div class="grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
            <Toggle
              label="Bypass if Above Custom Format Score"
              checked={formData.bypassIfAboveCfScore}
              on:change={() => update('bypassIfAboveCfScore', !formData.bypassIfAboveCfScore)}
            />
            <NumberInput
              name="min-cf-score"
              id="min-cf-score"
              value={formData.minimumCfScore}
              onchange={(v) => update('minimumCfScore', v)}
              disabled={!formData.bypassIfAboveCfScore}
              font="mono"
            />
          </div>
          <p class="mt-1 px-3 text-xs text-neutral-500 dark:text-neutral-400">
            Skip delay when release exceeds minimum score
          </p>
        </div>
      </div>
    </svelte:fragment>
  </DisclosureSection>
</EntityFormShell>
