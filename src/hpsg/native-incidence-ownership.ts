interface NativeIncidenceCounts {
  requestActivationReads: number;
  requestActivationWrites: number;
  requestOwnershipChecks: number;
  requestOwnershipProbes: number;
}
interface NativeIncidenceMask {
  readonly id: number;
  readonly level: number;
  readonly full: boolean;
  readonly zero?: NativeIncidenceMask;
  readonly one?: NativeIncidenceMask;
}
interface NativeIncidenceTree<A> {
  readonly id: number;
  readonly level: number;
  readonly event?: A;
  readonly base?: NativeIncidenceTree<A>;
  readonly floor?: A;
  readonly mask: NativeIncidenceMask;
  readonly zero?: NativeIncidenceTree<A>;
  readonly one?: NativeIncidenceTree<A>;
  readonly minAt: number;
  readonly maxAt: number;
  readonly full: boolean;
}
interface NativeIncidenceCut<A> {
  readonly id: number;
  readonly origin: number;
  readonly level: number;
  readonly root?: NativeIncidenceTree<A>;
}
interface NativeIncidenceState<A> {
  readonly pendingLeft: Map<number, A>;
  readonly pendingRight: Map<number, A>;
  left: NativeIncidenceCut<A>;
  right: NativeIncidenceCut<A>;
  emittedLeft: NativeIncidenceCut<A>;
}
type NativeIncidenceTransform<A> =
  Map<number, Map<number, Map<number, NativeIncidenceTree<A>>>>;

/** The original edge's paired-support authority. The two directional
 * delta rectangles share this one relation: a new left membership writes its
 * row against current right support; a new right membership writes its column
 * against previously published left support. No offered pair result is cached. */
export class NativeIncidenceOwnership<A extends { readonly at: number }> {
  private readonly empty: NativeIncidenceCut<A> = { id: 0, origin: 0, level: 0 };
  private readonly states = new WeakMap<object, NativeIncidenceState<A>>();
  private readonly rows: (NativeIncidenceCut<A> | undefined)[] = [];
  private readonly columns: (NativeIncidenceCut<A> | undefined)[] = [];
  private readonly whole: NativeIncidenceMask = { id: 1, level: -1, full: true };
  private readonly masks = new Map<number, Map<number, Map<number, NativeIncidenceMask>>>();
  private readonly labels = new Map<number, WeakMap<A, NativeIncidenceTree<A>>>();
  private readonly floors = new Map<number, WeakMap<A, NativeIncidenceTree<A>>>();
  private readonly branches = new Map<number, Map<number, Map<number, NativeIncidenceTree<A>>>>();
  private readonly cuts = new Map<number, Map<number, Map<number, NativeIncidenceCut<A>>>>();
  private nextMask = 2;
  private nextTree = 1;
  private nextCut = 1;

  constructor(private readonly stats: NativeIncidenceCounts) {}

  activate(incidence: object, left: boolean, id: number, event: A): void {
    this.stats.requestActivationReads++;
    let state = this.states.get(incidence);
    if (!state) {
      state = { pendingLeft: new Map(), pendingRight: new Map(),
        left: this.empty, right: this.empty, emittedLeft: this.empty };
      this.states.set(incidence, state);
      this.stats.requestActivationWrites++;
    }
    const previous = left ? state.left : state.right;
    const current = this.insert(previous, id, event);
    this.stats.requestActivationReads++;
    if (current === previous) return;
    if (left) {
      state.left = current;
      state.pendingLeft.set(id, event);
    } else {
      state.right = current;
      state.pendingRight.set(id, event);
    }
    this.stats.requestActivationWrites += 2;
  }

  flush(incidence: object): void {
    this.stats.requestActivationReads++;
    const state = this.states.get(incidence);
    if (!state) return;
    // These rectangles are disjoint for new memberships. Lower first-event
    // corrections are also exact because the relation uses pointwise minimum.
    if (state.pendingLeft.size && state.right.root) {
      const transform: NativeIncidenceTransform<A> = new Map();
      for (const [id, event] of state.pendingLeft) {
        this.stats.requestActivationReads += 2;
        this.rows[id] = this.overlay(this.rows[id] ?? this.empty, state.right, event, transform);
        this.stats.requestActivationWrites++;
      }
    }
    if (state.pendingRight.size && state.emittedLeft.root) {
      const transform: NativeIncidenceTransform<A> = new Map();
      for (const [id, event] of state.pendingRight) {
        this.stats.requestActivationReads += 2;
        this.columns[id] = this.overlay(this.columns[id] ?? this.empty, state.emittedLeft, event, transform);
        this.stats.requestActivationWrites++;
      }
    }
    state.emittedLeft = state.left;
    state.pendingLeft.clear();
    state.pendingRight.clear();
    this.stats.requestActivationWrites += 3;
  }

