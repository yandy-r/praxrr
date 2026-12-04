/**
 * FIFO concurrency limiter for parser requests.
 *
 * The parser admits a fixed number of non-health requests and answers `503`
 * (no queue) beyond that, so the app queues locally instead of fanning out.
 */
export class RequestLimiter {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private limit = 1;

  constructor(limit: number) {
    this.setLimit(limit);
  }

  /** Apply a new limit to queued and future tasks while active tasks finish normally. */
  setLimit(limit: number): void {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError('RequestLimiter limit must be a positive integer');
    }
    this.limit = limit;
    this.drain();
  }

  private drain(): void {
    while (this.active < this.limit && this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      this.active += 1;
      next();
    }
  }

  /** Run `task` once a slot is free; the slot is released even when `task` throws. */
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    } else {
      this.active += 1;
    }
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.drain();
    }
  }
}
