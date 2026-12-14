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
  readonly count?: number;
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
export interface NativeIncidenceSupport {
  readonly id: number;
  readonly origin: number;
  readonly level: number;
  readonly size: number;
  readonly mask?: NativeIncidenceMask;
}
export type NativeIncidenceClassification = "all" | "none" | "mixed";
export interface NativeIncidenceSelector {
  classify(support: NativeIncidenceSupport): NativeIncidenceClassification;
  contains(id: number): boolean;
}
interface NativeIncidenceDirectory<A> {
  readonly id: number;
  readonly level: number;
  readonly profile?: NativeIncidenceCut<A>;
  readonly zero?: NativeIncidenceDirectory<A>;
  readonly one?: NativeIncidenceDirectory<A>;
  readonly minimum: NativeIncidenceCut<A>;
  readonly maximum: NativeIncidenceCut<A>;
}
interface NativeIncidenceDirectoryCut<A> {
  readonly origin: number;
  readonly level: number;
  readonly root?: NativeIncidenceDirectory<A>;
}
interface NativeIncidenceDirectoryIndex<A> {
  readonly blocks: NativeIncidenceDirectoryCut<A>[];
  through: number;
  current?: NativeIncidenceDirectoryCut<A>;
}
type NativeIncidenceBounds<A> = Pick<NativeIncidenceDirectory<A>, "minimum" | "maximum">;
interface NativeIncidenceState<A> {
  first?: A;
  leftWhole: boolean;
  rightWhole: boolean;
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
  private wholeEvent?: A;
  private readonly leftPlane: (A | undefined)[] = [];
  private readonly rightPlane: (A | undefined)[] = [];
  private leftPlaneCut: NativeIncidenceCut<A> = this.empty;
  private rightPlaneCut: NativeIncidenceCut<A> = this.empty;
  private rowDirectory: NativeIncidenceDirectoryIndex<A> = { blocks: [], through: 0 };
  private columnDirectory: NativeIncidenceDirectoryIndex<A> = { blocks: [], through: 0 };
  private readonly supportEmpty: NativeIncidenceSupport = { id: 0, origin: 0, level: 0, size: 0 };
  private readonly supports = new Map<number, Map<number, Map<number, NativeIncidenceSupport>>>();
  private readonly maskOperations = new Map<string, Map<number, Map<number, NativeIncidenceMask | undefined>>>();
  private readonly profileOperations = new Map<string, Map<number, Map<number, NativeIncidenceTree<A> | undefined>>>();
  private readonly directoryLeaves = new Map<number, NativeIncidenceDirectory<A>>();
  private readonly directoryBranches = new Map<number, Map<number, Map<number, NativeIncidenceDirectory<A>>>>();
  private nextSupport = 1;
  private nextDirectory = 1;
  private readonly directorySummaries = new Map<number, Map<number, NativeIncidenceBounds<A>>>();
  private readonly columnDominations = new Map<number, Map<number, NativeIncidenceSupport>>();
  private readonly emptyDirectoryBounds: NativeIncidenceBounds<A> = { minimum: this.empty, maximum: this.empty };

  constructor(private readonly stats: NativeIncidenceCounts) {}

  register(incidence: object, firstEvent: A, leftWhole: boolean, rightWhole: boolean): void {
    this.stats.requestActivationReads++;
    let state = this.states.get(incidence);
    if (!state) {
      state = { pendingLeft: new Map(), pendingRight: new Map(), leftWhole, rightWhole,
        left: this.empty, right: this.empty, emittedLeft: this.empty };
      this.states.set(incidence, state);
      this.stats.requestActivationWrites++;
    }
    if (state.first) return;
    state.first = firstEvent;
    state.leftWhole = leftWhole;
    state.rightWhole = rightWhole;
    this.stats.requestActivationWrites += 3;
    if (leftWhole && rightWhole) {
      this.stats.requestActivationReads++;
      if (!this.wholeEvent || firstEvent.at < this.wholeEvent.at) {
        this.wholeEvent = firstEvent;
        this.stats.requestActivationWrites++;
      }
    }
  }

  activate(incidence: object, left: boolean, id: number, event: A): void {
    this.stats.requestActivationReads++;
    let state = this.states.get(incidence);
    if (!state) {
      state = { pendingLeft: new Map(), pendingRight: new Map(), leftWhole: false, rightWhole: false,
        left: this.empty, right: this.empty, emittedLeft: this.empty };
      this.states.set(incidence, state);
      this.stats.requestActivationWrites++;
    }
    if (left ? state.leftWhole : state.rightWhole) return;
    const previous = left ? state.left : state.right;
    const current = this.insert(previous, id, event);
    this.stats.requestActivationReads++;
    if (current === previous) return;
    if (left ? state.rightWhole : state.leftWhole) {
      if (left) state.left = current; else state.right = current;
      this.stats.requestActivationWrites++;
      this.updatePlane(left, id, event);
      return;
    }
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
    if (!state || state.leftWhole || state.rightWhole) return;
    // These rectangles are disjoint for new memberships. Lower first-event
    // corrections are also exact because the relation uses pointwise minimum.
    if (state.pendingLeft.size && state.right.root) {
      const transform: NativeIncidenceTransform<A> = new Map();
      for (const [id, event] of state.pendingLeft) {
        this.stats.requestActivationReads += 2;
        const previous = this.rows[id] ?? this.empty;
        const current = this.overlay(previous, state.right, event, transform);
        this.rows[id] = current;
        if (previous !== current)
          this.publishDirectory(this.rowDirectory, id, current);
        this.stats.requestActivationWrites++;
      }
    }
    if (state.pendingRight.size && state.emittedLeft.root) {
      const transform: NativeIncidenceTransform<A> = new Map();
      for (const [id, event] of state.pendingRight) {
        this.stats.requestActivationReads += 2;
        const previous = this.columns[id] ?? this.empty;
        const current = this.overlay(previous, state.emittedLeft, event, transform);
        this.columns[id] = current;
        if (previous !== current)
          this.publishDirectory(this.columnDirectory, id, current);
        this.stats.requestActivationWrites++;
      }
    }
    state.emittedLeft = state.left;
    state.pendingLeft.clear();
    state.pendingRight.clear();
    this.stats.requestActivationWrites += 3;
  }

