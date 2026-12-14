import { phraseAgendaOrder, ownerChain, compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, visitBeforeBirth, type AgendaOrder } from "./agenda-order";

interface OrderedDerivation { order: AgendaOrder }

interface Cursor<T extends OrderedDerivation> { peek(): T | undefined; take(): T | undefined }
interface Entry<T extends OrderedDerivation> { value: T; cursor: Cursor<T> }

/** Merge ordered native derivation sources without unwinding alternatives
 * their parent's demand has never requested. */
class AgendaAlternativeMerge<T extends OrderedDerivation> {
  private readonly heap: Entry<T>[] = [];
  constructor(private readonly compare: (a: T, b: T) => number = (a, b) =>
    compareAgendaOrder(a.order, b.order)) {}

  add(cursor: Cursor<T>): void {
    const value = cursor.peek();
    if (!value) return;
    const q = this.heap, entry = { value, cursor };
    let i = q.length;
    q.push(entry);
    while (i > 0) {
      const pi = (i - 1) >>> 1;
      if (this.compare(value, q[pi].value) >= 0) break;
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
        if (child + 1 < q.length && this.compare(q[child + 1].value, q[child].value) < 0) child++;
        if (this.compare(last.value, q[child].value) <= 0) break;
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

export interface NativeDerivationEdge<N> {
  readonly left: N;
  readonly right: N;
}

export interface NativeDerivation<N, E extends NativeDerivationEdge<N> = NativeDerivationEdge<N>>
    extends OrderedDerivation {
  node: N;
  order: AgendaOrder;
  /** The actual producing edge, not the receiving family of this read. */
  edge?: E;
  /** Index in this reader's immutable native source choice snapshot. */
  leafChoice?: number;
  left?: NativeDerivation<N, E>;
  right?: NativeDerivation<N, E>;
}

/** A captured prefix of the original append-only native choice positions. */
export interface NativeChoiceCut<T = number> {
  readonly values: readonly T[];
  readonly length: number;
}

/** Immutable support of one original node in an ordered read. Each
 * producing edge retains a union of joint child restrictions. Replace
 * a changed source view on the original source-support notification. */
export interface NativeDerivationDomain<N, E extends NativeDerivationEdge<N>> {
  readonly node: N;
  /** Stable original query conjunction used by append-only demand delivery.
   * This does not identify this immutable view of the conjunction. */
  readonly scope?: object;
  leafChoices(): NativeChoiceCut;
  daughters(edge: E): Iterable<NativeDerivationArm<N, E>>;
  /** Complete, unique original edge keys from this immutable support.
   * The source must provide its actual edge positions to use this view. */
  originalEdges?(): Iterable<E>;
}
export interface NativeDerivationArm<N, E extends NativeDerivationEdge<N>> {
  readonly left: NativeDerivationDomain<N, E>;
  readonly right: NativeDerivationDomain<N, E>;
}

export interface StructuralDerivationSource<N, E extends NativeDerivationEdge<N> = NativeDerivationEdge<N>> {
  /** An array contains original native orders in source-choice index order.
   * Keep it immutable for this reader; a new source revision needs a new reader. */
  leaf(node: N): AgendaOrder | readonly AgendaOrder[] | undefined;
  daughters(node: N): readonly E[];
  /** Sparse native reads address the registered source by its original index. */
  nativeOrder?(node: N, leafChoice: number): AgendaOrder | undefined;
  /** Original source incidence position, consulted only for actual ties. */
  edgePosition?(node: N, edge: E): number;
  /** Intrinsic support of an original edge in an unrestricted source read.
   * Undefined means no restriction; an empty list proves no pair. Within
   * an arm, an absent side keeps that actual daughter unrestricted.
   * Explicit domain snapshots already include these restrictions. */
  originalEdgeDomains?(edge: E): readonly Partial<NativeDerivationArm<N, E>>[] | undefined;
  /** Mixed-family forests supply the original registered rule ordinal per edge. */
  ruleIndex(edge: E): number;
  /** Use a shared identity only when the declared child observations are equal. */
  observationScope?(mother: N): object;
  /** A consumer may distinguish only selected features of a proof.
   * Missing support cannot join any partner. Explicit enumeration of
   * proofs observes the derivation itself. */
  observe?(proof: NativeDerivation<N, E>, mother: N): ((left: boolean) => object) | undefined;
  /** Optional unary obligation for an edge's right input. Keep this
   * projection separate from the Cartesian product of admissible peers. */
  rightPremise?(mother: N, left: N, right: N, edge: E):
    ((right: NativeDerivation<N, E>) => boolean) | undefined;
}

type SeekOrder<T> = (floor?: AgendaOrder, after?: boolean) => T | undefined;

export function releaseBound() {
  const releases = new WeakMap<AgendaOrder, AgendaOrder>();

  // Inverting visitBeforeBirth: the first possible event owned by a
  // finished visit is its release. Ordinary earlier phases are excluded.
  return function release(owner: AgendaOrder): AgendaOrder {
    let cut = releases.get(owner);
    if (!cut) {
      cut = phraseAgendaOrder(owner, RELEASE_PHASE, owner, 0, -1);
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
export function nativeDerivationReader<N extends object, E extends NativeDerivationEdge<N> = NativeDerivationEdge<N>>(
  source: StructuralDerivationSource<N, E>
) {
  type D = NativeDerivation<N, E>;
  type Band = { order: AgendaOrder; at(index: number): D | undefined };
  type Seek = (floor?: AgendaOrder, after?: boolean) => Band | undefined;
  // Agenda order compares the owner chain before any phase, partner or
  // rule. If its terminal lexical slot lies entirely outside this node's
  // owner slots, all such requests cut the same depth of the forest.
  type Domain = NativeDerivationDomain<N, E>;
  type Span = { low: number; high: number; height: number; grouped?: boolean };
  type State = { read: Seek; span: Span };
  const levels: AgendaOrder[] = [{ kind: "lexical", index: -1 }];
  function firstAtDepth(depth: number): AgendaOrder {
    while (depth >= levels.length) {
      const owner = levels[levels.length - 1];
      levels.push(phraseAgendaOrder(owner, 0, owner, 0, 0));
    }
    return levels[depth];
  }
  const memo = new WeakMap<N, State>();
  // A restriction changes eligibility, not the address or payload of a
  // native choice. Share only the immutable original choice inside this
  // reader; the domain retains its own membership and cursor.
  type NativeSlot = AgendaOrder | D;
  const nativeSlots = new WeakMap<N, Map<number, NativeSlot>>();
  function slotsFor(node: N): Map<number, NativeSlot> {
    let slots = nativeSlots.get(node);
    if (!slots) nativeSlots.set(node, slots = new Map());
    return slots;
  }
  let restricted: WeakMap<Domain, State> | undefined;
  let edgePositions: WeakMap<E, number> | undefined;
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
  function observationState() {
    return {
      observations: new WeakMap<D, ((left: boolean) => object) | false>(),
      leftPorts: new WeakMap<Seek, Seek>(),
      rightPorts: new WeakMap<Seek, Seek>(),
      narrowed: new WeakMap<Premise, WeakMap<Seek, Seek>>()
    };
  }
  const commonObservation = observationState();
  const consumerObservations = new WeakMap<object, ReturnType<typeof observationState>>();
  function operand({ read: raw, span }: State, left: boolean, mother: N, accepts?: Premise): Seek {
    if (!accepts && (!source.observe || !span.height && !span.grouped)) return raw;
    let state = commonObservation;
    const scope = source.observationScope?.(mother);
    if (scope) {
      const prior = consumerObservations.get(scope);
      if (prior) state = prior;
      else consumerObservations.set(scope, state = observationState());
    }
    function observedPort(proof: D) {
      if (!source.observe) return proof;
      let read = state.observations.get(proof);
      if (read === undefined) {
        read = source.observe(proof, mother) ?? false;
        state.observations.set(proof, read);
      }
      return read && read(left);
    }
    let index = left ? state.leftPorts : state.rightPorts;
    if (accepts) {
      const existing = state.narrowed.get(accepts);
      if (existing) index = existing;
      else state.narrowed.set(accepts, index = new WeakMap());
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
            const key = observedPort(proof);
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

  function edgePosition(node: N, edge: E): number {
    const at = edgePositions?.get(edge) ?? source.edgePosition?.(node, edge);
    if (at === undefined || at < 0) throw new TypeError("Restricted proof has no original edge position");
    return at;
  }

  // Equal agenda events retain original within-event edge/daughter order.
  // Descend only through compared witnesses, not unissued alternatives.
  function compareWitness(left: D, right: D): number {
    if (left === right) return 0;
    const pending: [D, D][] = [];
    for (;;) {
      if (left !== right) {
        if (left.edge !== right.edge) {
          if (!left.edge || !right.edge || left.node !== right.node)
            throw new TypeError("Restricted witnesses do not share the original source");
          return edgePosition(left.node, left.edge) - edgePosition(right.node, right.edge);
        }
        if (left.edge) {
          pending.push([left.right!, right.right!]);
          left = left.left!; right = right.left!;
          continue;
        }
        const cmp = (left.leafChoice ?? 0) - (right.leafChoice ?? 0);
        if (cmp) return cmp;
      }
      const next = pending.pop();
      if (!next) return 0;
      left = next[0]; right = next[1];
    }
  }

  function make(node: N, domain?: Domain): State {
    if (domain && domain.node !== node) throw new TypeError("Restricted reader domain has a foreign source node");
    const prior = domain ? restricted?.get(domain) : memo.get(node);
    if (prior) return prior;
    function store(read: Seek, span: Span) {
      const state = { read, span };
      if (domain) (restricted ??= new WeakMap()).set(domain, state);
      else memo.set(node, state);
      return state;
    }
    const leaf = domain && source.nativeOrder ? undefined : source.leaf(node);
    if (!domain && leaf && "kind" in leaf) {
      const path = ownerChain(leaf);
      const value: D = { order: leaf, node };
      const row: Band = { order: leaf, at: i => i === 0 ? value : undefined };
      const read: Seek = (floor, after) => permits(leaf, floor, after) ? row : undefined;
      return store(read, { low: path.origin.index, high: path.origin.index, height: path.depth });
    }
    const indices = domain?.leafChoices();
    if (indices?.length || !domain && leaf) {
      const choices = leaf && "kind" in leaf ? [leaf] : leaf;
      const selector = indices?.values;
      const count = indices?.length ?? choices!.length;
      const scoped = domain && source.nativeOrder ? slotsFor(node) : undefined;
      const orderAt = (index: number): AgendaOrder | undefined => {
        if (!scoped) return choices?.[index];
        const slot = scoped.get(index);
        if (slot) return "kind" in slot ? slot : slot.order;
        const order = source.nativeOrder!(node, index);
        if (order) scoped.set(index, order);
        return order;
      };
      const span = { low: Infinity, high: -Infinity, height: 0, grouped: count > 1 };
      let unsorted = false, previous: AgendaOrder | undefined, previousIndex = -1;
      for (let i = 0; i < count; i++) {
        const index = selector ? selector[i] : i;
        const order = orderAt(index);
        if (!order) throw new TypeError("Restricted native choice has no original agenda order");
        const path = ownerChain(order);
        span.low = Math.min(span.low, path.origin.index);
        span.high = Math.max(span.high, path.origin.index);
        span.height = Math.max(span.height, path.depth);
        const cmp = previous ? compare(previous, order) : -1;
        if (cmp > 0 || !cmp && previousIndex > index) unsorted = true;
        previous = order; previousIndex = index;
      }
      let orderIndices = selector;
      if (unsorted) {
        const ordered = selector ? selector.slice(0, count) : [];
        if (!selector) for (let i = 0; i < count; i++) ordered.push(i);
        ordered.sort((a, b) => compare(orderAt(a)!, orderAt(b)!) || a - b);
        orderIndices = ordered;
      }
      const choice = (i: number) => orderIndices ? orderIndices[i] : i;
      const bands = new Map<number, Band>();
      function seek(floor?: AgendaOrder, after = false, from = 0): number {
        let lo = from, hi = count;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (permits(orderAt(choice(mid))!, floor, after)) hi = mid;
          else lo = mid + 1;
        }
        return lo;
      }
      const read: Seek = (floor, after) => {
        const start = floor ? seek(floor, after) : 0;
        if (start === count) return;
        let band = bands.get(start);
        if (band) return band;
        const order = orderAt(choice(start))!, end = seek(order, true, start + 1);
        const values: D[] = [];
        band = { order, at(i) {
          if (start + i >= end) return;
          const leafChoice = choice(start + i);
          if (!scoped) return values[i] ?? (values[i] = { order: orderAt(leafChoice)!, node, leafChoice });
          const slot = scoped.get(leafChoice)!;
          if (!("kind" in slot)) return slot;
          const proof = { order: slot, node, leafChoice };
          scoped.set(leafChoice, proof);
          return proof;
        } };
        bands.set(start, band);
        return band;
      };
      return store(read, span);
    }
    const span = { low: Infinity, high: -Infinity, height: 0 };
    type Input = { edge: E; rule: number; left: Seek; right: Seek };
    const edges: Input[] = [];
    let restrictedEdges = !!domain;
    function minimum(floor?: AgendaOrder, strict = false, depth = 0): Band | undefined {
      const boundary = floor?.kind === "phrase" ? floor : undefined;
      let best: AgendaOrder | undefined;
      const choices: { source: E; left: Band; right: Band }[] = [];
      for (const input of edges) {
        visitNativeSuccessor(input.left, input.right, input.rule, boundary, strict, release, (left, right) => {
          const order = pairAgendaOrder(left.order, right.order, input.rule);
          const cmp = best ? compare(order, best) : -1;
          if (cmp > 0) return;
          if (cmp < 0) { choices.length = 0; best = order; }
          choices.push({ source: input.edge, left, right });
        }, levels[depth]);
      }
      if (!best) return;
      const order = best, values: D[] = [];
      if (restrictedEdges && choices.length > 1) {
        const tied = new AgendaAlternativeMerge<D>(compareWitness);
        for (const pair of choices) {
          let i = 0, j = 0, next: D | undefined;
          function peek(): D | undefined {
            if (next) return next;
            let left = pair.left.at(i);
            if (!left) return;
            let right = pair.right.at(j);
            if (!right) { left = pair.left.at(++i); right = pair.right.at(j = 0); }
            if (left && right) next = { node, order, edge: pair.source, left, right };
            return next;
          }
          tied.add({ peek, take() { const value = peek(); if (value) j++; next = undefined; return value; } });
        }
        return { order, at(index) {
          while (values.length <= index) {
            const value = tied.take();
            if (!value) break;
            const previous = values[values.length - 1];
            if (!previous || compareWitness(previous, value)) values.push(value);
          }
          return values[index];
        } };
      }
      let edge = 0, i = 0, j = 0;
      return { order, at(index) {
        while (index >= values.length && edge < choices.length) {
          const pair = choices[edge];
          const left = pair.left.at(i);
          if (!left) { edge++; i = j = 0; continue; }
          const right = pair.right.at(j);
          if (!right) { i++; j = 0; continue; }
          values.push({ node, order, edge: pair.source, left, right });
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
      const path = ownerChain(floor), origin = path.origin;
      let depth = path.depth;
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
    const state = store(read, span);
    function addInput(edge: E, left?: Domain, right?: Domain) {
      const a = make(edge.left, left), b = make(edge.right, right);
      const accepts = source.rightPremise?.(node, edge.left, edge.right, edge);
      edges.push({ edge, rule: source.ruleIndex(edge),
        left: operand(a, true, node), right: operand(b, false, node, accepts) });
      span.low = Math.min(span.low, a.span.low, b.span.low);
      span.high = Math.max(span.high, a.span.high, b.span.high);
      span.height = Math.max(span.height, a.span.height + 1, b.span.height + 1);
    }
    const original = source.daughters(node);
    if (domain) {
      const selected = source.edgePosition && domain.originalEdges?.();
      if (selected) {
        for (const edge of selected) {
          const index = edgePosition(node, edge);
          if (original[index] !== edge) throw new TypeError("Restricted proof has a foreign producing edge");
          (edgePositions ??= new WeakMap()).set(edge, index);
          for (const arm of domain.daughters(edge)) addInput(edge, arm.left, arm.right);
        }
      } else {
        for (let index = 0; index < original.length; index++) {
          const edge = original[index];
          let first = true;
          for (const arm of domain.daughters(edge)) {
            if (first) {
              (edgePositions ??= new WeakMap()).set(edge, index);
              first = false;
            }
            addInput(edge, arm.left, arm.right);
          }
        }
      }
    } else if (source.originalEdgeDomains) {
      for (let index = 0; index < original.length; index++) {
        const edge = original[index], arms = source.originalEdgeDomains(edge);
        if (arms && arms.length === 0) continue;
        if (!source.edgePosition) (edgePositions ??= new WeakMap()).set(edge, index);
        if (arms) {
          restrictedEdges = true;
          for (const arm of arms) addInput(edge, arm.left, arm.right);
        } else addInput(edge);
      }
    } else for (const edge of original) addInput(edge);
    return state;
  }

  return (roots: readonly N[], domains?: readonly (Domain | undefined)[]): Cursor<D> => {
    const out = new AgendaAlternativeMerge<D>();
    let started = false;
    function start() {
      if (started) return;
      started = true;
      for (let index = 0; index < roots.length; index++) {
        const { read } = make(roots[index], domains?.[index]);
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
