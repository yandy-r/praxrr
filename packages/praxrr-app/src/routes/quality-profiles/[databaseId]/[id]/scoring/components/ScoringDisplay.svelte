<script lang="ts">
  import FormInput from '#ui/form/FormInput.svelte';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import { ArrowUpDown, ArrowUp, ArrowDown, Layers, Check, LayoutGrid, Settings, User, X, Plus } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import CustomGroupManager from '#ui/dropdown/CustomGroupManager.svelte';
  import thanksGif from '#assets/thanks.gif';
  import nggyuGif from '#assets/nggyu.gif';
  import { update } from '#lib/client/stores/dirty.ts';
  import type { SearchStore } from '#lib/client/stores/search.ts';
  import type { CustomFormatScoring } from '#shared/pcd/display.ts';
  import type { PageData } from '../$types';
  import { getArrSortKeys, getArrTypeColor, getArrTypeLabel, type SortKey, type SortDirection } from '../scoringValues';
  import ScoringTable from './ScoringTable.svelte';

  export let scoring: NonNullable<PageData['scoring']>;
  export let minimumScore: number;
  export let upgradeUntilScore: number;
  export let upgradeScoreIncrement: number;
  export let searchStore: SearchStore;
  export let searchQuery: string;
  export let sortState: { key: SortKey; direction: SortDirection } | null;
  export let selectedGroups: Set<string>;
  export let builtInGroups: Array<{ name: string; key: string }>;
  export let customGroups: Array<{ name: string; key: string; tags: string[]; custom: boolean }>;
  export let tileColumns: number;
  export let hideUnscoredFormats: boolean;
  export let newProfileName: string;
  export let currentProfileId: string | null;
  export let profiles: Array<{ id: string; name: string }>;
  export let sortedCustomFormats: CustomFormatScoring[];
  export let groupedFormats: Array<{ name: string | null; formats: CustomFormatScoring[] }>;
  export let customFormatScores: Record<string, Record<string, number | null>>;
  export let customFormatEnabled: Record<string, Record<string, boolean>>;
  export let toggleSort: (key: SortKey, direction: SortDirection) => void;
  export let clearGrouping: () => void;
  export let toggleGroup: (key: string) => void;
  export let addCustomGroup: (name: string, tags: string[]) => void;
  export let deleteCustomGroup: (key: string) => void;
  export let setTileColumns: (columns: number) => void;
  export let toggleHideUnscored: () => void;
  export let handleSaveProfile: () => void;
  export let loadDefaultProfile: () => void;
  export let loadProfile: (id: string) => void;
  export let deleteProfile: (id: string) => void;
  export let handleScoreChange: (
    event: CustomEvent<{ formatName: string; arrType: string; score: number | null }>
  ) => void;
  export let handleEnabledChange: (
    event: CustomEvent<{ formatName: string; arrType: string; enabled: boolean }>
  ) => void;
</script>