  owner(leftId: number, rightId: number): A | undefined {
    this.stats.requestOwnershipProbes += 5;
    let event = this.wholeEvent;
    event = this.earlier(event, this.leftPlane[leftId]);
    event = this.earlier(event, this.rightPlane[rightId]);
    event = this.earlier(event, this.lookup(this.rows[leftId], rightId));
    return this.earlier(event, this.lookup(this.columns[rightId], leftId));
  }

  owns(incidence: object, leftId: number, rightId: number): boolean {
    this.stats.requestOwnershipProbes++;
    const state = this.states.get(incidence);
    if (!state) throw new TypeError("Original incidence has not been registered");
    const a = state.leftWhole ? state.first : this.lookup(state.left, leftId);
    const b = state.rightWhole ? state.first : this.lookup(state.right, rightId);
    if (!a || !b) throw new TypeError("Original incidence input has no first support");
    const at = Math.max(a.at, b.at), prior = this.owner(leftId, rightId);
    this.stats.requestOwnershipChecks += 2;
    if (!prior || prior.at > at) throw new TypeError("Original paired support has no native owner");
    return prior.at === at;
  }

  point(id: number): NativeIncidenceSupport {
    return this.support(this.whole, id, 0);
  }

  union(a: NativeIncidenceSupport, b: NativeIncidenceSupport): NativeIncidenceSupport {
    return this.supportOperation(a, b, "or");
  }

  selector(incidence: object, fixedLeft: boolean, fixedId: number): NativeIncidenceSelector {
    return {
      contains: id => fixedLeft ? this.owns(incidence, fixedId, id) : this.owns(incidence, id, fixedId),
      classify: support => this.project(incidence, fixedLeft, fixedId, support)
    };
  }

  classify(incidence: object, left: NativeIncidenceSupport,
    right: NativeIncidenceSupport): NativeIncidenceClassification {
    this.stats.requestOwnershipChecks += 2;
    if (!left.size || !right.size) return "none";
    if (left.size === 1) return this.project(incidence, true, left.origin, right);
    if (right.size === 1) return this.project(incidence, false, right.origin, left);
    return this.projectRectangle(incidence, left, right);
  }

  private earlier(a: A | undefined, b: A | undefined): A | undefined {
    this.stats.requestOwnershipChecks++;
    return !a ? b : !b || a.at <= b.at ? a : b;
  }

  private updatePlane(left: boolean, id: number, event: A): void {
    const values = left ? this.leftPlane : this.rightPlane;
    this.stats.requestActivationReads++;
    if (values[id] && values[id]!.at <= event.at) return;
    values[id] = event;
    const current = this.insert(left ? this.leftPlaneCut : this.rightPlaneCut, id, event);
    if (left) this.leftPlaneCut = current; else this.rightPlaneCut = current;
    this.stats.requestActivationWrites++;
  }

