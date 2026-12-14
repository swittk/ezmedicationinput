import type { HpsgMotherAcceptance, HpsgSign } from "./signature";
import { RetainedDependencies, type RetainedDemand } from "./retained-dependencies";

/** Membership belongs to the original lexical gates. Independent immutable
 * exclusions have no live transitions to publish. */
export interface DeferredLeaves {
  /** Original gate owner and immutable exclusions identify subscription scope,
   * never certify that its live membership stayed unchanged. */
  readonly scope?: object;
  readonly exclusions?: ReadonlySet<HpsgSign>;
  has(sign: HpsgSign): boolean;
  /** Queue the affected original source; read after the gate update drains. */
  onChange?(changed: (sign: HpsgSign, blocked: boolean) => void): () => void;
  replaceBlocked?(prior: HpsgSign, next: HpsgSign): boolean;
}

export interface DaughterFactors {
  readonly scope?: { key: object; admits(start: number, end: number): boolean };
  /** Interior cuts through an indivisible signed argument. */
  readonly lexical?: readonly (object | undefined)[];
  /** An obligation depends on which side the sign occupies. */
  project(sign: HpsgSign): { readonly left?: object; readonly right?: object } | undefined;
  /** The same original obligations observed on an owned native source. */
  source?(payload: object): { readonly left?: object; readonly right?: object } | undefined;
}

/** Append ordinals are stable, including when a term is withdrawn. Only
 * live subtrees are populated. A prefix or suffix query visits paths to
 * the boundary and its live answers, never paths to all suspended terms. */
interface Branch<T> { low?: Branch<T>; high?: Branch<T>; value?: T }

class LiveRange<T> {
  private root?: Branch<T>;
  private size = 1;

  set(index: number, value?: T): void {
    while (this.size <= index) {
      if (this.root) this.root = { low: this.root };
      this.size *= 2;
    }
    this.root = this.write(this.root, this.size, index, value);
  }

  private write(node: Branch<T> | undefined, size: number, index: number, value?: T): Branch<T> | undefined {
    if (size === 1) return value === undefined ? undefined : { value };
    node ??= {};
    size /= 2;
    if (index < size) node.low = this.write(node.low, size, index, value);
    else node.high = this.write(node.high, size, index - size, value);
    return node.low || node.high ? node : undefined;
  }

  visit(start: number, end: number, read: (value: T) => void): void {
    function walk(node: Branch<T>, at: number, size: number): void {
      if (size === 1) { read(node.value!); return; }
      const half = size / 2, mid = at + half;
      if (node.low && start < mid) walk(node.low, at, half);
      if (node.high && end > mid) walk(node.high, mid, half);
    }
    if (this.root && start < this.size && start < end) walk(this.root, 0, this.size);
  }
}

interface Posting<T, R> {
  through: number;
  queries: number;
  groups: Map<Gate<T, R> | undefined, Group<T, R>>;
  active: LiveRange<Group<T, R>>;
  waiting: LiveRange<Query<T, R>>;
}

interface Group<T, R> {
  owner: Posting<T, R>;
  slot: number;
  firstQuery: number;
  gate?: Gate<T, R>;
  entries: T[];
  positions: number[];
}

interface Query<T, R> {
  owner: Posting<T, R>;
  slot: number;
  groups: number;
  through: number;
  turn: number;
  remaining: number;
  gate?: Gate<T, R>;
  fixed: T;
  relation: R;
  onLeft: boolean;
}

interface Life {
  since: number;
  until: number;
  drain: number;
  prior?: Life;
}

interface Incidence<T, R> {
  cut?: boolean;
  native?: Set<HpsgSign>;
  groups?: Group<T, R>[];
  queries?: Set<Query<T, R>>;
  life?: Life;
  order?: Order;
  origins?: Map<Posting<T, R>, { onLeft: boolean; widths: number[]; turns: number[] }>;
}

interface Order { first: number; slot: number }

function earlier(order: Order, first: number, slot: number): void {
  if (first < order.first || first === order.first && slot < order.slot) {
    order.first = first;
    order.slot = slot;
  }
}

type Gate<T, R> = RetainedDemand<Incidence<T, R>>;

const always: Life = { since: 0, until: Infinity, drain: Infinity };

/** A query was delivered either immediately or at an earlier drain
 * with both gates open. The native chart only adds support. Withdrawals
 * add one interval per transition, never a delivered-pair table. */