<div class="mt-6 space-y-6 md:px-4">
  <!-- Profile-level Score Settings -->
  <div class="grid grid-cols-1 gap-6 md:grid-cols-3">
    <div class="space-y-2">
      <label for="minimumScore" class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">
        Minimum Score
      </label>
      <p class="text-xs text-neutral-600 dark:text-neutral-400">Minimum custom format score required to download</p>
      <NumberInput
        name="minimumScore"
        value={minimumScore}
        onchange={(v) => update('minimumScore', v)}
        step={1}
        font="mono"
      />
    </div>

    <div class="space-y-2">
      <label for="upgradeUntilScore" class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">
        Upgrade Until Score
      </label>
      <p class="text-xs text-neutral-600 dark:text-neutral-400">Stop upgrading when this score is reached</p>
      <NumberInput
        name="upgradeUntilScore"
        value={upgradeUntilScore}
        onchange={(v) => update('upgradeUntilScore', v)}
        step={1}
        font="mono"
      />
    </div>

    <div class="space-y-2">
      <label for="upgradeScoreIncrement" class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">
        Upgrade Score Increment
      </label>
      <p class="text-xs text-neutral-600 dark:text-neutral-400">Minimum score improvement needed to upgrade</p>
      <NumberInput
        name="upgradeScoreIncrement"
        value={upgradeScoreIncrement}
        onchange={(v) => update('upgradeScoreIncrement', v)}
        step={1}
        font="mono"
      />
    </div>
  </div>

  <!-- Custom Format Scoring -->

  <ActionsBar className="md:w-full">
    <SearchAction {searchStore} placeholder="Search custom formats..." responsive />
    <ActionButton icon={ArrowUpDown} hasDropdown={true} dropdownPosition="right" label="Sort by">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
        <Dropdown position={dropdownPosition} mobilePosition="middle" minWidth="10rem" role="menu" label="Sort by">
          <div role="presentation" class="py-1">
            <button
              tabindex="-1"
              type="button"
              role="menuitemradio"
              aria-checked={sortState?.key === 'name'}
              on:click={() => toggleSort('name', 'asc')}
              class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {sortState?.key ===
              'name'
                ? 'bg-neutral-50 dark:bg-neutral-700'
                : ''}"
            >
              <span class="text-neutral-700 dark:text-neutral-300">Name</span>
              <IconCheckbox
                decorative
                checked={sortState?.key === 'name'}
                icon={sortState?.key === 'name' && sortState.direction === 'desc' ? ArrowDown : ArrowUp}
                color="blue"
                shape="circle"
              />
            </button>
            {#each getArrSortKeys(scoring.arrTypes) as arrType}
              <button
                tabindex="-1"
                type="button"
                role="menuitemradio"
                aria-checked={sortState?.key === arrType}
                on:click={() => toggleSort(arrType, 'desc')}
                class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {sortState?.key ===
                arrType
                  ? 'bg-neutral-50 dark:bg-neutral-700'
                  : ''}"
              >
                <span class="text-neutral-700 dark:text-neutral-300">
                  {getArrTypeLabel(arrType)}
                </span>
                <IconCheckbox
                  decorative
                  checked={sortState?.key === arrType}
                  icon={sortState?.key === arrType && sortState.direction === 'asc' ? ArrowUp : ArrowDown}
                  color={getArrTypeColor(arrType)}
                  shape="circle"
                />
              </button>
            {/each}
          </div>
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
    <ActionButton icon={Layers} hasDropdown={true} popupRole="dialog" dropdownPosition="right" label="Group by">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
        <Dropdown position={dropdownPosition} mobilePosition="middle" minWidth="14rem" role="dialog" label="Group by">
          <div role="presentation" class="py-1">
            <button
              type="button"
              aria-pressed={selectedGroups.size === 0}
              on:click={clearGrouping}
              class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {selectedGroups.size ===
              0
                ? 'bg-neutral-50 dark:bg-neutral-700'
                : ''}"
            >
              <span class="text-neutral-700 dark:text-neutral-300">No Grouping</span>
              <IconCheckbox decorative checked={selectedGroups.size === 0} icon={Check} color="blue" shape="circle" />
            </button>
            {#each builtInGroups as group}
              <button
                type="button"
                aria-pressed={selectedGroups.has(group.key)}
                on:click={() => toggleGroup(group.key)}
                class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {selectedGroups.has(
                  group.key
                )
                  ? 'bg-neutral-50 dark:bg-neutral-700'
                  : ''}"
              >
                <span class="text-neutral-700 dark:text-neutral-300">{group.name}</span>
                <IconCheckbox
                  decorative
                  checked={selectedGroups.has(group.key)}
                  icon={Check}
                  color="blue"
                  shape="circle"
                />
              </button>
            {/each}
          </div>
          <CustomGroupManager
            {customGroups}
            {selectedGroups}
            onAdd={addCustomGroup}
            onDelete={deleteCustomGroup}
            onToggle={toggleGroup}
          />
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
    <ActionButton icon={LayoutGrid} hasDropdown={true} dropdownPosition="right" label="Tile columns">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
        <Dropdown position={dropdownPosition} mobilePosition="middle" minWidth="10rem" role="menu" label="Tile columns">
          <div role="presentation" class="py-1">
            {#each [1, 2, 3] as columns}
              <button
                tabindex="-1"
                type="button"
                role="menuitemradio"
                aria-checked={tileColumns === columns}
                on:click={() => setTileColumns(columns)}
                class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {tileColumns ===
                columns
                  ? 'bg-neutral-50 dark:bg-neutral-700'
                  : ''}"
              >
                <span class="text-neutral-700 dark:text-neutral-300">{columns} Column{columns > 1 ? 's' : ''}</span>
                <IconCheckbox decorative checked={tileColumns === columns} icon={Check} color="blue" shape="circle" />
              </button>
            {/each}
          </div>
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
    <ActionButton icon={Settings} hasDropdown={true} dropdownPosition="right" label="Display options">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
        <Dropdown
          position={dropdownPosition}
          mobilePosition="middle"
          minWidth="14rem"
          role="menu"
          label="Display options"
        >
          <div role="presentation" class="py-1">
            <button
              tabindex="-1"
              type="button"
              role="menuitemcheckbox"
              aria-checked={hideUnscoredFormats}
              on:click={toggleHideUnscored}
              class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {hideUnscoredFormats
                ? 'bg-neutral-50 dark:bg-neutral-700'
                : ''}"
            >
              <span class="text-neutral-700 dark:text-neutral-300">Hide Unscored Formats</span>
              <IconCheckbox decorative checked={hideUnscoredFormats} icon={Check} color="blue" shape="circle" />
            </button>
          </div>
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
    <ActionButton icon={User} hasDropdown={true} popupRole="dialog" dropdownPosition="right" label="Profiles">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
        <Dropdown position={dropdownPosition} minWidth="16rem" role="dialog" label="Profiles">
          <!-- Save current config form -->
          <div class="border-b border-neutral-200 px-4 py-3 dark:border-neutral-700">
            <div class="mb-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">Save Current Settings</div>
            <form on:submit|preventDefault={handleSaveProfile} class="space-y-2">
              <FormInput
                label="Profile name"
                name="profileName"
                placeholder="Profile name"
                bind:value={newProfileName}
                hideLabel
                size="sm"
              />
              <Button
                type="submit"
                text="Save Profile"
                icon={Plus}
                variant="primary"
                size="xs"
                fullWidth
                disabled={!newProfileName.trim()}
              />
            </form>
          </div>

          <!-- Saved profiles list -->
          <div class="py-1">
            <!-- Default profile option -->
            <div
              class="group flex items-center justify-between gap-2 px-4 py-2 transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700"
            >
              <button
                type="button"
                aria-pressed={currentProfileId === null}
                on:click={loadDefaultProfile}
                class="flex flex-1 items-center justify-between gap-3"
              >
                <div class="flex-1 text-left">
                  <div class="text-xs font-medium text-neutral-700 dark:text-neutral-300">Default</div>
                </div>
                <IconCheckbox decorative checked={currentProfileId === null} icon={Check} color="blue" shape="circle" />
              </button>
            </div>

            {#if profiles.length > 0}
              <div role="separator" class="border-t border-neutral-200 dark:border-neutral-700"></div>
              {#each profiles as profile}
                <div
                  class="group flex items-center justify-between gap-2 px-4 py-2 transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700"
                >
                  <button
                    type="button"
                    aria-pressed={currentProfileId === profile.id}
                    on:click={() => loadProfile(profile.id)}
                    class="flex flex-1 items-center justify-between gap-3"
                  >
                    <div class="flex-1 text-left">
                      <div class="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                        {profile.name}
                      </div>
                    </div>
                    <IconCheckbox
                      decorative
                      checked={currentProfileId === profile.id}
                      icon={Check}
                      color="blue"
                      shape="circle"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete profile {profile.name}"
                    on:click|stopPropagation={() => deleteProfile(profile.id)}
                    class="flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                  >
                    <X size={12} />
                  </button>
                </div>
              {/each}
            {/if}
          </div>
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
  </ActionsBar>

  <!-- Custom Format Scores Tables -->
  {#if searchQuery === 'yandy-r'}
    <div
      class="flex items-center justify-center rounded-lg border border-neutral-200 bg-white p-8 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <img src={thanksGif} alt="Thanks!" class="max-w-full" />
    </div>
  {:else if searchQuery === 'rickroll' || searchQuery === 'nevergonnagiveyouup'}
    <div
      class="flex items-center justify-center rounded-lg border border-neutral-200 bg-white p-8 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <img src={nggyuGif} alt="Never gonna give you up" class="max-w-full" />
    </div>
  {:else if sortedCustomFormats.length === 0}
    <div class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div class="px-6 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
        {#if scoring.customFormats.length === 0}
          No custom formats found
        {:else}
          No custom formats match your search
        {/if}
      </div>
    </div>
  {:else}
    <div
      class="grid gap-6"
      class:grid-cols-1={tileColumns === 1}
      class:grid-cols-2={tileColumns === 2}
      class:grid-cols-3={tileColumns === 3}
    >
      {#each groupedFormats as group}
        {#if group.formats.length > 0}
          <div class="min-w-0">
            <ScoringTable
              formats={group.formats}
              arrTypes={scoring.arrTypes}
              {customFormatScores}
              {customFormatEnabled}
              {getArrTypeColor}
              title={group.name}
              on:scoreChange={handleScoreChange}
              on:enabledChange={handleEnabledChange}
            />
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>
