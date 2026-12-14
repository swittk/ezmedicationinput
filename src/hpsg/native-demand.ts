import { compareAgendaOrder, pairAgendaOrder, visitBeforeBirth, type AgendaOrder } from "./agenda-order";
import { releaseBound, visitNativeSuccessor } from "./agenda-derivations";
import type { NativeIncidenceSupport, NativeIncidenceSelector, NativeIncidenceClassification } from "./native-incidence-ownership";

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


export interface NativePostingLifetime<T> {
  live(value: T): boolean;
  watch(value: T, changed: () => void): void;
  inspect(): void;
  retain(): void;
}
interface PostingSupportOwner<T> {
  readonly axis: object;
  live?(value: T): boolean;
  watch?(value: T, changed: () => void): void;
  point?(value: T): NativeIncidenceSupport;
  union?(left: NativeIncidenceSupport, right: NativeIncidenceSupport): NativeIncidenceSupport;
  inspect(): void;
  retain(): void;
}
export interface NativePostingSupport<T> extends PostingSupportOwner<T> {
  point(value: T): NativeIncidenceSupport;
  union(left: NativeIncidenceSupport, right: NativeIncidenceSupport): NativeIncidenceSupport;
}
export interface NativePostingSelection<T> {
  readonly support: NativePostingSupport<T>;
  readonly selector: NativeIncidenceSelector;
}
export interface NativePostingPairSelection<T> {
  readonly left: NativePostingSupport<T>;
  readonly right: NativePostingSupport<T>;
  revision(): number;
  classify(left: NativeIncidenceSupport, right: NativeIncidenceSupport): NativeIncidenceClassification;
}
interface LocatedPostingPair<T> {
  readonly left: T; readonly right: T;
  readonly leftIndex: number; readonly rightIndex: number;
  readonly order: Extract<AgendaOrder, { kind: "phrase" }>;
}
interface PostingSupportNode<T> {
  version: number;
  active: number;
  readonly from: number;
  readonly through: number;
  readonly owner: PostingSupportOwner<T>;
  support?: NativeIncidenceSupport;
  first?: PostingSupportNode<T>;
  second?: PostingSupportNode<T>;
  parent?: PostingSupportNode<T>;
}
interface PostingSupportIndex<T> {
  through: number;
  readonly roots: PostingSupportNode<T>[];
}

function joinPostingSupport<T>(owner: PostingSupportOwner<T>, first?: NativeIncidenceSupport,
  second?: NativeIncidenceSupport): NativeIncidenceSupport | undefined {
  return !first ? second : !second ? first : owner.union!(first, second);
}

interface Position { order: AgendaOrder; index: number }
export interface PostingPairs<T> {
  take(): { left: T; right: T } | undefined;
}

/** Look up an actual term by arrival order without copying its semantic
 * payload. Each equal-order band remains a pair of index ranges. */
