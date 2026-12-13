import { compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, visitBeforeBirth, type AgendaOrder } from "./agenda-order";

interface OrderedDerivation { order: AgendaOrder }

interface Cursor<T extends OrderedDerivation> { peek(): T | undefined; take(): T | undefined }
interface Entry<T extends OrderedDerivation> { value: T; cursor: Cursor<T> }

/** Merge ordered native derivation sources without unwinding alternatives
 * their parent's demand has never requested. */
class AgendaAlternativeMerge<T extends OrderedDerivation> {
  private readonly heap: Entry<T>[] = [];

  add(cursor: Cursor<T>): void {
    const value = cursor.peek();
    if (!value) return;
    const q = this.heap, entry = { value, cursor };
    let i = q.length;
    q.push(entry);
    while (i > 0) {
      const pi = (i - 1) >>> 1;
      if (compareAgendaOrder(value.order, q[pi].value.order) >= 0) break;
      q[i] = q[pi];
      i = pi;
    }
    q[i] = entry;
  }

  private pending?: Cursor<T>;
  private flush(): void {
    if (!this.pending) return;
    const prior = this.pending;
    this.pending = undefined;
    this.add(prior);
  }
  peek(): T | undefined { this.flush(); return this.heap[0]?.value; }

  take(): T | undefined {
    this.flush();
    const q = this.heap, first = q[0];
    if (!first) return undefined;
    const last = q.pop()!;
    if (q.length) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= q.length) break;
        if (child + 1 < q.length && compareAgendaOrder(q[child + 1].value.order, q[child].value.order) < 0) child++;
        if (compareAgendaOrder(last.value.order, q[child].value.order) <= 0) break;
        q[i] = q[child];
        i = child;
      }
      q[i] = last;
    }
    const value = first.cursor.take();
    this.pending = first.cursor;
    return value;
  }
}

export interface NativeDerivation<N> extends OrderedDerivation {
  node: N;
  order: AgendaOrder;
  left?: NativeDerivation<N>;
  right?: NativeDerivation<N>;
}

export interface StructuralDerivationSource<N> {
  leaf(node: N): AgendaOrder | undefined;
  daughters(node: N): readonly { left: N; right: N }[];
  /** A consumer may distinguish only selected features of a proof.
   * Missing support cannot join any partner. Explicit enumeration of
   * proofs observes the derivation itself. */
  observe?(proof: NativeDerivation<N>): ((left: boolean) => object) | undefined;
  /** Optional unary obligation for an edge's right input. Keep this
   * projection separate from the Cartesian product of admissible peers. */
  rightPremise?(mother: N, left: N, right: N): ((right: NativeDerivation<N>) => boolean) | undefined;
}

type SeekOrder<T> = (floor?: AgendaOrder, after?: boolean) => T | undefined;

export function releaseBound() {
  const releases = new WeakMap<AgendaOrder, AgendaOrder>();

  // Inverting visitBeforeBirth: the first possible event owned by a
  // finished visit is its release. Ordinary earlier phases are excluded.
  return function release(owner: AgendaOrder): AgendaOrder {
    let cut = releases.get(owner);
    if (!cut) {
      cut = { kind: "phrase", owner, phase: RELEASE_PHASE, partner: owner, rule: 0, serial: -1 };
      releases.set(owner, cut);
    }
    return cut;
  };
}

/** Successor of a licensed pair in FIFO order. Both live posting prefixes
 * and packed proof nodes expose the same lower-bound operation. */
