<div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
  <div>
    <div class="font-medium text-neutral-900 dark:text-neutral-100">Automatic Dependencies</div>
    <p class="mt-1">
      Quality Profiles will automatically sync the custom formats they need - you don't need to select them separately.
    </p>
  </div>

  <div>
    <div class="font-medium text-neutral-900 dark:text-neutral-100">Namespacing</div>
    <p class="mt-1">
      Similarly named items from different databases will include invisible namespaces to ensure they don't override
      each other.
    </p>
  </div>

  <div>
    <div class="font-medium text-neutral-900 dark:text-neutral-100">Media Management First</div>
    <p class="mt-1">
      Quality profiles require all media management settings (naming, quality definitions, and media settings) to be
      configured and saved first. This ensures your files are named consistently with what the profile expects.
    </p>
  </div>

  <div class="border-t border-neutral-200 pt-4 dark:border-neutral-700">
    <div class="mb-3 font-medium text-neutral-900 dark:text-neutral-100">Sync Methods</div>

    <div class="space-y-3">
      <div>
        <div class="font-medium text-neutral-800 dark:text-neutral-200">Manual</div>
        <p class="mt-0.5">
          You manually click the sync button. Useful for media management settings that rarely get updates.
        </p>
      </div>

      <div>
        <div class="font-medium text-neutral-800 dark:text-neutral-200">Schedule</div>
        <p class="mt-0.5">Syncs on a defined schedule using cron expressions.</p>
      </div>

      <div>
        <div class="font-medium text-neutral-800 dark:text-neutral-200">On Pull</div>
        <p class="mt-0.5">Syncs when the upstream database gets a change (when you pull from remote).</p>
      </div>

      <div>
        <div class="font-medium text-neutral-800 dark:text-neutral-200">On Change</div>
        <p class="mt-0.5">Syncs when anything changes - whether you pull from upstream or change something yourself.</p>
      </div>
    </div>
  </div>

  <div class="border-t border-neutral-200 pt-4 dark:border-neutral-700">
    <div class="mb-3 font-medium text-neutral-900 dark:text-neutral-100">Cron Expressions</div>
    <p class="mb-3">
      Schedule uses standard cron syntax: <code
        class="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs dark:bg-neutral-800"
      >
        minute hour day month weekday
      </code>
    </p>
    <div class="space-y-1.5 font-mono text-xs">
      <div class="flex gap-3">
        <code class="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">0 * * * *</code>
        <span class="font-sans">Every hour</span>
      </div>
      <div class="flex gap-3">
        <code class="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">*/15 * * * *</code>
        <span class="font-sans">Every 15 minutes</span>
      </div>
      <div class="flex gap-3">
        <code class="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">0 0 * * *</code>
        <span class="font-sans">Daily at midnight</span>
      </div>
      <div class="flex gap-3">
        <code class="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">0 6 * * 1</code>
        <span class="font-sans">Every Monday at 6am</span>
      </div>
    </div>
  </div>
</div>