function orderedPairs<T>(left: T[], nl: number, right: T[], nr: number, rule: number,
  created: (value: T) => AgendaOrder, leftFrom = 0, rightFrom = 0,
  after?: LocatedPostingPair<T>, leftNext?: (from: number, end: number) => number | undefined,
  rightNext?: (from: number, end: number) => number | undefined): { take(): LocatedPostingPair<T> | undefined } {
  function seek(values: T[], start: number, end: number, live?: (from: number, end: number) => number | undefined) {
    return (floor?: AgendaOrder, strict = false): Position | undefined => {
      let lo = start, hi = end;
      if (floor) while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const cmp = compareAgendaOrder(created(values[mid]), floor);
        if (cmp < 0 || !cmp && strict) lo = mid + 1;
        else hi = mid;
      }
      const index = live ? live(lo, end) : lo;
      return index !== undefined && index < end ? { order: created(values[index]), index } : undefined;
    };
  }
  const a = seek(left, leftFrom, nl, leftNext), b = seek(right, rightFrom, nr, rightNext), release = releaseBound();
  let prior = after?.order, inclusive = !!after;
  let next: AgendaOrder | undefined, l: Position, r: Position, i = nl, j = nr;
  function offer(x: Position, y: Position) {
    const order = pairAgendaOrder(x.order, y.order, rule);
    if (!next || compareAgendaOrder(order, next) < 0) {
      next = order; l = x; r = y;
    }
  }
  return { take() {
    for (;;) {
      if (i < nl && leftNext) {
        const live = leftNext(i, nl) ?? nl;
        if (live !== i) { i = live; j = r.index; }
      }
      if (j < nr && rightNext) j = rightNext(j, nr) ?? nr;
      // Exhaust only this pair of tied bands. The right operand varies first.
      if (i < nl && (j >= nr || compareAgendaOrder(created(right[j]), r.order))) {
        i = leftNext ? leftNext(i + 1, nl) ?? nl : i + 1;
        j = rightNext ? rightNext(r.index, nr) ?? nr : r.index;
        // Retirement of the entire right band leaves no pair at this event.
        if (j >= nr || compareAgendaOrder(created(right[j]), r.order)) i = nl;
      }
      if (i >= nl || compareAgendaOrder(created(left[i]), l.order)) {
        next = undefined;
        visitNativeSuccessor(a, b, rule, prior, !inclusive, release, offer);
        if (!next) return;
        prior = next;
        i = l.index; j = r.index;
        if (inclusive && after && !compareAgendaOrder(prior, after.order)) {
          i = Math.max(i, after.leftIndex);
          if (i === after.leftIndex) j = Math.max(j, after.rightIndex + 1);
        }
        inclusive = false;
        continue;
      }
      const leftIndex = i, rightIndex = j++;
      return { left: left[leftIndex], right: right[rightIndex],
        leftIndex, rightIndex, order: prior! };
    }
  } };
}

/** A retained posting grows by appending daughters. A later demand can
 * admit an earlier event, so insertion and creation order need not agree.
 * Keep the ordered prefix in place. For other prefixes use disjoint
 * binary intervals, each sorted once even when many consumers resume. */
export class NativePostingOrder<T extends object> {
  private readonly indexed = new WeakMap<T[], { sorted: number; runs?: Map<number, T[]> }>();

  private readonly life?: PostingSupportOwner<T>;
  constructor(private readonly created: (value: T) => AgendaOrder, lifetime?: NativePostingLifetime<T>) {
    if (lifetime) this.life = { axis: {}, ...lifetime };
  }

  private readonly supported = new WeakMap<T[], WeakMap<object, PostingSupportIndex<T>>>();
  private readonly changing = new WeakMap<T, PostingSupportNode<T>[]>();
  private supportVersion = 0;


  /** Summaries describe positions in the original run. Liveness and native
   * membership change there; neither publication changes creation order. */
  private supportIndex(rows: T[], through: number, owner: PostingSupportOwner<T>): PostingSupportIndex<T> {
    owner.inspect();
    let axes = this.supported.get(rows);
    if (!axes) { this.supported.set(rows, axes = new WeakMap()); owner.retain(); }
    let index = axes.get(owner.axis);
    if (!index) {
      axes.set(owner.axis, index = { through: 0, roots: [] });
      owner.retain();
    }
    while (index.through < through) {
      const from = index.through++, value = rows[from], active = !owner.live || owner.live(value);
      let node: PostingSupportNode<T> = {
        from, through: from + 1, owner, version: 0, active: active ? 1 : 0,
        support: active ? owner.point?.(value) : undefined
      };
      owner.retain();
      if (active) {
        let changing = this.changing.get(value);
        if (!changing) {
          this.changing.set(value, changing = []);
          owner.watch?.(value, () => this.changed(value));
        }
        changing.push(node);
        owner.retain();
      }
      for (;;) {
        const previous = index.roots[index.roots.length - 1];
        owner.inspect();
        if (!previous || previous.through - previous.from !== node.through - node.from) break;
        index.roots.pop();
        const parent: PostingSupportNode<T> = {
          from: previous.from, through: node.through, owner, version: 0,
          active: previous.active + node.active,
          support: joinPostingSupport(owner, previous.support, node.support), first: previous, second: node
        };
        previous.parent = node.parent = parent;
        node = parent;
        owner.retain();
      }
      index.roots.push(node);
    }
    return index;
  }