export function visitNativeSuccessor<T extends OrderedDerivation>(
  left: SeekOrder<T>, right: SeekOrder<T>, rule: number,
  boundary: Extract<AgendaOrder, { kind: "phrase" }> | undefined, strict: boolean,
  release: (owner: AgendaOrder) => AgendaOrder, offer: (left: T, right: T) => void, level?: AgendaOrder
) {
  const compare = compareAgendaOrder, owner = boundary?.owner;
  const y = right();
  if (!y) return;
  const x = left();
  if (!x) return;
  // Both inputs strictly above the requested owner. A minimum
  // includes the least of one stream. If the other minimum has
  // finished, seek its first peer still live at the later birth.
  const a = owner ? left(owner, true) : x;
  const b = owner ? right(owner, true) : y;
  if (a && b) {
    const l = a.order, r = b.order;
    if (r.kind === "phrase" && visitBeforeBirth(l, r)) {
      const next = left(r.owner, r.phase === RELEASE_PHASE);
      offer(next && compare(next.order, r) < 0 ? next : a, b);
    } else if (l.kind === "phrase" && visitBeforeBirth(r, l)) {
      const next = right(l.owner, l.phase === RELEASE_PHASE);
      offer(a, next && compare(next.order, l) <= 0 ? next : b);
    } else offer(a, b);
  }
  if (!owner || !boundary) return;
  // Exactly one side above the requested owner. That later side
  // must be born after the opposite minimum's visit.
  if (a && compare(y.order, owner) <= 0) {
    const cut = release(y.order);
    const later = compare(cut, owner) > 0 ? left(cut) : a;
    if (later) offer(later, y);
  }
  if (b && compare(x.order, owner) <= 0) {
    const cut = release(x.order);
    const later = compare(cut, owner) > 0 ? right(cut) : b;
    if (later) offer(x, later);
  }
  // Exact owner. Partners precede its birth or follow its visit.
  // At equality the right input owns phase two, independently of
  // whether two subtrees share the same order object.
  function tied(onLeft: boolean, fixed: SeekOrder<T>, other: SeekOrder<T>) {
    const phase = onLeft ? 4 : 2;
    if (phase < boundary!.phase) return;
    const own = fixed(owner);
    if (!own || compare(own.order, owner!)) return;
    let partner = phase === boundary!.phase
      ? other(boundary!.partner, rule < boundary!.rule || rule === boundary!.rule && strict)
      : other();
    if (!partner) return;
    const cmp = compare(partner.order, owner!);
    if (cmp < 0 && !visitBeforeBirth(partner.order, owner!) || !cmp && onLeft)
      partner = other(owner, onLeft);
    if (!partner || visitBeforeBirth(owner!, partner.order)) return;
    if (onLeft) offer(own, partner);
    else offer(partner, own);
  }
  if (boundary !== level) {
    tied(true, left, right);
    tied(false, right, left);
  }
}

/** In the packed forest the reader asks each node for the first event
 * meeting an order boundary. Derivations tied at that event stay factored
 * until requested. No stream has to expose the rejected prefix. */
