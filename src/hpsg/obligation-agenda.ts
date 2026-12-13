/** A keyed priority queue: pending work has one live version per key. */
export class ObligationAgenda<K, T> {
  private readonly heap: { key: K; value: T }[] = [];
  private readonly positions = new Map<K, number>();

  constructor(private readonly earlier: (left: T, right: T) => boolean) {}

  first(): T | undefined { return this.heap[0]?.value; }

  private place(index: number, entry: { key: K; value: T }): void {
    this.heap[index] = entry;
    this.positions.set(entry.key, index);
  }

  private move(index: number, entry: { key: K; value: T }): void {
    const heap = this.heap;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (!this.earlier(entry.value, heap[parent].value)) break;
      this.place(index, heap[parent]);
      index = parent;
    }
    for (;;) {
      let child = index * 2 + 1;
      if (child >= heap.length) break;
      const next = child + 1;
      if (next < heap.length && this.earlier(heap[next].value, heap[child].value)) child = next;
      if (!this.earlier(heap[child].value, entry.value)) break;
      this.place(index, heap[child]);
      index = child;
    }
    this.place(index, entry);
  }

  set(key: K, value: T): void {
    const index = this.positions.get(key) ?? this.heap.length;
    const entry = { key, value };
    if (index === this.heap.length) this.heap.push(entry);
    this.move(index, entry);
  }

  delete(key: K): void {
    const index = this.positions.get(key);
    if (index === undefined) return;
    this.positions.delete(key);
    const last = this.heap.pop()!;
    if (index < this.heap.length) this.move(index, last);
  }

  clear(): void {
    this.heap.length = 0;
    this.positions.clear();
  }
}

/** Intrusive FIFO, including constant-time removal from the middle. */
export interface ObligationLink<T> { previous?: T; next?: T }

export class ObligationBucket<T extends ObligationLink<T>> {
  first?: T;
  private last?: T;

  add(entry: T): void {
    entry.previous = this.last;
    if (this.last) this.last.next = entry;
    else this.first = entry;
    this.last = entry;
  }

  delete(entry: T): void {
    const before = entry.previous, after = entry.next;
    if (before) before.next = after;
    else this.first = after;
    if (after) after.previous = before;
    else this.last = before;
    entry.previous = entry.next = undefined;
  }
}

type CoverageNode = { longest: number; earliest: number; blocked: boolean };

/** Whether a live requested window contains an excluded deduction. */
export class ObligationCoverage<K> {
  private readonly nodes = new Map<number, CoverageNode>();
  private readonly windows = new Map<number, ObligationAgenda<K, number>>();
  private readonly base: number;

  constructor(limit: number) {
    let base = 1;
    while (base < limit) base *= 2;
    this.base = base;
  }

  blocked(): boolean { return this.nodes.get(1)?.blocked ?? false; }

  private set(start: number, longest: number, earliest: number): void {
    let index = this.base + start;
    if (longest < 0 && earliest === Infinity) this.nodes.delete(index);
    else this.nodes.set(index, { longest, earliest, blocked: earliest <= longest });
    while (index > 1) {
      index = Math.floor(index / 2);
      const left = this.nodes.get(index * 2), right = this.nodes.get(index * 2 + 1);
      if (left && right) this.nodes.set(index, {
        longest: Math.max(left.longest, right.longest),
        earliest: Math.min(left.earliest, right.earliest),
        blocked: left.blocked || right.blocked || right.earliest <= left.longest
      });
      else if (left || right) this.nodes.set(index, left ?? right!);
      else this.nodes.delete(index);
    }
  }

  request(start: number, key: K, end?: number): void {
    let bucket = this.windows.get(start);
    const old = bucket?.first() ?? -1;
    if (end !== undefined) {
      if (!bucket) this.windows.set(start, bucket = new ObligationAgenda((left, right) => left > right));
      bucket.set(key, end);
    } else if (bucket) {
      bucket.delete(key);
      if (bucket.first() === undefined) this.windows.delete(start);
    }
    const longest = bucket?.first() ?? -1;
    if (longest !== old) this.set(start, longest, this.nodes.get(this.base + start)?.earliest ?? Infinity);
  }

  exclude(start: number, end: number): void {
    this.set(start, this.windows.get(start)?.first() ?? -1, end);
  }
}