  /** Publish the original live state before detaching terminal update links.
   * Every ancestor is stamped even when another position has the same ID. */
  changed(value: T): void {
    const leaves = this.changing.get(value);
    if (!leaves) return;
    let retained = 0;
    const version = ++this.supportVersion;
    for (const leaf of leaves) {
      const owner = leaf.owner, active = !owner.live || owner.live(value);
      owner.inspect();
      if (active) leaves[retained++] = leaf;
      const support = active ? owner.point?.(value) : undefined;
      if (support === leaf.support && leaf.active === Number(active)) continue;
      leaf.support = support; leaf.active = Number(active); leaf.version = version;
      owner.retain();
      for (let node = leaf.parent; node; node = node.parent) {
        owner.inspect();
        node.support = joinPostingSupport(owner, node.first!.support, node.second!.support);
        node.active = node.first!.active + node.second!.active;
        node.version = version;
        owner.retain();
      }
    }
    if (retained) leaves.length = retained; else this.changing.delete(value);
  }

  private nextLive(node: PostingSupportNode<T>, from: number, through: number): number | undefined {
    node.owner.inspect();
    if (!node.active || node.through <= from || node.from >= through) return;
    if (node.active === node.through - node.from) return Math.max(from, node.from);
    const first = this.nextLive(node.first!, from, through);
    return first === undefined ? this.nextLive(node.second!, from, through) : first;
  }

  next(rows: T[], from: number, through: number, selection?: NativePostingSelection<T>): number | undefined {
    if (from >= through) return;
    const owner = selection?.support ?? this.life;
    if (!owner) return from;
    const index = this.supportIndex(rows, through, owner);
    if (!selection) {
      for (const root of index.roots) {
        const next = this.nextLive(root, from, through);
        if (next !== undefined) return next;
      }
      return;
    }
    const { selector } = selection, nextLive = (node: PostingSupportNode<T>) => this.nextLive(node, from, through);
    function find(node: PostingSupportNode<T>): number | undefined {
      owner!.inspect();
      if (!node.active || node.through <= from || node.from >= through) return;
      const support = node.support!;
      if (!node.first)
        return selector.contains(support.origin) ? node.from : undefined;
      if (node.from >= from && node.through <= through) {
        const state = selector.classify(support);
        if (state === "none") return;
        if (state === "all") return nextLive(node);
      }
      const first = find(node.first);
      return first === undefined ? find(node.second!) : first;
    }
    for (const root of index.roots) {
      const next = find(root);
      if (next !== undefined) return next;
    }
  }

  /** A captured prefix consists of existing run nodes. Join only its binary
   * fringe; these views read their original children's updated summaries. */
  private supportCut(rows: T[], through: number, owner: PostingSupportOwner<T>): PostingSupportNode<T> | undefined {
    const index = this.supportIndex(rows, through, owner), parts: PostingSupportNode<T>[] = [];
    function collect(node: PostingSupportNode<T>): void {
      owner.inspect();
      if (node.from >= through) return;
      if (node.through <= through) { parts.push(node); return; }
      collect(node.first!);
      collect(node.second!);
    }
    for (const root of index.roots) collect(root);
    function join(from: number, end: number): PostingSupportNode<T> {
      if (end === from + 1) return parts[from];
      const mid = (from + end) >>> 1, first = join(from, mid), second = join(mid, end);
      let version = -1, support: NativeIncidenceSupport | undefined;
      owner.retain();
      return {
        from: first.from, through: second.through, first, second, owner,
        get active() { owner.inspect(); return first.active + second.active; },
        get version() {
          owner.inspect();
          return Math.max(first.version, second.version);
        },
        get support() {
          const current = this.version;
          if (current !== version) {
            support = joinPostingSupport(owner, first.support, second.support);
            version = current;
            owner.retain();
          }
          return support;
        }
      };
    }
    return parts.length ? join(0, parts.length) : undefined;
  }

