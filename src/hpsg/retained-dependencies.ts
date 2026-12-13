/** One occurrence or posting segment in the producer's original order.
 * Save the version when scheduling a read. A new live interval of the
 * same occurrence cannot satisfy a read scheduled in an earlier one. */
export interface RetainedDemand<T> {
  readonly payload: T;
  readonly live: boolean;
  readonly version: number;
}

interface Demand<T> extends RetainedDemand<T> {
  live: boolean;
  version: number;
  missing: number;
  queued: boolean;
  keys?: readonly object[];
}

/** Parse-local incidence between ordered cohorts and their exact obligations.
 * Keys and witnesses are interned by their producer. Different witnesses for
 * one key must be interchangeable. An occurrence-sensitive assumption (e.g.
 * a binding at an earlier agenda epoch) needs its own key. */
export class RetainedDependencies<T> {
  private readonly witnesses = new Map<object, Set<object>>();
  private readonly consumers = new Map<object, Set<Demand<T>>>();
  private readonly pending: Demand<T>[] = [];
  private notifying = false;

  constructor(
    private readonly release: (handle: RetainedDemand<T>) => void,
    private readonly invalidate: (handle: RetainedDemand<T>) => void,
  ) {}

  retain(payload: T, requires: readonly object[]): RetainedDemand<T> {
    const row: Demand<T> = { payload, keys: requires, live: false, version: 0, missing: 0, queued: false };
    for (const key of requires) {
      let rows = this.consumers.get(key);
      if (!rows) this.consumers.set(key, rows = new Set());
      if (rows.has(row)) continue;
      rows.add(row);
      if (!this.witnesses.has(key)) row.missing++;
    }
    if (!row.missing) {
      this.queue(row);
      this.notify();
    }
    return row;
  }

  support(key: object, witness: object): void {
    const active = this.witnesses.get(key);
    if (active) {
      active.add(witness);
      return;
    }
    this.witnesses.set(key, new Set([witness]));
    const rows = this.consumers.get(key);
    if (!rows) return;
    for (const row of rows) if (--row.missing === 0) this.queue(row);
    this.notify();
  }

  withdraw(key: object, witness: object): void {
    const active = this.witnesses.get(key);
    if (!active?.delete(witness) || active.size) return;
    this.witnesses.delete(key);
    const rows = this.consumers.get(key);
    if (!rows) return;
    for (const row of rows) if (row.missing++ === 0) this.queue(row);
    this.notify();
  }

  retire(handle: RetainedDemand<T>): void {
    const row = handle as Demand<T>;
    if (!row.keys) return;
    for (const key of row.keys) {
      const rows = this.consumers.get(key);
      if (rows?.delete(row) && !rows.size) this.consumers.delete(key);
    }
    row.keys = undefined;
    if (row.live) {
      this.queue(row);
      this.notify();
    }
  }

  private queue(row: Demand<T>): void {
    if (row.queued) return;
    row.queued = true;
    this.pending.push(row);
  }

  // Finish updating the affected incidence list before notifying readers.
  // A reader can retire a pending group or signal a downstream obligation.
  // Publish only the resulting live interval, without recursive dispatch.
  private notify(): void {
    if (this.notifying || !this.pending.length) return;
    this.notifying = true;
    try {
      for (let i = 0; i < this.pending.length; i++) {
        const row = this.pending[i];
        row.queued = false;
        const live = !!row.keys && !row.missing;
        if (row.live === live) continue;
        row.live = live;
        row.version++;
        if (live) this.release(row);
        else this.invalidate(row);
      }
    } finally {
      this.pending.length = 0;
      this.notifying = false;
    }
  }
}