  private lookup(cut: NativeIncidenceCut<A> | undefined, id: number): A | undefined {
    this.stats.requestOwnershipProbes++;
    if (!cut) return;
    this.stats.requestOwnershipChecks++;
    if (cut.level === 0) {
      this.stats.requestOwnershipChecks++;
      if (id !== cut.origin) return;
      // A canonical unit cut has one constant label, or is empty.
      this.stats.requestOwnershipProbes++;
      return cut.root?.event;
    }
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
      mask = { id: this.nextMask++, level, full: false, zero, one,
        count: (zero ? zero.full ? Math.pow(2, level - 1) : zero.count! : 0) +
          (one ? one.full ? Math.pow(2, level - 1) : one.count! : 0) };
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

  private support(mask: NativeIncidenceMask | undefined, origin: number,
    level: number): NativeIncidenceSupport {
    while (mask && !mask.full && (!mask.zero || !mask.one)) {
      this.stats.requestActivationReads++;
      const one = !mask.zero;
      if (one) origin += Math.pow(2, level - 1);
      mask = this.maskChild(mask, one); level--;
    }
    if (!mask) return this.supportEmpty;
    this.stats.requestActivationReads++;
    let levels = this.supports.get(origin);
    if (!levels) { this.supports.set(origin, levels = new Map()); this.stats.requestActivationWrites++; }
    this.stats.requestActivationReads++;
    let masks = levels.get(level);
    if (!masks) { levels.set(level, masks = new Map()); this.stats.requestActivationWrites++; }
    this.stats.requestActivationReads++;
    let support = masks.get(mask.id);
    if (!support) {
      support = { id: this.nextSupport++, origin, level, mask,
        size: mask.full ? Math.pow(2, level) : mask.count! };
      masks.set(mask.id, support); this.stats.requestActivationWrites++;
    }
    return support;
  }

  private supportPad(cut: NativeIncidenceSupport, origin: number,
    level: number): NativeIncidenceMask | undefined {
    let mask = cut.mask;
    if (!mask) return;
    const position = cut.origin - origin;
    for (let at = cut.level + 1; at <= level; at++) {
      this.stats.requestActivationReads++;
      const one = Math.floor(position / Math.pow(2, at - 1)) % 2 !== 0;
      mask = one ? this.maskBranch(at, undefined, mask) : this.maskBranch(at, mask, undefined);
    }
    return mask;
  }

  private supportOperation(a: NativeIncidenceSupport, b: NativeIncidenceSupport,
    operation: "or" | "and" | "minus"): NativeIncidenceSupport {
    this.stats.requestActivationReads += 2;
    if (a === b) return operation === "minus" ? this.supportEmpty : a;
    if (!a.mask) return operation === "or" ? b : this.supportEmpty;
    if (!b.mask) return operation === "and" ? this.supportEmpty : a;
    const first = Math.min(a.origin, b.origin);
    const last = Math.max(a.origin + Math.pow(2, a.level) - 1, b.origin + Math.pow(2, b.level) - 1);
    const { origin, level } = this.extent(first, last);
    return this.support(this.maskOperation(this.supportPad(a, origin, level),
      this.supportPad(b, origin, level), level, operation), origin, level);
  }

  /** These are constructors over immutable original support nodes. The keys
   * contain no fixed proof, offered pair, or selector result. */
  private maskOperation(a: NativeIncidenceMask | undefined, b: NativeIncidenceMask | undefined,
    level: number, operation: "or" | "and" | "minus"): NativeIncidenceMask | undefined {
    interface Frame {
      a?: NativeIncidenceMask; b?: NativeIncidenceMask; level: number; step: number;
      zero?: NativeIncidenceMask; memo?: Map<number, NativeIncidenceMask | undefined>; key?: number;
    }
    let roots = this.maskOperations.get(operation);
    if (!roots) { this.maskOperations.set(operation, roots = new Map()); this.stats.requestActivationWrites++; }
    const stack: Frame[] = [{ a, b, level, step: 0 }];
    let result: NativeIncidenceMask | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const frame = stack[stack.length - 1];
      if (!frame.step) {
        const x = frame.a, y = frame.b;
        this.stats.requestActivationReads += 3;
        if (x === y) { result = operation === "minus" ? undefined : x; stack.pop(); continue; }
        if (!x || !y) { result = operation === "or" ? x ?? y : operation === "minus" ? x : undefined; stack.pop(); continue; }
        if (operation === "minus" && y.full) { result = undefined; stack.pop(); continue; }
        if (operation !== "minus" && (x.full || y.full)) {
          result = operation === "or" ? this.whole : x.full ? y : x;
          stack.pop(); continue;
        }
        let memo = roots.get(x.id);
        this.stats.requestActivationReads++;
        if (!memo) { roots.set(x.id, memo = new Map()); this.stats.requestActivationWrites++; }
        this.stats.requestActivationReads++;
        if (memo.has(y.id)) { result = memo.get(y.id); stack.pop(); continue; }
        frame.memo = memo; frame.key = y.id; frame.step = 1;
        stack.push({ a: this.maskChild(x, false), b: this.maskChild(y, false),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 4;
      } else if (frame.step === 1) {
        frame.zero = result; frame.step = 2;
        stack.push({ a: this.maskChild(frame.a, true), b: this.maskChild(frame.b, true),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.maskBranch(frame.level, frame.zero, result);
        frame.memo!.set(frame.key!, result); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return result;
  }

  private combineProfiles(a: NativeIncidenceCut<A>, b: NativeIncidenceCut<A>,
    operation: "min" | "max"): NativeIncidenceCut<A> {
    this.stats.requestActivationReads += 3;
    if (a === b) return a;
    if (!a.root || !b.root) return operation === "min" ? a.root ? a : b : this.empty;
    this.stats.requestActivationReads += 2;
    if (a.origin === b.origin && a.level === b.level) {
      const x = a.root, y = b.root, same = x.mask === y.mask;
      this.stats.requestActivationReads += 2;
      if (operation === "min") {
        if ((x.full || same) && x.maxAt <= y.minAt) return a;
        if ((y.full || same) && y.maxAt <= x.minAt) return b;
      } else {
        if ((y.full || same) && x.minAt >= y.maxAt) return a;
        if ((x.full || same) && y.minAt >= x.maxAt) return b;
      }
    }
    const first = Math.min(a.origin, b.origin);
    const last = Math.max(a.origin + Math.pow(2, a.level) - 1, b.origin + Math.pow(2, b.level) - 1);
    const { origin, level } = this.extent(first, last);
    interface Frame {
      a?: NativeIncidenceTree<A>; b?: NativeIncidenceTree<A>; level: number; step: number;
      zero?: NativeIncidenceTree<A>; memo?: Map<number, NativeIncidenceTree<A> | undefined>; key?: number;
    }
    let roots = this.profileOperations.get(operation);
    if (!roots) { this.profileOperations.set(operation, roots = new Map()); this.stats.requestActivationWrites++; }
    const stack: Frame[] = [{ a: this.pad(a, origin, level), b: this.pad(b, origin, level), level, step: 0 }];
    let result: NativeIncidenceTree<A> | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const frame = stack[stack.length - 1];
      if (!frame.step) {
        const x = frame.a, y = frame.b;
        this.stats.requestActivationReads += 3;
        if (x === y) { result = x; stack.pop(); continue; }
        if (!x || !y) { result = operation === "min" ? x ?? y : undefined; stack.pop(); continue; }
        const same = x.mask === y.mask;
        this.stats.requestActivationReads += 2;
        if (operation === "min") {
          if ((x.full || same) && x.maxAt <= y.minAt) { result = x; stack.pop(); continue; }
          if ((y.full || same) && y.maxAt <= x.minAt) { result = y; stack.pop(); continue; }
        } else {
          if ((y.full || same) && x.minAt >= y.maxAt) { result = x; stack.pop(); continue; }
          if ((x.full || same) && y.minAt >= x.maxAt) { result = y; stack.pop(); continue; }
          // The summary is MAX over existing original owner events. A shared
          // support mask permits the same native lazy floor without expansion.
          if (same && x.event) { result = this.clamp(y, x.event); stack.pop(); continue; }
          if (same && y.event) { result = this.clamp(x, y.event); stack.pop(); continue; }
        }
        this.stats.requestActivationReads++;
        if (x.floor && y.floor && x.base === y.base) {
          const event = operation === "max"
            ? x.floor.at >= y.floor.at ? x.floor : y.floor
            : x.floor.at <= y.floor.at ? x.floor : y.floor;
          result = this.clamp(x.base!, event); stack.pop(); continue;
        }
        let memo = roots.get(x.id);
        this.stats.requestActivationReads++;
        if (!memo) { roots.set(x.id, memo = new Map()); this.stats.requestActivationWrites++; }
        this.stats.requestActivationReads++;
        if (memo.has(y.id)) { result = memo.get(y.id); stack.pop(); continue; }
        if (x.event && y.event && (operation === "max" || x.event === y.event)) {
          const event = operation === "max" && y.event.at > x.event.at ? y.event : x.event;
          const mask = this.maskOperation(x.mask, y.mask, frame.level, operation === "min" ? "or" : "and");
          result = mask && this.label(mask, event);
          memo.set(y.id, result); this.stats.requestActivationWrites++;
          stack.pop(); continue;
        }
        frame.memo = memo; frame.key = y.id; frame.step = 1;
        stack.push({ a: this.child(x, false), b: this.child(y, false), level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 4;
      } else if (frame.step === 1) {
        frame.zero = result; frame.step = 2;
        stack.push({ a: this.child(frame.a, true), b: this.child(frame.b, true), level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.branch(frame.level, frame.zero, result);
        frame.memo!.set(frame.key!, result); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return this.cut(result, origin, level);
  }

  private directoryLeaf(profile: NativeIncidenceCut<A>): NativeIncidenceDirectory<A> | undefined {
    if (!profile.root) return;
    this.stats.requestActivationReads++;
    let node = this.directoryLeaves.get(profile.id);
    if (!node) {
      node = { id: this.nextDirectory++, level: -1, profile, minimum: profile, maximum: profile };
      this.directoryLeaves.set(profile.id, node); this.stats.requestActivationWrites++;
    }
    return node;
  }

  private directoryBranch(level: number, zero?: NativeIncidenceDirectory<A>,
    one?: NativeIncidenceDirectory<A>): NativeIncidenceDirectory<A> | undefined {
    this.stats.requestActivationReads += 2;
    if (!zero && !one) return;
    if (zero === one && zero?.profile) return zero;
    this.stats.requestActivationReads++;
    let first = this.directoryBranches.get(level);
    if (!first) { this.directoryBranches.set(level, first = new Map()); this.stats.requestActivationWrites++; }
    this.stats.requestActivationReads++;
    let second = first.get(zero?.id ?? 0);
    if (!second) { first.set(zero?.id ?? 0, second = new Map()); this.stats.requestActivationWrites++; }
    this.stats.requestActivationReads++;
    let node = second.get(one?.id ?? 0);
    if (!node) {
      node = { id: this.nextDirectory++, level, zero, one,
        minimum: this.combineProfiles(zero?.minimum ?? this.empty, one?.minimum ?? this.empty, "min"),
        maximum: zero && one ? this.combineProfiles(zero.maximum, one.maximum, "max") : this.empty };
      second.set(one?.id ?? 0, node); this.stats.requestActivationWrites++;
    }
    return node;
  }

  private directoryChild(node: NativeIncidenceDirectory<A> | undefined, one: boolean): NativeIncidenceDirectory<A> | undefined {
    return node?.profile ? node : one ? node?.one : node?.zero;
  }

  private directoryCut(root: NativeIncidenceDirectory<A> | undefined, origin: number,
    level: number): NativeIncidenceDirectoryCut<A> {
    while (root && !root.profile && (!root.zero || !root.one)) {
      this.stats.requestActivationReads++;
      const one = !root.zero;
      if (one) origin += Math.pow(2, level - 1);
      root = this.directoryChild(root, one); level--;
    }
    return { root, origin: root ? origin : 0, level: root ? level : 0 };
  }

  /** New coordinates publish once into the original binary frontier. A carry
   * joins two complete blocks; it never rebuilds the old root path. */
  private appendDirectory(index: NativeIncidenceDirectoryIndex<A>, block: NativeIncidenceDirectoryCut<A>): void {
    const blocks = index.blocks;
    for (;;) {
      this.stats.requestActivationReads++;
      const previous = blocks[blocks.length - 1];
      if (!previous || previous.level !== block.level) break;
      blocks.pop();
      block = { origin: previous.origin, level: block.level + 1,
        root: this.directoryBranch(block.level + 1, previous.root, block.root) };
      this.stats.requestActivationWrites += 2;
    }
    blocks.push(block);
    index.through = block.origin + Math.pow(2, block.level);
    index.current = undefined;
    this.stats.requestActivationWrites += 3;
  }

  private publishDirectory(index: NativeIncidenceDirectoryIndex<A>, id: number,
    profile: NativeIncidenceCut<A>): void {
    this.stats.requestActivationReads++;
    if (id >= index.through) {
      // Missing coordinates are native empty blocks, not visited entries.
      const word = 0x100000000;
      while (index.through < id) {
        const gap = id - index.through, high = Math.floor(gap / word);
        let level = high ? 63 - Math.clz32(high) : 31 - Math.clz32(gap);
        if (index.through) {
          const low = index.through % word, upper = Math.floor(index.through / word);
          const aligned = low ? 31 - Math.clz32(low & -low) : 63 - Math.clz32(upper & -upper);
          level = Math.min(level, aligned);
        }
        this.stats.requestActivationReads += 2;
        this.appendDirectory(index, { origin: index.through, level });
      }
      this.appendDirectory(index, { origin: id, level: 0, root: this.directoryLeaf(profile) });
      return;
    }
    const blocks = index.blocks;
    let low = 0, high = blocks.length;
    while (low < high) {
      const at = (low + high) >>> 1, block = blocks[at];
      this.stats.requestActivationReads++;
      if (id < block.origin) high = at;
      else if (id >= block.origin + Math.pow(2, block.level)) low = at + 1;
      else {
        const next = this.directoryInsert(block, id, profile);
        blocks[at] = { origin: block.origin, level: block.level,
          root: this.directoryPad(next, block.origin, block.level) };
        index.current = undefined;
        this.stats.requestActivationWrites += 2;
        return;
      }
    }
    throw new TypeError("Native directory coordinate is outside its published frontier");
  }

  private directoryInsert(cut: NativeIncidenceDirectoryCut<A>, id: number,
    profile: NativeIncidenceCut<A>): NativeIncidenceDirectoryCut<A> {
    if (!cut.root) return this.directoryCut(this.directoryLeaf(profile), id, 0);
    const first = Math.min(cut.origin, id);
    const last = Math.max(cut.origin + Math.pow(2, cut.level) - 1, id);
    const { origin, level } = this.extent(first, last), offset = cut.origin - origin;
    let node: NativeIncidenceDirectory<A> | undefined = cut.root;
    for (let at = cut.level + 1; at <= level; at++) {
      this.stats.requestActivationReads++;
      const one = Math.floor(offset / Math.pow(2, at - 1)) % 2 !== 0;
      node = one ? this.directoryBranch(at, undefined, node) : this.directoryBranch(at, node, undefined);
    }
    let position = id - origin;
    const path: { node?: NativeIncidenceDirectory<A>; level: number; one: boolean }[] = [];
    for (let at = level; at > 0; at--) {
      this.stats.requestActivationReads++;
      if (node?.profile === profile) return cut;
      const half = Math.pow(2, at - 1), one = position >= half;
      path.push({ node, level: at, one }); this.stats.requestActivationWrites++;
      if (one) position -= half;
      node = this.directoryChild(node, one);
    }
    this.stats.requestActivationReads++;
    if (node?.profile === profile) return cut;
    node = this.directoryLeaf(profile);
    while (path.length) {
      const frame = path.pop()!; this.stats.requestActivationReads++;
      node = frame.one ? this.directoryBranch(frame.level, this.directoryChild(frame.node, false), node)
        : this.directoryBranch(frame.level, node, this.directoryChild(frame.node, true));
    }
    return this.directoryCut(node, origin, level);
  }

  private restrictProfile(source: NativeIncidenceCut<A>, support: NativeIncidenceSupport): NativeIncidenceCut<A> {
    if (!source.root || !support.mask) return this.empty;
    const { origin, level } = this.extent(Math.min(source.origin, support.origin),
      Math.max(source.origin + Math.pow(2, source.level) - 1, support.origin + Math.pow(2, support.level) - 1));
    interface Frame {
      node?: NativeIncidenceTree<A>; mask?: NativeIncidenceMask; level: number; step: number;
      zero?: NativeIncidenceTree<A>; memo?: Map<number, NativeIncidenceTree<A> | undefined>; key?: number;
    }
    let roots = this.profileOperations.get("restrict");
    if (!roots) { this.profileOperations.set("restrict", roots = new Map()); this.stats.requestActivationWrites++; }
    const stack: Frame[] = [{ node: this.pad(source, origin, level),
      mask: this.supportPad(support, origin, level), level, step: 0 }];
    let result: NativeIncidenceTree<A> | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const f = stack[stack.length - 1], node = f.node;
      if (!f.step) {
        this.stats.requestActivationReads += 2;
        if (!node || !f.mask) { result = undefined; stack.pop(); continue; }
        const mask = this.maskOperation(node.mask, f.mask, f.level, "and");
        if (mask === node.mask) { result = node; stack.pop(); continue; }
        if (!mask) { result = undefined; stack.pop(); continue; }
        if (node.event) { result = this.label(mask, node.event); stack.pop(); continue; }
        let memo = roots.get(node.id);
        this.stats.requestActivationReads += 2;
        if (!memo) { roots.set(node.id, memo = new Map()); this.stats.requestActivationWrites++; }
        if (memo.has(mask.id)) { result = memo.get(mask.id); stack.pop(); continue; }
        f.memo = memo; f.key = mask.id; f.mask = mask;
        if (node.floor) {
          f.step = 3;
          stack.push({ node: node.base, mask, level: f.level, step: 0 });
        } else {
          f.step = 1;
          stack.push({ node: node.zero, mask: this.maskChild(mask, false), level: f.level - 1, step: 0 });
        }
        this.stats.requestActivationWrites += 4;
      } else if (f.step === 1) {
        f.zero = result; f.step = 2;
        stack.push({ node: node!.one, mask: this.maskChild(f.mask, true), level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = f.step === 3 ? result && this.clamp(result, node!.floor!) : this.branch(f.level, f.zero, result);
        f.memo!.set(f.key!, result); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return this.cut(result, origin, level);
  }

  /** Strict first-support comparison over the original immutable profile.
   * The result is a source mask, independent of any offered Work or fixed proof. */
  private earlierEvents(node: NativeIncidenceTree<A> | undefined, threshold: number,
    level: number): NativeIncidenceMask | undefined {
    interface Frame {
      node?: NativeIncidenceTree<A>; level: number; step: number;
      zero?: NativeIncidenceMask; memo?: Map<number, NativeIncidenceMask | undefined>;
    }
    let roots = this.maskOperations.get("before-event");
    if (!roots) { this.maskOperations.set("before-event", roots = new Map()); this.stats.requestActivationWrites++; }
    const stack: Frame[] = [{ node, level, step: 0 }];
    let result: NativeIncidenceMask | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const f = stack[stack.length - 1];
      let current = f.node;
      if (!f.step) {
        this.stats.requestActivationReads += 3;
        if (!current || current.minAt >= threshold) { result = undefined; stack.pop(); continue; }
        if (current.maxAt < threshold) { result = current.mask; stack.pop(); continue; }
        // A lower floor cannot change this strict threshold's answer.
        if (current.floor) f.node = current = current.base!;
        let memo = roots.get(current.id);
        this.stats.requestActivationReads += 2;
        if (!memo) { roots.set(current.id, memo = new Map()); this.stats.requestActivationWrites++; }
        if (memo.has(threshold)) { result = memo.get(threshold); stack.pop(); continue; }
        f.memo = memo; f.step = 1;
        stack.push({ node: current.zero, level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 2;
      } else if (f.step === 1) {
        f.zero = result; f.step = 2;
        stack.push({ node: current!.one, level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.maskBranch(f.level, f.zero, result);
        f.memo!.set(threshold, result); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return result;
  }

  private earlierProfile(a: NativeIncidenceCut<A>, b: NativeIncidenceCut<A>): NativeIncidenceSupport {
    if (!a.root || !b.root) return this.supportEmpty;
    const { origin, level } = this.extent(Math.min(a.origin, b.origin),
      Math.max(a.origin + Math.pow(2, a.level) - 1, b.origin + Math.pow(2, b.level) - 1));
    interface Frame {
      a?: NativeIncidenceTree<A>; b?: NativeIncidenceTree<A>; level: number; step: number;
      zero?: NativeIncidenceMask; memo?: Map<number, NativeIncidenceMask | undefined>; key?: number;
    }
    let roots = this.maskOperations.get("before-profile");
    if (!roots) { this.maskOperations.set("before-profile", roots = new Map()); this.stats.requestActivationWrites++; }
    const stack: Frame[] = [{ a: this.pad(a, origin, level), b: this.pad(b, origin, level), level, step: 0 }];
    let result: NativeIncidenceMask | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const f = stack[stack.length - 1], x = f.a, y = f.b;
      if (!f.step) {
        this.stats.requestActivationReads += 4;
        if (!x || !y || x === y || x.minAt >= y.maxAt) { result = undefined; stack.pop(); continue; }
        if (x.maxAt < y.minAt) {
          result = this.maskOperation(x.mask, y.mask, f.level, "and"); stack.pop(); continue;
        }
        if (x.floor && x.base === y) { result = undefined; stack.pop(); continue; }
        if (y.floor && (x === y.base || x.floor && x.base === y.base)) {
          result = x.floor && x.floor.at >= y.floor.at ? undefined
            : this.earlierEvents(y.base, y.floor.at, f.level);
          stack.pop(); continue;
        }
        let memo = roots.get(x.id);
        this.stats.requestActivationReads += 2;
        if (!memo) { roots.set(x.id, memo = new Map()); this.stats.requestActivationWrites++; }
        if (memo.has(y.id)) { result = memo.get(y.id); stack.pop(); continue; }
        f.memo = memo; f.key = y.id; f.step = 1;
        stack.push({ a: this.child(x, false), b: this.child(y, false), level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else if (f.step === 1) {
        f.zero = result; f.step = 2;
        stack.push({ a: this.child(x, true), b: this.child(y, true), level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.maskBranch(f.level, f.zero, result);
        f.memo!.set(f.key!, result); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return this.support(result, origin, level);
  }

  private directoryPad(cut: NativeIncidenceDirectoryCut<A>, origin: number,
    level: number): NativeIncidenceDirectory<A> | undefined {
    let node = cut.root;
    if (!node) return;
    const position = cut.origin - origin;
    for (let at = cut.level + 1; at <= level; at++) {
      this.stats.requestActivationReads++;
      const one = Math.floor(position / Math.pow(2, at - 1)) % 2 !== 0;
      node = one ? this.directoryBranch(at, undefined, node) : this.directoryBranch(at, node, undefined);
    }
    return node;
  }

  /** Extrema over exactly the requested columns. An absent selected column
   * contributes infinity; a column outside the requested mask contributes nothing. */
  private directorySummary(node: NativeIncidenceDirectory<A> | undefined,
    mask: NativeIncidenceMask | undefined, level: number): NativeIncidenceBounds<A> | undefined {
    interface Frame {
      node?: NativeIncidenceDirectory<A>; mask?: NativeIncidenceMask; level: number; step: number;
      zero?: NativeIncidenceBounds<A>; memo?: Map<number, NativeIncidenceBounds<A>>; key?: number;
    }
    const stack: Frame[] = [{ node, mask, level, step: 0 }];
    let result: NativeIncidenceBounds<A> | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const f = stack[stack.length - 1], current = f.node;
      if (!f.step) {
        this.stats.requestActivationReads += 3;
        if (!f.mask) { result = undefined; stack.pop(); continue; }
        if (!current) { result = this.emptyDirectoryBounds; stack.pop(); continue; }
        if (f.mask.full || current.profile) { result = current; stack.pop(); continue; }
        let memo = this.directorySummaries.get(current.id);
        this.stats.requestActivationReads += 2;
        if (!memo) { this.directorySummaries.set(current.id, memo = new Map()); this.stats.requestActivationWrites++; }
        if (memo.has(f.mask.id)) { result = memo.get(f.mask.id); stack.pop(); continue; }
        f.memo = memo; f.key = f.mask.id; f.step = 1;
        stack.push({ node: current.zero, mask: this.maskChild(f.mask, false), level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else if (f.step === 1) {
        f.zero = result; f.step = 2;
        stack.push({ node: current!.one, mask: this.maskChild(f.mask, true), level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        const first = f.zero;
        if (first && !result) result = first;
        else if (first && result) result = {
          minimum: this.combineProfiles(first.minimum, result.minimum, "min"),
          maximum: this.combineProfiles(first.maximum, result.maximum, "max")
        };
        f.memo!.set(f.key!, result!); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return result;
  }

  private directoryBoundsAt(cut: NativeIncidenceDirectoryCut<A>,
    support: NativeIncidenceSupport): NativeIncidenceBounds<A> {
    if (!support.mask || !cut.root) return this.emptyDirectoryBounds;
    const { origin, level } = this.extent(Math.min(cut.origin, support.origin),
      Math.max(cut.origin + Math.pow(2, cut.level) - 1, support.origin + Math.pow(2, support.level) - 1));
    return this.directorySummary(this.directoryPad(cut, origin, level),
      this.supportPad(support, origin, level), level)!;
  }

  private earlierEventSupport(profile: NativeIncidenceCut<A>, threshold: number): NativeIncidenceSupport {
    return this.support(this.earlierEvents(profile.root, threshold, profile.level), profile.origin, profile.level);
  }

  /** Intersect the original opposite-axis profiles' strict inequalities.
   * The output describes all coordinates of that axis, not a fixed-proof result.
   * Shared immutable directory/profile nodes retain the same calculation. */
  private earlierColumns(directory: NativeIncidenceDirectoryCut<A>,
    source: NativeIncidenceCut<A>): NativeIncidenceSupport {
    if (!directory.root || !source.root) return this.supportEmpty;
    const { origin, level } = this.extent(Math.min(directory.origin, source.origin),
      Math.max(directory.origin + Math.pow(2, directory.level) - 1, source.origin + Math.pow(2, source.level) - 1));
    interface Frame {
      directory?: NativeIncidenceDirectory<A>; source?: NativeIncidenceTree<A>; level: number; step: number;
      zero?: NativeIncidenceSupport; memo?: Map<number, NativeIncidenceSupport>; key?: number;
    }
    const stack: Frame[] = [{ directory: this.directoryPad(directory, origin, level),
      source: this.pad(source, origin, level), level, step: 0 }];
    let result: NativeIncidenceSupport | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const f = stack[stack.length - 1], d = f.directory, s = f.source;
      if (!f.step) {
        this.stats.requestActivationReads += 4;
        if (!s) { result = undefined; stack.pop(); continue; }
        if (!d) { result = this.supportEmpty; stack.pop(); continue; }
        if (d.profile) {
          result = this.earlierEventSupport(d.profile, s.minAt); stack.pop(); continue;
        }
        if (s.minAt === s.maxAt) {
          const bounds = this.directorySummary(d, s.mask, f.level)!;
          result = this.earlierEventSupport(bounds.maximum, s.minAt); stack.pop(); continue;
        }
        let memo = this.columnDominations.get(d.id);
        this.stats.requestActivationReads += 2;
        if (!memo) { this.columnDominations.set(d.id, memo = new Map()); this.stats.requestActivationWrites++; }
        if (memo.has(s.id)) { result = memo.get(s.id); stack.pop(); continue; }
        f.memo = memo; f.key = s.id; f.step = 1;
        stack.push({ directory: this.directoryChild(d, false), source: this.child(s, false),
          level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else if (f.step === 1) {
        f.zero = result;
        if (result && !result.size) {
          f.memo!.set(f.key!, result); this.stats.requestActivationWrites++;
          stack.pop(); continue;
        }
        f.step = 2;
        stack.push({ directory: this.directoryChild(d, true), source: this.child(s, true),
          level: f.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = f.zero ? result ? this.supportOperation(f.zero, result, "and") : f.zero : result;
        f.memo!.set(f.key!, result!); this.stats.requestActivationWrites++;
        stack.pop();
      }
    }
    return result ?? this.supportEmpty;
  }

  private containsSupport(support: NativeIncidenceSupport, id: number): boolean {
    this.stats.requestOwnershipProbes++;
    if (!support.mask || id < support.origin || id >= support.origin + Math.pow(2, support.level)) return false;
    let mask: NativeIncidenceMask | undefined = support.mask, position = id - support.origin, level = support.level;
    while (mask && !mask.full) {
      this.stats.requestOwnershipProbes++;
      const half = Math.pow(2, --level), one = position >= half;
      if (one) position -= half;
      mask = this.maskChild(mask, one);
    }
    return !!mask;
  }

  private plane(left: boolean): NativeIncidenceCut<A> {
    this.stats.requestActivationReads++;
    return left ? this.leftPlaneCut : this.rightPlaneCut;
  }

  private directory(left: boolean): NativeIncidenceDirectoryCut<A> {
    const index = left ? this.rowDirectory : this.columnDirectory;
    this.stats.requestActivationReads++;
    if (index.current) return index.current;
    const blocks = index.blocks;
    let at = blocks.length - 1;
    if (at < 0) {
      this.stats.requestActivationWrites++;
      return index.current = { origin: 0, level: 0 };
    }
    const last = blocks[at--];
    let root = last.root, origin = last.origin, level = last.level;
    // Only the binary fringe is folded. Published complete blocks stay shared.
    for (; at >= 0; at--) {
      const block = blocks[at];
      this.stats.requestActivationReads++;
      while (level < block.level) {
        root = this.directoryBranch(level + 1, root, undefined);
        level++;
      }
      root = this.directoryBranch(level + 1, block.root, root);
      origin = block.origin; level++;
    }
    index.current = this.directoryCut(root, origin, level);
    this.stats.requestActivationWrites++;
    return index.current;
  }

  private ownProfile(state: NativeIncidenceState<A>, left: boolean,
    support: NativeIncidenceSupport): NativeIncidenceCut<A> {
    if (!support.mask) return this.empty;
    return (left ? state.leftWhole : state.rightWhole)
      ? this.cut(this.label(support.mask, state.first!), support.origin, support.level)
      : this.restrictProfile(left ? state.left : state.right, support);
  }

  private profileSupport(profile: NativeIncidenceCut<A>): NativeIncidenceSupport {
    return this.support(profile.root?.mask, profile.origin, profile.level);
  }

  private allEarlier(profile: NativeIncidenceCut<A>, support: NativeIncidenceSupport, at: number): boolean {
    const selected = this.restrictProfile(profile, support);
    this.stats.requestOwnershipChecks += 2;
    return !!selected.root && selected.root.maxAt < at && this.profileSupport(selected).size === support.size;
  }

  private projectRectangle(incidence: object, left: NativeIncidenceSupport,
    right: NativeIncidenceSupport): NativeIncidenceClassification {
    this.stats.requestOwnershipProbes++;
    const state = this.states.get(incidence);
    if (!state?.first) throw new TypeError("Original incidence has not been registered");
    const a = this.ownProfile(state, true, left), b = this.ownProfile(state, false, right);
    if (!a.root || !b.root) return "none";
    const first = Math.max(a.root.minAt, b.root.minAt);
    this.stats.requestOwnershipChecks++;
    if (this.wholeEvent && this.wholeEvent.at < first) return "none";
    const leftSupport = this.profileSupport(a), rightSupport = this.profileSupport(b);
    if (this.allEarlier(this.plane(true), leftSupport, first) || this.allEarlier(this.plane(false), rightSupport, first)) return "none";
    const rows = this.directoryBoundsAt(this.directory(true), leftSupport);
    if (this.allEarlier(rows.maximum, rightSupport, first)) return "none";
    const columns = this.directoryBoundsAt(this.directory(false), rightSupport);
    if (this.allEarlier(columns.maximum, leftSupport, first)) return "none";
    return "mixed";
  }

  private project(incidence: object, fixedLeft: boolean, fixedId: number,
    support: NativeIncidenceSupport): NativeIncidenceClassification {
    this.stats.requestOwnershipProbes++;
    if (!support.size) return "none";
    const state = this.states.get(incidence);
    if (!state?.first) throw new TypeError("Original incidence has not been registered");
    const fixed = (fixedLeft ? state.leftWhole : state.rightWhole) ? state.first
      : this.lookup(fixedLeft ? state.left : state.right, fixedId);
    if (!fixed) throw new TypeError("Original incidence input has no first support");
    const variable = this.ownProfile(state, !fixedLeft, support);
    if (!variable.root) return "none";
    const own = this.cut(this.clamp(variable.root, fixed), variable.origin, variable.level);
    const available = this.profileSupport(own), complete = available.size === support.size;
    if (support.size === 1)
      return (fixedLeft ? this.owns(incidence, fixedId, support.origin) : this.owns(incidence, support.origin, fixedId))
        ? "all" : "none";

    // The paired first event is MAX of the two original axis captures.
    // Earlier row, plane and whole-source events remove their exact native support.
    let row = this.combineProfiles(this.restrictProfile((fixedLeft ? this.rows : this.columns)[fixedId] ?? this.empty, available),
      this.restrictProfile(this.plane(!fixedLeft), available), "min");
    const scalar = this.earlier(this.wholeEvent, (fixedLeft ? this.leftPlane : this.rightPlane)[fixedId]);
    if (scalar) row = this.combineProfiles(row,
      this.cut(this.label(available.mask!, scalar), available.origin, available.level), "min");
    const before = this.earlierProfile(row, own);
    const remaining = this.supportOperation(available, before, "minus");
    if (!remaining.size) return "none";

    // The opposite directional updates are the other half of this SAME
    // authority. Project their strict inequalities before any ordered nomination.
    const current = this.restrictProfile(own, remaining), directory = this.directory(!fixedLeft);
    const bounds = this.directoryBoundsAt(directory, remaining);
    const maximum = this.lookup(bounds.maximum, fixedId);
    if (maximum && maximum.at < current.root!.minAt) return "none";
    if (own.root !== variable.root) {
      const unfloored = this.restrictProfile(variable, remaining);
      if (current.root !== unfloored.root && this.containsSupport(this.earlierColumns(directory, unfloored), fixedId))
        return "none";
    }
    const earlier = this.earlierColumns(directory, current);
    if (this.containsSupport(earlier, fixedId)) return "none";
    if (!complete || before.size) return "mixed";
    const minimum = this.lookup(bounds.minimum, fixedId);
    return !minimum || minimum.at >= current.root!.maxAt ? "all" : "mixed";
  }
}