  /** Ownership subdivides this original cursor's source intervals. Its single
   * nominated head still enters the existing agenda; no Work or independent
   * posting order is created for the internal support rectangles. */
  private selectedPairs(left: T[], nl: number, right: T[], nr: number, rule: number,
    selection: NativePostingPairSelection<T>, fixedLeft: boolean): PostingPairs<T> {
    const a = this.supportCut(left, nl, selection.left);
    const b = this.supportCut(right, nr, selection.right);
    if (!a || !b) return { take() { return undefined; } };
    const created = this.created, charge = selection.left;
    const nextLive = (node: PostingSupportNode<T>, from: number, end: number) => this.nextLive(node, from, end);
    let after: LocatedPostingPair<T> | undefined;
    interface Selected {
      peek(): LocatedPostingPair<T> | undefined;
      consume(): void;
    }
    function compare(a: LocatedPostingPair<T>, b: LocatedPostingPair<T>): number {
      charge.inspect();
      return compareAgendaOrder(a.order, b.order) ||
        a.leftIndex - b.leftIndex || a.rightIndex - b.rightIndex;
    }
    function cursor(a: PostingSupportNode<T>, b: PostingSupportNode<T>): Selected {
      let av = -1, bv = -1, revision = -1;
      let state: NativeIncidenceClassification | undefined;
      let stream: ReturnType<typeof orderedPairs<T>> | undefined;
      let first: Selected | undefined, second: Selected | undefined, chosen: Selected | undefined;
      let loaded = false, head: LocatedPostingPair<T> | undefined;
      charge.retain();
      return {
        peek() {
          charge.inspect();
          const currentA = a.version, currentB = b.version, current = selection.revision();
          const stale = head && after && compare(head, after) <= 0;
          if (currentA !== av || currentB !== bv || current !== revision || stale) {
            av = currentA; bv = currentB; revision = current;
            const leftSupport = a.support, rightSupport = b.support;
            state = leftSupport && rightSupport ? selection.classify(leftSupport, rightSupport) : "none";
            loaded = false; head = undefined;
            if (state === "all") {
              stream = orderedPairs(left, a.through, right, b.through, rule, created, a.from, b.from, after,
                (from, end) => nextLive(a, from, end), (from, end) => nextLive(b, from, end));
            } else if (state === "mixed" && !first) {
              // Split the demanded fixed axis first, so a mixed whole product
              // creates at most one row per actual fixed operand before
              // its opposite ownership projection can skip whole cuts.
              // An exact pair cannot be mixed.
              if (a.first && (fixedLeft || !b.first)) {
                first = cursor(a.first, b); second = cursor(a.second!, b);
              } else if (b.first) {
                first = cursor(a, b.first); second = cursor(a, b.second!);
              } else throw new TypeError("Mixed native ownership at an actual input pair");
            }
          }
          if (loaded) return head;
          loaded = true;
          if (state === "all") head = stream!.take();
          else if (state === "mixed") {
            const x = first!.peek(), y = second!.peek();
            chosen = !x ? second : !y || compare(x, y) <= 0 ? first : second;
            head = chosen === first ? x : y;
          }
          charge.retain();
          return head;
        },
        consume() {
          if (state === "mixed") chosen!.consume();
          loaded = false; head = undefined;
        }
      };
    }
    const selected = cursor(a, b);
    return { take() {
      const pair = selected.peek();
      if (pair) { after = pair; selected.consume(); }
      return pair;
    } };
  }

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

  pairs(group: Projection<T>, rule: number, read: (pairs: PostingPairs<T>) => void,
    selection?: NativePostingPairSelection<T>): void {
    const { fixed, rows, through, onLeft } = group;
    const pairs = (left: T[], nl: number, right: T[], nr: number): PostingPairs<T> => {
      if (selection) return this.selectedPairs(left, nl, right, nr, rule, selection, !onLeft);
      if (!this.life) return orderedPairs(left, nl, right, nr, rule, this.created);
      const a = this.supportCut(left, nl, this.life), b = this.supportCut(right, nr, this.life);
      if (!a || !b) return { take() { return undefined; } };
      return orderedPairs(left, nl, right, nr, rule, this.created, 0, 0, undefined,
        (from, end) => this.nextLive(a, from, end), (from, end) => this.nextLive(b, from, end));
    };
    this.runs(fixed, fixed.length, (a, na) => {
      this.runs(rows, through, (b, nb) => read(onLeft ? pairs(b, nb, a, na) : pairs(a, na, b, nb)));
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
