import { compareAgendaOrder, visitBeforeBirth, type AgendaOrder } from "./agenda-order";

type Obligation<K, E, F> =
  { key: K; ordinal: number; event: E } | { key: K; ordinal: number; factor: F };

/** An ordered demand ledger contains native events and factored incidences.
 * A cohort fixes an admitted daughter and a prefix of an append-only
 * posting. Widening retrieves only newly requested typed dependency keys.
 * Interleaved events keep their original admission order across keys. */
export class NativeDemandLedger<K, E, F> {
  private readonly pending = new Map<K, Obligation<K, E, F>[]>();
  private ordinal = 0;

  private append(row: Obligation<K, E, F>): void {
    const list = this.pending.get(row.key);
    if (list) list.push(row); else this.pending.set(row.key, [row]);
  }
  event(key: K, event: E): void { this.append({ key, event, ordinal: this.ordinal++ }); }
  factor(key: K, factor: F): void { this.append({ key, factor, ordinal: this.ordinal++ }); }

  drain(keys: Iterable<K> | undefined, visitEvent: (event: E) => void,
    visitFactor: (key: K, factor: F) => void): void {
    const ready: Obligation<K, E, F>[] = [];
    for (const key of keys ?? this.pending.keys()) {
      const list = this.pending.get(key);
      if (!list) continue;
      this.pending.delete(key);
      for (const row of list) ready.push(row);
    }
    ready.sort((a, b) => a.ordinal - b.ordinal);
    for (const entry of ready) {
      if ("event" in entry) visitEvent(entry.event);
      else visitFactor(entry.key, entry.factor);
    }
  }
}

/** A retained posting grows by appending daughters. A later demand can
 * admit an earlier event, so insertion and creation order need not agree.
 * Keep the ordered prefix in place. For other prefixes use disjoint
 * binary intervals, each sorted once even when many consumers resume. */
export class NativePostingOrder<T extends object> {
  private readonly indexed = new WeakMap<T[], { sorted: number; runs?: Map<number, T[]> }>();

  constructor(private readonly created: (value: T) => AgendaOrder) {}

  visit(fixed: T, rows: T[], through: number, read: (rows: T[], from: number, end: number) => void): void {
    let index = this.indexed.get(rows);
    if (!index) this.indexed.set(rows, index = { sorted: 1 });
    const created = this.created, event = created(fixed);
    const compare = (a: T, b: T) => compareAgendaOrder(created(a), created(b));
    if (!index.runs) {
      while (index.sorted < through) {
        if (compare(rows[index.sorted - 1], rows[index.sorted]) > 0) {
          index.runs = new Map();
          break;
        }
        index.sorted++;
      }
    }
    while (through > index.sorted) {
      const start = through - (through & -through);
      let run = index.runs!.get(through);
      if (!run) {
        run = rows.slice(start, through).sort(compare);
        index.runs!.set(through, run);
      }
      split(run, run.length);
      through = start;
    }
    if (through) split(rows, through);

    // Before the fixed daughter's birth it owns the pair, ordered by
    // partner. Then the partner can own an earlier visit. Within each
    // interval pairAgendaOrder is monotone in the partner's creation.
    function split(group: T[], end: number): void {
      let first = 0, last = end;
      if (event.kind === "phrase") while (first < last) {
        const mid = (first + last) >>> 1;
        if (visitBeforeBirth(created(group[mid]), event)) first = mid + 1;
        else last = mid;
      }
      if (first) read(group, 0, first);
      if (first < end) read(group, first, end);
    }
  }
}
