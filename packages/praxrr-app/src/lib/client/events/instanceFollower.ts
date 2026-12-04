/**
 * Keeps one live subscription bound to a page's current instance. SvelteKit reuses a page component
 * when only a route param such as `[id]` changes, so a subscription opened once in `onMount` would stay
 * bound to the first instance. Call `follow(id)` reactively (`$: follower.follow(data.instance.id)`):
 * it (re)subscribes only when the id changes. Call `stop()` from `onDestroy`.
 *
 * Pure (no SvelteKit imports) so it is unit-testable; callers pass `enabled = browser` to make it a
 * no-op during SSR.
 */
export type InstanceFollower = {
  follow: (instanceId: number) => void;
  stop: () => void;
};

export function createInstanceFollower(
  subscribe: (instanceId: number) => () => void,
  enabled: boolean
): InstanceFollower {
  let instanceId: number | null = null;
  let unsubscribe: (() => void) | null = null;

  function stop(): void {
    unsubscribe?.();
    unsubscribe = null;
    instanceId = null;
  }

  function follow(nextId: number): void {
    if (!enabled || nextId === instanceId) return;
    stop();
    instanceId = nextId;
    unsubscribe = subscribe(nextId);
  }

  return { follow, stop };
}