export function nativeDerivationReader<N extends object>(source: StructuralDerivationSource<N>, rule: number) {
  type D = NativeDerivation<N>;
  type Band = { order: AgendaOrder; at(index: number): D | undefined };
  type Seek = (floor?: AgendaOrder, after?: boolean) => Band | undefined;
  // Agenda order compares the owner chain before any phase, partner or
  // rule. If its terminal lexical slot lies entirely outside this node's
  // owner slots, all such requests cut the same depth of the forest.
  const spans = new WeakMap<N, { low: number; high: number; height: number }>();
  const levels: AgendaOrder[] = [{ kind: "lexical", index: -1 }];
  function firstAtDepth(depth: number): AgendaOrder {
    while (depth >= levels.length) {
      const owner = levels[levels.length - 1];
      levels.push({ kind: "phrase", owner, phase: 0, partner: owner, rule: 0, serial: 0 });
    }
    return levels[depth];
  }
  const memo = new WeakMap<N, Seek>();
  const compare = compareAgendaOrder;
  const release = releaseBound();

  function permits(event: AgendaOrder, floor?: AgendaOrder, after = false): boolean {
    if (!floor) return true;
    const cmp = compare(event, floor);
    return cmp > 0 || cmp === 0 && !after;
  }

  // Publish the first supported witness of each observed state. Keep
  // the original node stream for requests that observe the proof itself.
  // A right premise refines the eligible witnesses before publication.
  type Premise = (d: D) => boolean;
  const observations = new WeakMap<D, ((left: boolean) => object) | false>();
  function observedPort(proof: D, left: boolean) {
    if (!source.observe) return proof;
    let read = observations.get(proof);
    if (read === undefined) {
      read = source.observe(proof) ?? false;
      observations.set(proof, read);
    }
    return read && read(left);
  }
  const leftPorts = new WeakMap<Seek, Seek>();
  const rightPorts = new WeakMap<Seek, Seek>();
  const narrowed = new WeakMap<Premise, WeakMap<Seek, Seek>>();
  function operand(node: N, left: boolean, accepts?: Premise): Seek {
    const raw = make(node);
    if (!accepts && (!source.observe || !spans.get(node)!.height)) return raw;
    let index = left ? leftPorts : rightPorts;
    if (accepts) {
      const existing = narrowed.get(accepts);
      if (existing) index = existing;
      else narrowed.set(accepts, index = new WeakMap());
    }
    const cached = index.get(raw);
    if (cached) return cached;
    const offered = new WeakSet<object>();
    const bands: Band[] = [];
    let base: Band | undefined, finished = false;
    let next = 0;
    function advance(): boolean {
      if (finished) return false;
      // Only a request beyond this order can exhaust an unvisited tie.
      // One scan per input, shared by all readers of this obligation.
      const last = bands[bands.length - 1];
      if (last) while (last.at(next)) next++;
      while ((base = base ? raw(base.order, true) : raw())) {
        const row = base, values: D[] = [];
        let at = 0, done = false;
        const band: Band = { order: row.order, at(i) {
          while (!done && values.length <= i) {
            const proof = row.at(at++);
            if (!proof) { done = true; break; }
            if (accepts && !accepts(proof)) continue;
            const key = observedPort(proof, left);
            if (!key || offered.has(key)) continue;
            offered.add(key);
            values.push(proof);
          }
          return values[i];
        } };
        if (!band.at(0)) continue;
        bands.push(band);
        next = 1;
        return true;
      }
      finished = true;
      return false;
    }
    const read: Seek = (floor, after) => {
      let lo = 0, hi = bands.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (permits(bands[mid].order, floor, after)) hi = mid;
        else lo = mid + 1;
      }
      if (lo < bands.length) return bands[lo];
      while (advance()) {
        const latest = bands[bands.length - 1];
        if (permits(latest.order, floor, after)) return latest;
      }
      return undefined;
    };
    index.set(raw, read);
    return read;
  }

  function make(node: N): Seek {
    const prior = memo.get(node);
    if (prior) return prior;
    const leaf = source.leaf(node);
    if (leaf) {
      let origin = leaf, height = 0;
      while (origin.kind === "phrase") { height++; origin = origin.owner; }
      spans.set(node, { low: origin.index, high: origin.index, height });
      const value: D = { order: leaf, node };
      const row: Band = { order: leaf, at: i => i === 0 ? value : undefined };
      const read: Seek = (floor, after) => permits(leaf, floor, after) ? row : undefined;
      memo.set(node, read);
      return read;
    }
    const span = { low: Infinity, high: -Infinity, height: 0 };
    spans.set(node, span);
    const edges: { left: Seek; right: Seek }[] = [];
    function minimum(floor?: AgendaOrder, strict = false, depth = 0): Band | undefined {
      const boundary = floor?.kind === "phrase" ? floor : undefined;
      let best: AgendaOrder | undefined;
      const choices: { left: Band; right: Band }[] = [];
      function offer(left: Band, right: Band) {
        const order = pairAgendaOrder(left.order, right.order, rule);
        const cmp = best ? compare(order, best) : -1;
        if (cmp > 0) return;
        if (cmp < 0) { choices.length = 0; best = order; }
        choices.push({ left, right });
      }
      for (const { left, right } of edges) {
        visitNativeSuccessor(left, right, rule, boundary, strict, release, offer, levels[depth]);
      }
      if (!best) return;
      const order = best, values: D[] = [];
      let edge = 0, i = 0, j = 0;
      return { order, at(index) {
        while (index >= values.length && edge < choices.length) {
          const pair = choices[edge];
          const left = pair.left.at(i);
          if (!left) { edge++; i = j = 0; continue; }
          const right = pair.right.at(j);
          if (!right) { i++; j = 0; continue; }
          values.push({ node, order, left, right });
          j++;
        }
        return values[index];
      } };
    }

    let first: Band | undefined, started = false;
    let at: WeakMap<AgendaOrder, Band | null> | undefined;
    let past: WeakMap<AgendaOrder, Band | null> | undefined;
    const read: Seek = (floor, after) => {
      if (!started) { first = minimum(); started = true; }
      if (!first || !floor || permits(first.order, floor, after)) return first;
      let depth = 0, origin = floor;
      while (origin.kind === "phrase") { depth++; origin = origin.owner; }
      // No event here can have a longer owner chain than one more
      // than the longest chain of a daughter.
      if (depth > span.height || depth === span.height && origin.index > span.high) return;
      if (origin.index < span.low || origin.index > span.high) {
        if (origin.index > span.high) depth++;
        floor = firstAtDepth(depth);
        after = false;
      }
      const table = after ? (past ??= new WeakMap<AgendaOrder, Band | null>()) : (at ??= new WeakMap<AgendaOrder, Band | null>());
      const known = table.get(floor);
      if (known !== undefined) return known ?? undefined;
      const result = minimum(floor, after, depth);
      table.set(floor, result ?? null);
      return result;
    };
    memo.set(node, read);
    for (const edge of source.daughters(node)) {
      const accepts = source.rightPremise?.(node, edge.left, edge.right);
      edges.push({ left: operand(edge.left, true), right: operand(edge.right, false, accepts) });
      const a = spans.get(edge.left)!, b = spans.get(edge.right)!;
      span.low = Math.min(span.low, a.low, b.low);
      span.high = Math.max(span.high, a.high, b.high);
      span.height = Math.max(span.height, a.height + 1, b.height + 1);
    }
    return read;
  }

  return (roots: readonly N[]): Cursor<D> => {
    const out = new AgendaAlternativeMerge<D>();
    let started = false;
    function start() {
      if (started) return;
      started = true;
      for (const root of roots) {
        const read = make(root);
        let row = read(), i = 0;
        const peek = () => {
          const value = row?.at(i);
          if (value || !row) return value;
          row = read(row.order, true);
          i = 0;
          return row?.at(0);
        };
        out.add({ peek, take: () => { const value = peek(); if (value) i++; return value; } });
      }
    }
    return { peek() { start(); return out.peek(); }, take() { start(); return out.take(); } };
  };
}
