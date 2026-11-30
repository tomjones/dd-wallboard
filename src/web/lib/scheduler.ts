/**
 * When each widget's data is due again. Widgets report how long to wait
 * (`refreshIn`); the scheduler asks for every active widget that is due, and
 * folds widgets due within a short window into the same request so the wall
 * makes a few batched calls instead of a drizzle of single ones.
 */

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

export interface SchedulerOptions {
  clock: Clock;
  /** Called with the ids to fetch now. The caller reports back with settle() or fail(). */
  onDue(ids: string[]): void;
  /** Widgets due within this many ms of the first one join its request. Default 2000. */
  batchWindow?: number;
}

/** The wait after a failed request: 10 s, doubling to 2 minutes. */
export function backoff(failures: number): number {
  return Math.min(120_000, 10_000 * 2 ** Math.max(0, failures - 1));
}

export class RefreshScheduler {
  private readonly clock: Clock;
  private readonly onDue: (ids: string[]) => void;
  private readonly batchWindow: number;
  /** Epoch ms each widget is next due. A widget that is absent is due now. */
  private readonly due = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private readonly inFlight = new Set<string>();
  private active: string[] = [];
  private timer: unknown;
  private timerAt = Infinity;
  private disposed = false;

  constructor(options: SchedulerOptions) {
    this.clock = options.clock;
    this.onDue = options.onDue;
    this.batchWindow = options.batchWindow ?? 2000;
  }

  /** The widgets that should be kept fresh: the current page, and the next one just before it shows. */
  setActive(ids: readonly string[]): void {
    this.active = [...new Set(ids)];
    this.plan();
  }

  /** Data arrived for a widget; ask again after `refreshIn`. */
  settle(id: string, refreshIn: number): void {
    this.inFlight.delete(id);
    this.failures.delete(id);
    this.due.set(id, this.clock.now() + Math.max(1000, refreshIn));
    this.plan();
  }

  /** The request for these widgets failed or left them out; try again with a backoff. */
  fail(ids: readonly string[]): void {
    const now = this.clock.now();
    for (const id of ids) {
      if (!this.inFlight.delete(id)) continue;
      const count = (this.failures.get(id) ?? 0) + 1;
      this.failures.set(id, count);
      this.due.set(id, now + backoff(count));
    }
    this.plan();
  }

  /** Forget in-flight requests without penalty (they were aborted on purpose). */
  release(ids: readonly string[]): void {
    for (const id of ids) this.inFlight.delete(id);
    this.plan();
  }

  /** Everything is due now: the timeframe or a variable changed. */
  invalidateAll(): void {
    this.due.clear();
    this.failures.clear();
    this.inFlight.clear();
    this.plan();
  }

  /** When a widget is next due, for tests and for deciding what to prefetch. */
  dueAt(id: string): number {
    return this.due.get(id) ?? -Infinity;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) this.clock.clearTimeout(this.timer);
    this.timer = undefined;
    this.timerAt = Infinity;
  }

  private plan(): void {
    if (this.disposed) return;
    let earliest = Infinity;
    for (const id of this.active) {
      if (this.inFlight.has(id)) continue;
      earliest = Math.min(earliest, this.dueAt(id));
    }
    if (earliest === Infinity) {
      this.clearTimer();
      return;
    }
    const now = this.clock.now();
    const at = Math.max(now, earliest);
    if (this.timer !== undefined && this.timerAt <= at) return;
    this.clearTimer();
    this.timerAt = at;
    // Even "now" goes through the clock, so several calls in one tick share a request.
    this.timer = this.clock.setTimeout(() => this.fire(), at - now);
  }

  private fire(): void {
    this.timer = undefined;
    this.timerAt = Infinity;
    if (this.disposed) return;
    const limit = this.clock.now() + this.batchWindow;
    const ids = this.active.filter((id) => !this.inFlight.has(id) && this.dueAt(id) <= limit);
    for (const id of ids) this.inFlight.add(id);
    if (ids.length > 0) this.onDue(ids);
    this.plan();
  }
}