  owner(leftId: number, rightId: number): A | undefined {
    this.stats.requestOwnershipProbes += 2;
    const a = this.lookup(this.rows[leftId], rightId), b = this.lookup(this.columns[rightId], leftId);
    this.stats.requestOwnershipChecks++;
    return !a ? b : !b || a.at <= b.at ? a : b;
  }

  private lookup(cut: NativeIncidenceCut<A> | undefined, id: number): A | undefined {
    this.stats.requestOwnershipProbes++;
    if (!cut) return;
    this.stats.requestOwnershipChecks++;
    if (id < cut.origin) return;
    this.stats.requestOwnershipChecks++;
    if (id >= cut.origin + Math.pow(2, cut.level)) return;
    let node = cut.root, level = cut.level, position = id - cut.origin, floor: A | undefined;
    while (node) {
      this.stats.requestOwnershipProbes++;
      this.stats.requestOwnershipChecks++;
      if (node.floor) {
        this.stats.requestOwnershipChecks++;
        if (!floor || node.floor.at > floor.at) floor = node.floor;
        node = node.base;
        continue;
      }
      if (node.event) {
        let mask: NativeIncidenceMask | undefined = node.mask;
        while (mask && !mask.full) {
          this.stats.requestOwnershipProbes++;
          this.stats.requestOwnershipChecks++;
          const half = Math.pow(2, --level);
          if (position < half) mask = mask.zero;
          else { position -= half; mask = mask.one; }
        }
        this.stats.requestOwnershipProbes++;
        if (!mask) return;
        this.stats.requestOwnershipChecks++;
        return floor && floor.at > node.event.at ? floor : node.event;
      }
      const half = Math.pow(2, --level);
      if (position < half) node = node.zero;
      else { position -= half; node = node.one; }
    }
    return;
  }

