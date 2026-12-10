/**
 * Bounded host-concurrency semaphore for the DNS observation resolver.
 */

import type { DnsTransportDependencies, ReleaseSlot, SlotWaiter } from './dnsTransportTypes.ts';

export class HostSemaphore {
  private active = 0;
  private generation = 0;
  private readonly queue: SlotWaiter[] = [];

  constructor(
    private readonly limit: number,
    private readonly deps: Pick<DnsTransportDependencies, 'now' | 'setTimer' | 'clearTimer'>
  ) {}

  acquire(deadlineAt?: number): Promise<ReleaseSlot | null> {
    if (deadlineAt !== undefined && deadlineAt <= this.deps.now()) return Promise.resolve(null);
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve(this.releaseFor(this.generation));
    }

    return new Promise((resolve) => {
      const waiter: SlotWaiter = { generation: this.generation, resolve, timer: null };
      if (deadlineAt !== undefined) {
        waiter.timer = this.deps.setTimer(
          () => {
            const index = this.queue.indexOf(waiter);
            if (index !== -1) this.queue.splice(index, 1);
            waiter.timer = null;
            resolve(null);
          },
          Math.max(0, deadlineAt - this.deps.now())
        );
      }
      this.queue.push(waiter);
    });
  }

  reset(): void {
    this.generation += 1;
    this.active = 0;
    for (const waiter of this.queue.splice(0)) {
      if (waiter.timer !== null) this.deps.clearTimer(waiter.timer);
      waiter.resolve(null);
    }
  }

  private releaseFor(generation: number): ReleaseSlot {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (generation !== this.generation) return;
      this.active = Math.max(0, this.active - 1);
      this.drain();
    };
  }

  private drain(): void {
    while (this.active < this.limit && this.queue.length > 0) {
      const waiter = this.queue.shift()!;
      if (waiter.generation !== this.generation) {
        waiter.resolve(null);
        continue;
      }
      if (waiter.timer !== null) this.deps.clearTimer(waiter.timer);
      this.active += 1;
      waiter.resolve(this.releaseFor(this.generation));
    }
  }
}
