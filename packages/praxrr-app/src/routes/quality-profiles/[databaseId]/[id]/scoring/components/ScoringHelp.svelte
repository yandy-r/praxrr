<script lang="ts">
  import InfoModal from '#ui/modal/InfoModal.svelte';

  export let showInfoModal: boolean;
  export let showOptionsInfoModal: boolean;
</script>

<InfoModal bind:open={showInfoModal} header="Custom Format Scoring">
  <div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Custom Format Scores</div>
      <div class="mt-1">
        Each custom format can have different scores for different Arr types (Radarr, Sonarr). The score determines how
        much a release is preferred when it matches the custom format.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Minimum Score</div>
      <div class="mt-1">
        The minimum total custom format score required for a release to be downloaded. Releases with scores below this
        threshold will be rejected.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Upgrade Until Score</div>
      <div class="mt-1">
        Once a release reaches this score, the system will stop looking for upgrades. This prevents unnecessary upgrades
        when you've already got a good quality release.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Upgrade Score Increment</div>
      <div class="mt-1">
        The minimum score improvement required to trigger an upgrade. This prevents minor upgrades that don't
        significantly improve quality.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Positive vs Negative Scores</div>
      <div class="mt-1">
        Positive scores increase preference for releases matching the custom format. Negative scores decrease preference
        or can block releases entirely when combined with the minimum score setting.
      </div>
    </div>
  </div>
</InfoModal>

<InfoModal bind:open={showOptionsInfoModal} header="Display Options">
  <div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Search</div>
      <div class="mt-1">
        Filter custom formats by name. The search is case-insensitive and matches any part of the format name.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Sort</div>
      <div class="mt-1">
        Sort custom formats by Name (A-Z), Radarr score, or Sonarr score. Click the same option again to reverse the
        sort direction (ascending ↑ or descending ↓). Formats with no score are always shown at the end.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Grouping</div>
      <div class="mt-1">
        Organize custom formats into separate tables based on their tags. You can select multiple groups at once.
        Available groups include Audio, HDR/Colour, Release Group, Codec, Resolution, and more. Formats that don't match
        any selected group appear in the "Other" table. If a format matches multiple groups, it appears in the first
        matching group only.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Custom Groups</div>
      <div class="mt-1">
        Create your own custom groups by entering a name and comma-separated tags at the bottom of the Grouping
        dropdown. Your custom groups are saved to your browser and can be deleted at any time. Custom groups work the
        same as built-in groups - formats are assigned to the first matching group based on their tags.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Tiling</div>
      <div class="mt-1">
        Display tables in 1, 2, or 3 columns. This is especially useful when using grouping to view multiple format
        categories side-by-side.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Hide Unscored Formats</div>
      <div class="mt-1">
        Hide custom formats that have no score assigned for any Arr type. This helps focus on formats that are currently
        being used in your quality profile.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Profiles</div>
      <div class="mt-1">
        Save your current display configuration (search, sort, grouping, custom groups, tiling, and options) as a named
        profile. Load saved profiles to quickly switch between different views. The "Default" profile resets everything
        to the baseline configuration. Profiles are stored in your browser and automatically uncheck when you modify any
        settings.
      </div>
    </div>
  </div>
</InfoModal>
