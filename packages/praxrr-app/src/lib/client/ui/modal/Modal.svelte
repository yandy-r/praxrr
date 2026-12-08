<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';
  import { X, Check, Loader2 } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import { focusTrap } from '#lib/client/utils/focusTrap.ts';
  import { uniqueId } from '#lib/client/utils/uniqueId.ts';

  // Props
  export let open = false;
  export let header = 'Confirm';
  export let bodyMessage = 'Are you sure?';
  export let confirmText = 'Confirm';
  export let cancelText = 'Cancel';
  export let confirmDanger = false; // If true, confirm button is styled as danger (red)
  export let confirmDisabled = false;
  export let loading = false; // Shows spinner and disables buttons
  export let size: 'sm' | 'md' | 'lg' | 'xl' | '2xl' = 'md';
  export let height: 'auto' | 'md' | 'lg' | 'xl' | 'full' = 'auto';

  const titleId = uniqueId('modal-title');

  let bodyOverflows = false;

  function observeBody(node: HTMLDivElement) {
    const update = () => {
      bodyOverflows = node.scrollHeight > node.clientHeight;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
      },
    };
  }

  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-6xl',
  };

  const heightClasses = {
    auto: '',
    md: 'h-[50vh]',
    lg: 'h-[70vh]',
    xl: 'h-[85vh]',
    full: 'h-[95vh]',
  };

  const dispatch = createEventDispatcher();

  function handleConfirm() {
    dispatch('confirm');
  }

  function handleCancel() {
    dispatch('cancel');
  }

  // Handled on the dialog panel (not window) so only the innermost modal closes on Escape.
  function handleKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    handleCancel();
  }
</script>

{#if open}
  <!-- Backdrop -->
  <!-- svelte-ignore a11y-click-events-have-key-events -- scrolling container only; closing on click is delegated to the child overlay below. -->
  <!-- svelte-ignore a11y-no-noninteractive-element-interactions -- see above -->
  <div
    class="fixed inset-0 z-[100] overflow-y-auto bg-black/50 p-4 backdrop-blur-sm sm:p-6"
    in:fade={{ duration: 140 }}
    out:fade={{ duration: 110 }}
  >
    <!-- svelte-ignore a11y-no-static-element-interactions -- backdrop click-to-close; Escape is handled on the dialog panel above. -->
    <div class="flex min-h-full w-full items-start justify-center sm:items-center" on:click|self={handleCancel}>
      <!-- Modal -->
      <!-- svelte-ignore a11y-no-noninteractive-element-interactions -- panel hosts the focus trap; interactions are on its interactive children. -->
      <div
        class="relative my-4 flex w-full flex-col {sizeClasses[size]} {heightClasses[
          height
        ]} max-h-[calc(100svh-2rem)] rounded-lg border border-neutral-200 bg-white shadow-xl sm:my-0 dark:border-neutral-700 dark:bg-neutral-900"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabindex="-1"
        on:keydown={handleKeydown}
        use:focusTrap={{ enabled: open }}
        in:scale={{ duration: 170, start: 0.97, opacity: 0.5, easing: cubicOut }}
        out:scale={{ duration: 120, start: 0.97, opacity: 0.5, easing: cubicIn }}
      >
        <!-- Header -->
        <div class="flex-shrink-0 border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
          <h2 id={titleId} class="text-lg font-semibold text-neutral-900 dark:text-neutral-50">{header}</h2>
        </div>

        <!-- Body -->
        <!-- svelte-ignore a11y-no-noninteractive-tabindex -- focusable scroll region so keyboard users can scroll an overflowing modal body. -->
        <div
          class="flex-1 overflow-auto px-6 py-4"
          role={bodyOverflows ? 'region' : undefined}
          tabindex={bodyOverflows ? 0 : undefined}
          aria-labelledby={bodyOverflows ? titleId : undefined}
          data-focus-trap-region
          use:observeBody
        >
          <slot name="body">
            <p class="text-sm text-neutral-600 dark:text-neutral-400">{bodyMessage}</p>
          </slot>
        </div>

        <!-- Footer -->
        <div class="flex flex-shrink-0 justify-between border-t border-neutral-200 px-6 py-4 dark:border-neutral-800">
          <Button text={cancelText} icon={X} disabled={loading} on:click={handleCancel} />
          <Button
            text={confirmText}
            icon={loading ? Loader2 : Check}
            variant={confirmDanger ? 'danger' : 'primary'}
            disabled={confirmDisabled || loading}
            on:click={handleConfirm}
          />
        </div>
      </div>
    </div>
  </div>
{/if}