  /** A floor belongs to the same original incidence as this source axis.
   * Keep that max factor native, including when source first events vary.
   * It never turns absent support into a valid paired input. */
  private clamp(source: NativeIncidenceTree<A>, floor: A): NativeIncidenceTree<A> {
    this.stats.requestActivationReads += 2;
    if (floor.at <= source.minAt) return source;
    if (floor.at >= source.maxAt) return this.label(source.mask, floor);
    if (source.floor) source = source.base!;
    this.stats.requestActivationReads++;
    let values = this.floors.get(source.id);
    if (!values) {
      this.floors.set(source.id, values = new WeakMap());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let node = values.get(floor);
    if (!node) {
      node = { id: this.nextTree++, level: source.level, base: source, floor, mask: source.mask,
        minAt: floor.at, maxAt: source.maxAt, full: source.full };
      values.set(floor, node);
      this.stats.requestActivationWrites++;
    }
    return node;
  }

  private atom(event: A): NativeIncidenceTree<A> {
    return this.label(this.whole, event);
  }

  private label(mask: NativeIncidenceMask, event: A): NativeIncidenceTree<A> {
    this.stats.requestActivationReads++;
    let events = this.labels.get(mask.id);
    if (!events) {
      this.labels.set(mask.id, events = new WeakMap());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let node = events.get(event);
    if (!node) {
      node = { id: this.nextTree++, level: mask.level, event, mask,
        minAt: event.at, maxAt: event.at, full: mask.full };
      events.set(event, node);
      this.stats.requestActivationWrites++;
    }
    return node;
  }

  private maskBranch(level: number, zero?: NativeIncidenceMask,
    one?: NativeIncidenceMask): NativeIncidenceMask | undefined {
    this.stats.requestActivationReads += 2;
    if (zero === one && (!zero || zero.full)) return zero;
    this.stats.requestActivationReads++;
    let first = this.masks.get(level);
    if (!first) {
      this.masks.set(level, first = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let second = first.get(zero?.id ?? 0);
    if (!second) {
      first.set(zero?.id ?? 0, second = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let mask = second.get(one?.id ?? 0);
    if (!mask) {
      mask = { id: this.nextMask++, level, full: false, zero, one };
      second.set(one?.id ?? 0, mask);
      this.stats.requestActivationWrites++;
    }
    return mask;
  }

  private maskChild(mask: NativeIncidenceMask | undefined, one: boolean):
    NativeIncidenceMask | undefined {
    return mask?.full ? mask : one ? mask?.one : mask?.zero;
  }

  private maskUnion(a: NativeIncidenceMask | undefined, b: NativeIncidenceMask | undefined,
    level: number): NativeIncidenceMask | undefined {
    interface Frame {
      a?: NativeIncidenceMask; b?: NativeIncidenceMask;
      level: number; step: number; zero?: NativeIncidenceMask;
    }
    const stack: Frame[] = [{ a, b, level, step: 0 }];
    let result: NativeIncidenceMask | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const frame = stack[stack.length - 1];
      if (!frame.step) {
        if (frame.a === frame.b || !frame.b) { result = frame.a; stack.pop(); continue; }
        if (!frame.a) { result = frame.b; stack.pop(); continue; }
        if (frame.a.full || frame.b.full) { result = this.whole; stack.pop(); continue; }
        frame.step = 1;
        stack.push({ a: this.maskChild(frame.a, false), b: this.maskChild(frame.b, false),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 2;
      } else if (frame.step === 1) {
        frame.zero = result; frame.step = 2;
        stack.push({ a: this.maskChild(frame.a, true), b: this.maskChild(frame.b, true),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.maskBranch(frame.level, frame.zero, result);
        stack.pop();
      }
    }
    return result;
  }

  private branch(level: number, zero?: NativeIncidenceTree<A>,
    one?: NativeIncidenceTree<A>): NativeIncidenceTree<A> | undefined {
    this.stats.requestActivationReads += 2;
    if (!zero && !one) return;
    const mask = this.maskBranch(level, zero?.mask, one?.mask)!;
    const event = zero?.event ?? one?.event;
    if (event && (!zero || zero.event === event) && (!one || one.event === event))
      return this.label(mask, event);
    const a = zero?.id ?? 0, b = one?.id ?? 0;
    this.stats.requestActivationReads++;
    let first = this.branches.get(level);
    if (!first) {
      this.branches.set(level, first = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let second = first.get(a);
    if (!second) {
      first.set(a, second = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let node = second.get(b);
    if (!node) {
      node = { id: this.nextTree++, level, zero, one, mask,
        minAt: Math.min(zero?.minAt ?? Infinity, one?.minAt ?? Infinity),
        maxAt: Math.max(zero?.maxAt ?? -Infinity, one?.maxAt ?? -Infinity),
        full: mask.full };
      second.set(b, node);
      this.stats.requestActivationWrites++;
    }
    return node;
  }

  private cut(root: NativeIncidenceTree<A> | undefined, origin: number,
    level: number): NativeIncidenceCut<A> {
    // A cut keeps only its occupied dyadic extent. Unary numeric padding
    // cannot distinguish support and does not belong in the stored root.
    while (root && !root.mask.full && (!root.mask.zero || !root.mask.one)) {
      this.stats.requestActivationReads++;
      const one = !root.mask.zero;
      if (one) origin += Math.pow(2, level - 1);
      root = this.child(root, one);
      level--;
    }
    if (!root) return this.empty;
    this.stats.requestActivationReads++;
    let levels = this.cuts.get(origin);
    if (!levels) {
      this.cuts.set(origin, levels = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let values = levels.get(level);
    if (!values) {
      levels.set(level, values = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let cut = values.get(root.id);
    if (!cut) {
      cut = { id: this.nextCut++, origin, root, level };
      values.set(root.id, cut);
      this.stats.requestActivationWrites++;
    }
    return cut;
  }

  private extent(first: number, last: number): { origin: number; level: number } {
    // Exact safe-integer IDs use two native numeric words. Only a real
    // difference sets the enclosing level; no fixed-width path is emitted.
    const word = 0x100000000;
    this.stats.requestActivationReads++;
    const high = Math.floor(first / word) ^ Math.floor(last / word);
    let level: number;
    if (high) level = 64 - Math.clz32(high);
    else {
      this.stats.requestActivationReads++;
      level = 32 - Math.clz32((first % word) ^ (last % word));
    }
    const width = Math.pow(2, level);
    return { origin: Math.floor(first / width) * width, level };
  }

  private pad(cut: NativeIncidenceCut<A>, origin: number,
    level: number): NativeIncidenceTree<A> | undefined {
    let root = cut.root;
    if (!root) return;
    const position = cut.origin - origin;
    for (let at = cut.level + 1; at <= level; at++) {
      this.stats.requestActivationReads++;
      const one = Math.floor(position / Math.pow(2, at - 1)) % 2 !== 0;
      root = one ? this.branch(at, undefined, root) : this.branch(at, root, undefined);
    }
    return root;
  }

  private child(node: NativeIncidenceTree<A> | undefined, one: boolean):
    NativeIncidenceTree<A> | undefined {
    const floor = node?.floor, base = floor ? node!.base : node;
    let child: NativeIncidenceTree<A> | undefined;
    if (!base?.event) child = one ? base?.one : base?.zero;
    else {
      const mask = this.maskChild(base.mask, one);
      child = mask ? this.label(mask, base.event) : undefined;
    }
    return child && floor ? this.clamp(child, floor) : child;
  }

  private insert(cut: NativeIncidenceCut<A>, id: number, event: A): NativeIncidenceCut<A> {
    this.stats.requestActivationReads++;
    if (!cut.root) return this.cut(this.atom(event), id, 0);
    const first = Math.min(cut.origin, id);
    const last = Math.max(cut.origin + Math.pow(2, cut.level) - 1, id);
    const { origin, level } = this.extent(first, last);
    let node = this.pad(cut, origin, level), position = id - origin;
    const path: { node?: NativeIncidenceTree<A>; level: number; one: boolean }[] = [];
    for (let at = level; at > 0; at--) {
      this.stats.requestActivationReads++;
      if (node?.event && node.full && node.event.at <= event.at) return cut;
      const half = Math.pow(2, at - 1), one = position >= half;
      path.push({ node, level: at, one });
      this.stats.requestActivationWrites++;
      if (one) position -= half;
      node = this.child(node, one);
    }
    this.stats.requestActivationReads++;
    if (node?.event && node.event.at <= event.at) return cut;
    let next: NativeIncidenceTree<A> | undefined = this.atom(event);
    while (path.length) {
      this.stats.requestActivationReads++;
      const previous = path.pop()!;
      next = previous.one
        ? this.branch(previous.level, this.child(previous.node, false), next)
        : this.branch(previous.level, next, this.child(previous.node, true));
    }
    return this.cut(next, origin, level);
  }


  private overlay(owned: NativeIncidenceCut<A>, input: NativeIncidenceCut<A>, floor: A,
    memo: NativeIncidenceTransform<A>): NativeIncidenceCut<A> {
    this.stats.requestActivationReads++;
    if (!input.root) return owned;
    this.stats.requestActivationReads++;
    if (!owned.root) return this.cut(this.clamp(input.root, floor), input.origin, input.level);
    const first = Math.min(owned.origin, input.origin);
    const last = Math.max(owned.origin + Math.pow(2, owned.level) - 1,
      input.origin + Math.pow(2, input.level) - 1);
    const { origin, level } = this.extent(first, last), floorId = this.atom(floor).id;
    interface Frame {
      owned?: NativeIncidenceTree<A>; input?: NativeIncidenceTree<A>;
      level: number; step: number; zero?: NativeIncidenceTree<A>;
      memo?: Map<number, NativeIncidenceTree<A>>; key?: number;
    }
    const stack: Frame[] = [{ owned: this.pad(owned, origin, level), input: this.pad(input, origin, level),
      level, step: 0 }];
    let result: NativeIncidenceTree<A> | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const frame = stack[stack.length - 1];
      if (!frame.step) {
        const source = frame.input, prior = frame.owned;
        if (!source) { result = prior; stack.pop(); continue; }
        const minimum = Math.max(floor.at, source.minAt);
        if (prior && (prior.full || prior.mask === source.mask) && prior.maxAt <= minimum) {
          result = prior; stack.pop(); continue;
        }
        if (!prior) { result = this.clamp(source, floor); stack.pop(); continue; }
        this.stats.requestActivationReads++;
        // A later original first-support event can make a weighted source
        // uniform without visiting its members. Its exact mask keeps holes.
        const event = floor.at >= source.maxAt ? floor : source.event;
        if (event) {
          // A uniform activation labels its exact support mask. Sparse holes
          // remain holes when a later left activation floors the whole row.
          if ((source.full || prior.mask === source.mask) && event.at <= prior.minAt) {
            result = this.label(source.mask, event); stack.pop(); continue;
          }
        }
        this.stats.requestActivationReads++;
        let byFloor = memo.get(source.id);
        if (!byFloor) {
          memo.set(source.id, byFloor = new Map());
          this.stats.requestActivationWrites++;
        }
        this.stats.requestActivationReads++;
        let byOwned = byFloor.get(floorId);
        if (!byOwned) {
          byFloor.set(floorId, byOwned = new Map());
          this.stats.requestActivationWrites++;
        }
        const key = prior?.id ?? 0;
        this.stats.requestActivationReads++;
        const known = byOwned.get(key);
        if (known) { result = known; stack.pop(); continue; }
        if (event && prior?.event === event) {
          const mask = this.maskUnion(prior.mask, source.mask, frame.level)!;
          result = this.label(mask, event);
          byOwned.set(key, result);
          this.stats.requestActivationWrites++;
          stack.pop(); continue;
        }
        frame.memo = byOwned; frame.key = key; frame.step = 1;
        stack.push({ owned: this.child(prior, false), input: this.child(source, false),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 4;
      } else if (frame.step === 1) {
        frame.zero = result; frame.step = 2;
        stack.push({ owned: this.child(frame.owned, true), input: this.child(frame.input, true),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.branch(frame.level, frame.zero, result);
        frame.memo!.set(frame.key!, result!);
        this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return this.cut(result, origin, level);
  }
}
