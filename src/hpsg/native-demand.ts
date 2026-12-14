import { compareAgendaOrder, pairAgendaOrder, visitBeforeBirth, type AgendaOrder } from "./agenda-order";
import { releaseBound, visitNativeSuccessor } from "./agenda-derivations";

interface Projection<T> {
  /** Already demanded input factors share this ledger without becoming postponed work. */
  ready?: true; fixed: T[]; rows: T[]; through: number; onLeft: boolean }
type Obligation<K, E, T> =
  { key: K; ordinal: number; event: E } | { key: K; ordinal: number; factor: Projection<T> };

/** Only an identical licensed posting and high-water mark certify that
 * another fixed daughter can use all of the same partners. Later additions
 * to that posting cannot enlarge the earlier obligation. */
export class NativeDemandLedger<K, E, T> {
  private readonly pending = new Map<K, Obligation<K, E, T>[]>();
  private ordinal = 0;

  private list(key: K): Obligation<K, E, T>[] {
    let list = this.pending.get(key);
    if (!list) this.pending.set(key, list = []);
    return list;
  }
  event(key: K, event: E): void { this.list(key).push({ key, event, ordinal: this.ordinal++ }); }
  factor(key: K, value: T, rows: T[], through: number, onLeft: boolean, ready = false): void {
    const list = this.list(key), last = list[list.length - 1];
    if (last && "factor" in last) {
      const prior = last.factor;
      if (prior.rows === rows && prior.through === through && prior.onLeft === onLeft && !!prior.ready === ready) {
        prior.fixed.push(value);
        return;
      }
    }
    const factor: Projection<T> = { fixed: [value], rows, through, onLeft };
    if (ready) factor.ready = true;
    list.push({ key, factor, ordinal: this.ordinal++ });
  }

  request(keys: Iterable<K>, visitEvent: (event: E) => void,
    visitFactor: (key: K, factor: Projection<T>) => void): void {
    const ready: Obligation<K, E, T>[] = [];
    for (const key of keys) {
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

interface Position { order: AgendaOrder; index: number }
export interface PostingPairs<T> {
  take(): { left: T; right: T } | undefined;
}

/** Look up an actual term by arrival order without copying its semantic
 * payload. Each equal-order band remains a pair of index ranges. */
function orderedPairs<T>(left: T[], nl: number, right: T[], nr: number, rule: number,
  created: (value: T) => AgendaOrder): PostingPairs<T> {
  function seek(values: T[], end: number) {
    return (floor?: AgendaOrder, strict = false): Position | undefined => {
      let lo = 0, hi = end;
      if (floor) while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const cmp = compareAgendaOrder(created(values[mid]), floor);
        if (cmp < 0 || !cmp && strict) lo = mid + 1;
        else hi = mid;
      }
      return lo < end ? { order: created(values[lo]), index: lo } : undefined;
    };
  }
  const a = seek(left, nl), b = seek(right, nr), release = releaseBound();
  let prior: Extract<AgendaOrder, { kind: "phrase" }> | undefined;
  let next: AgendaOrder | undefined, l: Position, r: Position, i = nl, j = nr;
  function offer(x: Position, y: Position) {
    const order = pairAgendaOrder(x.order, y.order, rule);
    if (!next || compareAgendaOrder(order, next) < 0) {
      next = order; l = x; r = y;
    }
  }
  return { take() {
    // Exhaust only the pair of tied bands at this order before seeking
    // the first event strictly after it. The right operand varies first.
    if (i < nl && (j >= nr || compareAgendaOrder(created(right[j]), r.order))) {
      i++; j = r.index;
    }
    if (i >= nl || compareAgendaOrder(created(left[i]), l.order)) {
      next = undefined;
      visitNativeSuccessor(a, b, rule, prior, true, release, offer);
      if (!next) return;
      prior = next;
      i = l.index; j = r.index;
    }
    return { left: left[i], right: right[j++] };
  } };
}

/** A retained posting grows by appending daughters. A later demand can
 * admit an earlier event, so insertion and creation order need not agree.
 * Keep the ordered prefix in place. For other prefixes use disjoint
 * binary intervals, each sorted once even when many consumers resume. */
export class NativePostingOrder<T extends object> {
  private readonly indexed = new WeakMap<T[], { sorted: number; runs?: Map<number, T[]> }>();

  constructor(private readonly created: (value: T) => AgendaOrder) {}

  private runs(rows: T[], through: number, split: (rows: T[], through: number) => void): void {
    let index = this.indexed.get(rows);
    if (!index) this.indexed.set(rows, index = { sorted: 1 });
    const created = this.created;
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
  }

  /** Read one original birth from the retained ordered intervals at this cut. */
  seek(rows: T[], through: number, floor?: AgendaOrder, after = false): T | undefined {
    let first: T | undefined;
    this.runs(rows, through, (group, end) => {
      let low = 0, high = end;
      if (floor) while (low < high) {
        const middle = (low + high) >>> 1;
        const cmp = compareAgendaOrder(this.created(group[middle]), floor);
        if (cmp < 0 || !cmp && after) low = middle + 1;
        else high = middle;
      }
      if (low < end && (!first || compareAgendaOrder(this.created(group[low]), this.created(first)) < 0))
        first = group[low];
    });
    return first;
  }

  pairs(group: Projection<T>, rule: number, read: (pairs: PostingPairs<T>) => void): void {
    const { fixed, rows, through, onLeft } = group;
    this.runs(fixed, fixed.length, (a, na) => {
      this.runs(rows, through, (b, nb) =>
        read(onLeft ? orderedPairs(b, nb, a, na, rule, this.created) : orderedPairs(a, na, b, nb, rule, this.created)));
    });
  }

  visit(fixed: T, rows: T[], through: number, read: (rows: T[], from: number, end: number) => void): void {
    const created = this.created, event = created(fixed);
    this.runs(rows, through, split);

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