function issued(a: Life, b: Life, turn: number, lastDrain: number): boolean {
  for (;;) {
    const since = Math.max(a.since, b.since);
    if (since <= turn && turn <= Math.min(a.until, b.until) ||
        Math.max(since, turn) <= Math.min(lastDrain, a.drain, b.drain)) return true;
    if (a.since > b.since) {
      if (!a.prior || a.prior.until < turn) return false;
      a = a.prior;
    } else {
      if (!b.prior || b.prior.until < turn) return false;
      b = b.prior;
    }
  }
}

function prefix(positions: number[], through: number): number {
  let lo = 0, hi = positions.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (positions[mid] <= through) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Only retraction can bring back a conjunction with no pending
 * request from its first live interval. Locate its first incidence on
 * either side from the original widths, without keeping old pairs. */
function origin<T, R>(fixed: Gate<T, R>, neighbor: Gate<T, R>, onLeft: boolean, order: Order): void {
  const postings = fixed.payload.origins;
  if (!postings) return;
  for (const [posting, events] of postings) {
    if (events.turns[0] > order.first) break;
    if (events.onLeft !== onLeft) continue;
    const group = posting.groups.get(neighbor);
    if (!group) continue;
    const i = prefix(events.widths, group.slot);
    if (i < events.turns.length) earlier(order, events.turns[i], group.slot);
  }
}

/** Keep one snapshot per fixed occurrence and one group per projected
 * neighbor. Only the later opening endpoint joins the two live ranges. */
export class DaughterDemand<T extends { readonly sign?: HpsgSign }, R> {
  private readonly starts = new WeakMap<T[], Posting<T, R>>();
  private readonly ends = new WeakMap<T[], Posting<T, R>>();
  private readonly single = new Map<object, Gate<T, R>>();
  private readonly lexical = new Map<Gate<T, R>, Map<Gate<T, R>, Gate<T, R>>>();
  private readonly ready = new Set<Gate<T, R>>();
  private readonly leaves = new Set<Gate<T, R>>();
  private readonly cuts = new WeakMap<HpsgSign, Gate<T, R>>();
  private nativeObservers?: Set<(sign: HpsgSign, blocked: boolean) => void>;
  private spanScope?: ((start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]) => boolean) & {
    unrestricted(): boolean;
  };
  private indexed = 0;
  private turn = 0;
  private lastDrain = 0;
  private readonly dependencies = new RetainedDependencies<Incidence<T, R>>(
    h => this.update(h, true), h => this.update(h, false)
  );

  constructor(private readonly factors: DaughterFactors,
    private readonly publish?: (target: object, key: unknown, before: unknown, after: unknown) => void) {}

  private update(handle: Gate<T, R>, live: boolean): void {
    const p = handle.payload;
    this.publish?.(handle, "live", !live, live);
    if (p.cut && !live) this.leaves.add(handle);
    if (live) {
      this.ready.add(handle);
      p.life = { since: ++this.turn, until: Infinity, drain: Infinity, prior: p.life };
    } else {
      this.ready.delete(handle);
      p.life!.until = this.turn;
      p.life!.drain = this.lastDrain;
    }
    if (p.groups) for (const g of p.groups) g.owner.active.set(g.slot, live ? g : undefined);
    if (p.queries) for (const q of p.queries) q.owner.waiting.set(q.slot, live ? q : undefined);
    if (p.native && this.nativeObservers) for (const sign of p.native)
      for (const changed of this.nativeObservers) changed(sign, !live);
  }

  private gate(key?: object): Gate<T, R> | undefined {
    if (!key) return;
    let handle = this.single.get(key);
    if (!handle) this.single.set(key, handle = this.dependencies.retain({}, [key]));
    return handle;
  }

  // Only an actual lexical span can itself depend on two endpoints.
  private block(a: object | undefined, b: object | undefined): Gate<T, R> | undefined {
    const first = this.gate(a ?? b);
    if (!first) return;
    if (!a || !b || a === b) {
      first.payload.order ??= { first: ++this.turn, slot: 0 };
      return first;
    }
    const second = this.gate(b)!;
    let row = this.lexical.get(first);
    if (!row) this.lexical.set(first, row = new Map());
    let handle = row.get(second);
    if (!handle) row.set(second, handle = this.dependencies.retain({ order: { first: ++this.turn, slot: 0 } }, [a, b]));
    return handle;
  }

  // Each disjoint group of a postponed publication contains at least
  // one entry. Reserve its order before a younger query can pass it.
  reserve(width: number): number {
    const prior = this.turn;
    this.turn += width;
    return prior;
  }

  select(fixed: T, sign: HpsgSign, relation: R, onLeft: boolean, entries: T[], deliver: (group: T[]) => void,
    reserved?: number): void {
    const fixedTerms = this.factors.project(sign);
    const gate = this.gate(onLeft ? fixedTerms?.right : fixedTerms?.left);
    const postings = onLeft ? this.ends : this.starts;
    let posting = postings.get(entries);
    if (!posting) postings.set(entries, posting = { through: 0, queries: 0, groups: new Map(),
      active: new LiveRange(), waiting: new LiveRange() });
    while (posting.through < entries.length) {
      const entry = entries[posting.through++], other = entry.sign;
      if (!other) continue;
      const terms = this.factors.project(other);
      const term = onLeft ? terms?.left : terms?.right;
      const neighbor = this.gate(term);
      let group = posting.groups.get(neighbor);
      if (!group) {
        group = { owner: posting, slot: posting.groups.size, firstQuery: posting.queries,
          gate: neighbor, entries: [], positions: [] };
        posting.groups.set(neighbor, group);
        if (neighbor) (neighbor.payload.groups ??= []).push(group);
        if (!neighbor || neighbor.live) posting.active.set(group.slot, group);
      }
      group.entries.push(entry);
      group.positions.push(posting.through);
    }
    const groups = posting.groups.size, turn = reserved ?? ++this.turn;
    if (gate && groups) {
      const starts = gate.payload.origins ??= new Map();
      let events = starts.get(posting);
      if (!events) starts.set(posting, events = { onLeft, widths: [], turns: [] });
      if (events.widths[events.widths.length - 1] !== groups) {
        events.widths.push(groups);
        events.turns.push(turn);
      }
    }
    let remaining = groups;
    if (!gate || gate.live) posting.active.visit(0, groups, group => {
      remaining--;
      const single = !gate || !group.gate || gate === group.gate ? gate ?? group.gate : undefined;
      if (single) single.payload.order ??= { first: turn, slot: group.slot };
      deliver(group.entries);
    });
    if (!remaining) return;
    const query = { owner: posting, slot: posting.queries++, groups, through: posting.through,
      turn, remaining, gate, fixed, relation, onLeft };
    if (gate) (gate.payload.queries ??= new Set()).add(query);
    if (!gate || gate.live) posting.waiting.set(query.slot, query);
  }

  /** Replacement preserves the chart slot and both lexical boundaries.
   * A slot not yet indexed will expose its current occupant on first use. */
  replaceLeaf(prior: HpsgSign, next: HpsgSign): void {
    const gate = this.cuts.get(prior);
    if (!gate) return;
    this.cuts.delete(prior);
    this.cuts.set(next, gate);
    gate.payload.native!.delete(prior);
    gate.payload.native!.add(next);
  }

  private registerNative(sign: HpsgSign): void {
    if (this.cuts.has(sign)) return;
    const lexical = this.factors.lexical;
    if (!lexical?.length) return;
    const block = this.block(lexical[sign.span.start], lexical[sign.span.end]);
    if (!block) return;
    this.cuts.set(sign, block);
    (block.payload.native ??= new Set()).add(sign);
    if (block.payload.cut) return;
    block.payload.cut = true;
    if (!block.live) this.leaves.add(block);
  }

  /** The chart publishes this exact slot before a live forest can read it.
   * Its original lexical incidence is installed before nativeChanged fires. */
  publishNative(previous: HpsgSign | undefined, next: HpsgSign, slot: number): void {
    if (previous && previous !== next) {
      const prior = this.cuts.get(previous);
      if (prior) { prior.payload.native!.delete(previous); this.cuts.delete(previous); }
    }
    this.registerNative(next);
    if (slot === this.indexed) this.indexed++;
  }

  /** Initial original membership is indexed once. Later chart publications
   * advance the same native incidence directly at their exact source slot. */
  defer(signs: readonly HpsgSign[], prior?: ReadonlySet<HpsgSign>): DeferredLeaves | undefined {
    const lexical = this.factors.lexical;
    if (!lexical?.length) return prior;
    for (; this.indexed < signs.length; this.indexed++) this.registerNative(signs[this.indexed]);
    // Keep the source observable while all gates are open: a later actual
    // withdrawal still belongs to this same original membership relation.
    return {
      scope: this, exclusions: prior,
      has: sign => this.cuts.get(sign)?.live === false || prior?.has(sign) === true,
      onChange: changed => {
        const observer = (sign: HpsgSign, blocked: boolean) => {
          if (!prior?.has(sign)) changed(sign, blocked);
        };
        (this.nativeObservers ??= new Set()).add(observer);
        return () => { this.nativeObservers!.delete(observer); };
      },
      // A chart replacement moves one original member under its actual
      // blocked gate. The chart separately publishes the identity change.
      replaceBlocked: prior ? undefined : (old, next) => {
        if (this.cuts.get(old)?.live !== false) return false;
        this.replaceLeaf(old, next);
        return true;
      }
    };
  }

  /** Keep a staged span under the same signed obligation as the live
   * postings. An unmet witness reopens both in the next selection. */
  stagedScope() {
    const scope = this.factors.scope;
    if (!scope) return;
    const block = this.block(scope.key, undefined)!;
    if (!block.live) this.leaves.add(block);
    // Keep the original gate observable while open, so a real withdrawal
    // invalidates already admitted span readers through that same source.
    return this.spanScope ??= Object.assign((start: number, end: number,
      observe?: HpsgMotherAcceptance["observeLive"]) => {
      if (scope.admits(start, end)) return true;
      observe?.(() => block.live, block, "live");
      return block.live;
    }, { unrestricted: () => block.live });
  }

  support(key: object, witness: object): void {
    this.dependencies.support(key, witness);
  }

  withdraw(key: object, witness: object): void {
    this.dependencies.withdraw(key, witness);
  }

  drain(visit: (fixed: T, relation: R, onLeft: boolean, entries: T[], limit: number) => void): boolean {
    let admitted = false;
    const previous = this.lastDrain;
    this.lastDrain = ++this.turn;
    for (const handle of this.ready) {
      if (this.leaves.delete(handle)) admitted = true;
      this.ready.delete(handle);
      const { groups, queries, life } = handle.payload;
      if (!groups && !queries?.size) continue;
      // Preserve FIFO between distinct obligations, then between their
      // requests. Only live answers enter this temporary ordering index.
      const left = new Map<Gate<T, R>, Order>(), right = new Map<Gate<T, R>, Order>();
      const hits: { q: Query<T, R>; g: Group<T, R>; order: Order }[] = [];
      const join = (q: Query<T, R>, g: Group<T, R>) => {
        if (issued(q.gate?.payload.life ?? always, g.gate?.payload.life ?? always, q.turn, previous)) return;
        const a = q.onLeft ? g.gate : q.gate, b = q.onLeft ? q.gate : g.gate;
        const pair = a && b && a !== b;
        const other = pair ? (a === handle ? b! : a!) : handle;
        const side = pair && a !== handle ? right : left;
        let order = side.get(other);
        if (!order) {
          const leaf = pair ? this.lexical.get(a!)?.get(b!) : handle;
          order = leaf?.payload.order ?? { first: Infinity, slot: 0 };
          if (pair && life!.prior) {
            origin(a!, b!, false, order);
            origin(b!, a!, true, order);
          }
          if (!pair) handle.payload.order = order;
          side.set(other, order);
        }
        earlier(order, q.turn, g.slot);
        hits.push({ q, g, order });
      };
      if (groups) for (const g of groups) g.owner.waiting.visit(g.firstQuery, g.owner.queries, q => {
        if (!q.gate || q.gate.payload.life!.since <= life!.since) join(q, g);
      });
      if (queries) for (const q of queries) q.owner.active.visit(0, q.groups, g => {
        if (!g.gate || g.gate.payload.life!.since < life!.since) join(q, g);
      });
      hits.sort((a, b) => a.order.first - b.order.first || a.order.slot - b.order.slot ||
        a.q.turn - b.q.turn || a.g.slot - b.g.slot);
      for (const { q, g } of hits) {
        if (!--q.remaining) {
          q.owner.waiting.set(q.slot);
          q.gate?.payload.queries!.delete(q);
        }
        visit(q.fixed, q.relation, q.onLeft, g.entries, prefix(g.positions, q.through));
      }
    }
    return admitted;
  }
}
