<script lang="ts">
  import InfoModal from '#ui/modal/InfoModal.svelte';

  export let open = false;
</script>

<InfoModal bind:open header="How Entity Testing Works">
  <div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Adding Entities</div>
      <p class="mt-1">
        Add movies or TV series from TMDB to use as test cases. These represent the media you want to simulate release
        matching for.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Test Releases</div>
      <p class="mt-1">
        For each entity, add test releases with realistic release titles (e.g., "Movie.2024.1080p.BluRay.REMUX-GROUP").
        You can also specify size, languages, indexers, and flags.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Quality Profile Scoring</div>
      <p class="mt-1">
        Select a quality profile from the dropdown to see how each release would score. The score is calculated by
        matching custom formats and summing their configured point values.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Custom Format Matching</div>
      <p class="mt-1">
        Expand a release row to see parsed metadata and which custom formats matched. Each matched format shows its
        score contribution, helping you understand why a release scored the way it did.
      </p>
    </div>
  </div>
</InfoModal>
