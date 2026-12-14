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
  readonly mask: NativeIncidenceMask;
  readonly zero?: NativeIncidenceTree<A>;
  readonly one?: NativeIncidenceTree<A>;
  readonly minAt: number;
  readonly maxAt: number;
  readonly full: boolean;
}
interface NativeIncidenceCut<A> {
  readonly id: number;
  readonly level: number;
  readonly root?: NativeIncidenceTree<A>;
}
interface NativeIncidenceState<A> {
  readonly id: number;
  readonly pending: Map<number, A>;
  readonly groups: Set<NativeIncidenceGroup<A>>;
  right: NativeIncidenceCut<A>;
  emittedRight: NativeIncidenceCut<A>;
}
interface NativeIncidenceGroup<A> {
  readonly members: Set<number>;
  readonly bindings: Map<NativeIncidenceState<A>, A>;
  signature: NativeIncidenceCut<A>;
  right: NativeIncidenceCut<A>;
}
type NativeIncidenceTransform<A> =
  Map<number, Map<number, Map<number, NativeIncidenceTree<A>>>>;

/** The original edge's paired-support authority. Exact left support cohorts
 * share one right ownership profile. Scope cuts and their first activations
 * remain original objects; no offered operand-pair result is retained here. */
export class NativeIncidenceOwnership<A extends { readonly at: number }> {
  private readonly empty: NativeIncidenceCut<A> = { id: 0, level: 0 };
  private readonly states = new WeakMap<object, NativeIncidenceState<A>>();
  private readonly left: (NativeIncidenceGroup<A> | undefined)[] = [];
  private readonly groups = new Map<number, NativeIncidenceGroup<A>>();
  private readonly whole: NativeIncidenceMask = { id: 1, level: -1, full: true };
  private readonly masks = new Map<number, Map<number, Map<number, NativeIncidenceMask>>>();
  private readonly labels = new Map<number, WeakMap<A, NativeIncidenceTree<A>>>();
  private readonly branches = new Map<number, Map<number, Map<number, NativeIncidenceTree<A>>>>();
  private readonly cuts = new Map<number, Map<number, NativeIncidenceCut<A>>>();
  private nextState = 0;
  private nextMask = 2;
  private nextTree = 1;
  private nextCut = 1;

  constructor(private readonly stats: NativeIncidenceCounts) {}

  activate(incidence: object, left: boolean, id: number, event: A): void {
    this.stats.requestActivationReads++;
    let state = this.states.get(incidence);
    if (!state) {
      state = { id: this.nextState++, pending: new Map(), groups: new Set(),
        right: this.empty, emittedRight: this.empty };
      this.states.set(incidence, state);
      this.stats.requestActivationWrites++;
    }
    if (!left) {
      state.right = this.insert(state.right, id, event);
      this.stats.requestActivationWrites++;
      return;
    }
    this.stats.requestActivationReads += 3;
    const known = state.pending.get(id) ?? this.left[id]?.bindings.get(state);
    if (known && known.at <= event.at) return;
    state.pending.set(id, event);
    this.stats.requestActivationWrites++;
  }

  flush(incidence: object): void {
    this.stats.requestActivationReads++;
    const state = this.states.get(incidence);
    if (!state) return;
    // Existing left cohorts receive the right delta before new left proofs
    // are added. Equal signatures consequently have equal current profiles.
    const delta = this.difference(state.right, state.emittedRight);
    if (delta.root) {
      const transform: NativeIncidenceTransform<A> = new Map();
      for (const group of state.groups) {
        this.stats.requestActivationReads += 2;
        group.right = this.overlay(group.right, delta, group.bindings.get(state)!, transform);
        this.stats.requestActivationWrites++;
      }
    }
    state.emittedRight = state.right;
    this.stats.requestActivationWrites++;
    if (!state.pending.size) return;

    const batches = new Map<A, Map<NativeIncidenceGroup<A> | undefined, number[]>>();
    for (const [id, event] of state.pending) {
      this.stats.requestActivationReads += 3;
      let byGroup = batches.get(event);
      if (!byGroup) {
        batches.set(event, byGroup = new Map());
        this.stats.requestActivationWrites++;
      }
      const group = this.left[id];
      let values = byGroup.get(group);
      if (!values) {
        byGroup.set(group, values = []);
        this.stats.requestActivationWrites++;
      }
      values.push(id);
      this.stats.requestActivationWrites++;
    }
    state.pending.clear();
    this.stats.requestActivationWrites++;
    const transform: NativeIncidenceTransform<A> = new Map();
    for (const [event, byGroup] of batches) for (const ids of byGroup.values()) {
      this.stats.requestActivationReads += 2;
      // A preceding batch may have merged or split the old group. Every
      // unprocessed batch remains together; resolve its original proof now.
      const current = this.left[ids[0]];
      let group: NativeIncidenceGroup<A>;
      if (current) group = this.select(current, ids);
      else {
        group = { members: new Set(), bindings: new Map(), signature: this.empty, right: this.empty };
        for (const id of ids) {
          this.stats.requestActivationReads++;
          group.members.add(id);
          this.left[id] = group;
          this.stats.requestActivationWrites += 2;
        }
      }
      this.stats.requestActivationReads++;
      if (this.groups.get(group.signature.id) === group) {
        this.groups.delete(group.signature.id);
        this.stats.requestActivationWrites++;
      }
      group.signature = this.insert(group.signature, state.id, event);
      group.bindings.set(state, event);
      state.groups.add(group);
      this.stats.requestActivationWrites += 3;
      this.stats.requestActivationReads++;
      const canonical = this.groups.get(group.signature.id);
      // Equal original binding histories receive the same right changes.
      // Reuse their current profile before constructing another copy.
      group.right = canonical ? canonical.right : this.overlay(group.right, state.right, event, transform);
      this.stats.requestActivationWrites++;
      this.merge(group);
    }
  }

  owner(leftId: number, rightId: number): A | undefined {
    this.stats.requestOwnershipProbes++;
    const group = this.left[leftId];
    if (!group) return;
    this.stats.requestOwnershipProbes += 2;
    const cut = group.right;
    this.stats.requestOwnershipChecks++;
    if (rightId >= Math.pow(2, cut.level)) return;
    let node = cut.root, level = cut.level, position = rightId;
    while (node) {
      this.stats.requestOwnershipProbes++;
      this.stats.requestOwnershipChecks++;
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
        return mask ? node.event : undefined;
      }
      const half = Math.pow(2, --level);
      if (position < half) node = node.zero;
      else { position -= half; node = node.one; }
    }
    return;
  }

  private select(group: NativeIncidenceGroup<A>, selected: readonly number[]): NativeIncidenceGroup<A> {
    this.stats.requestActivationReads++;
    if (selected.length === group.members.size) return group;
    const smallSelected = selected.length <= group.members.size - selected.length;
    const moved: number[] = [];
    if (smallSelected) {
      for (const id of selected) {
        this.stats.requestActivationReads++;
        moved.push(id);
        this.stats.requestActivationWrites++;
      }
    } else {
      const included = new Set<number>();
      for (const id of selected) {
        this.stats.requestActivationReads++;
        included.add(id);
        this.stats.requestActivationWrites++;
      }
      for (const id of group.members) {
        this.stats.requestActivationReads += 2;
        if (!included.has(id)) {
          moved.push(id);
          this.stats.requestActivationWrites++;
        }
      }
    }
    const split: NativeIncidenceGroup<A> = { members: new Set(), bindings: new Map(),
      signature: group.signature, right: group.right };
    for (const [state, event] of group.bindings) {
      this.stats.requestActivationReads++;
      split.bindings.set(state, event);
      state.groups.add(split);
      this.stats.requestActivationWrites += 2;
    }
    for (const id of moved) {
      this.stats.requestActivationReads++;
      group.members.delete(id);
      split.members.add(id);
      this.left[id] = split;
      this.stats.requestActivationWrites += 3;
    }
    if (smallSelected) return split;
    // The retained original group is the larger selected half. The smaller
    // remainder keeps the old canonical signature and original right row.
    this.stats.requestActivationReads++;
    if (this.groups.get(group.signature.id) === group) {
      this.groups.set(group.signature.id, split);
      this.stats.requestActivationWrites++;
    }
    return group;
  }

  private merge(group: NativeIncidenceGroup<A>): void {
    this.stats.requestActivationReads++;
    const prior = this.groups.get(group.signature.id);
    if (!prior || prior === group) {
      this.groups.set(group.signature.id, group);
      this.stats.requestActivationWrites++;
      return;
    }
    this.stats.requestActivationReads += 3;
    if (prior.right !== group.right)
      throw new TypeError("Equal original incidence support changed its ownership profile");
    const winner = prior.members.size >= group.members.size ? prior : group;
    const loser = winner === prior ? group : prior;
    for (const id of loser.members) {
      this.stats.requestActivationReads++;
      winner.members.add(id);
      this.left[id] = winner;
      this.stats.requestActivationWrites += 2;
    }
    for (const state of loser.bindings.keys()) {
      this.stats.requestActivationReads++;
      state.groups.delete(loser);
      state.groups.add(winner);
      this.stats.requestActivationWrites += 2;
    }
    loser.members.clear();
    loser.bindings.clear();
    this.groups.set(group.signature.id, winner);
    this.stats.requestActivationWrites += 3;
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

  private maskCombine(a: NativeIncidenceMask | undefined, b: NativeIncidenceMask | undefined,
    level: number, union: boolean): NativeIncidenceMask | undefined {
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
        if (union) {
          if (frame.a === frame.b || !frame.b) { result = frame.a; stack.pop(); continue; }
          if (!frame.a) { result = frame.b; stack.pop(); continue; }
          if (frame.a.full || frame.b.full) { result = this.whole; stack.pop(); continue; }
        } else {
          if (!frame.a || frame.a === frame.b || frame.b?.full) {
            result = undefined; stack.pop(); continue;
          }
          if (!frame.b) { result = frame.a; stack.pop(); continue; }
        }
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

  private cut(root: NativeIncidenceTree<A> | undefined, level: number): NativeIncidenceCut<A> {
    while (root && !root.mask.full && !root.mask.one) {
      this.stats.requestActivationReads++;
      root = this.child(root, false);
      level--;
    }
    if (!root) return this.empty;
    this.stats.requestActivationReads++;
    let values = this.cuts.get(level);
    if (!values) {
      this.cuts.set(level, values = new Map());
      this.stats.requestActivationWrites++;
    }
    this.stats.requestActivationReads++;
    let cut = values.get(root.id);
    if (!cut) {
      cut = { id: this.nextCut++, root, level };
      values.set(root.id, cut);
      this.stats.requestActivationWrites++;
    }
    return cut;
  }

  private pad(cut: NativeIncidenceCut<A>, level: number): NativeIncidenceTree<A> | undefined {
    let root = cut.root;
    if (!root) return;
    for (let at = cut.level + 1; at <= level; at++) {
      this.stats.requestActivationReads++;
      root = this.branch(at, root, undefined);
    }
    return root;
  }

  private child(node: NativeIncidenceTree<A> | undefined, one: boolean):
    NativeIncidenceTree<A> | undefined {
    if (!node?.event) return one ? node?.one : node?.zero;
    const mask = this.maskChild(node.mask, one);
    return mask ? this.label(mask, node.event) : undefined;
  }

  private insert(cut: NativeIncidenceCut<A>, id: number, event: A): NativeIncidenceCut<A> {
    let level = cut.level;
    while (id >= Math.pow(2, level)) { level++; this.stats.requestActivationReads++; }
    let node = this.pad(cut, level), position = id;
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
    return this.cut(next, level);
  }

  private difference(current: NativeIncidenceCut<A>, previous: NativeIncidenceCut<A>):
    NativeIncidenceCut<A> {
    this.stats.requestActivationReads++;
    if (current === previous) return this.empty;
    const level = Math.max(current.level, previous.level);
    interface Frame {
      now?: NativeIncidenceTree<A>; before?: NativeIncidenceTree<A>;
      level: number; step: number; zero?: NativeIncidenceTree<A>;
    }
    const stack: Frame[] = [{ now: this.pad(current, level), before: this.pad(previous, level),
      level, step: 0 }];
    let result: NativeIncidenceTree<A> | undefined;
    while (stack.length) {
      this.stats.requestActivationReads++;
      const frame = stack[stack.length - 1];
      if (!frame.step) {
        if (frame.now === frame.before || !frame.now) {
          result = undefined; stack.pop(); continue;
        }
        if (!frame.before) { result = frame.now; stack.pop(); continue; }
        if (frame.now.event && frame.before.event) {
          if (frame.now.event === frame.before.event) {
            const mask = this.maskCombine(frame.now.mask, frame.before.mask, frame.level, false);
            result = mask ? this.label(mask, frame.now.event) : undefined;
          } else result = frame.now;
          stack.pop(); continue;
        }
        frame.step = 1;
        stack.push({ now: this.child(frame.now, false), before: this.child(frame.before, false),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 2;
      } else if (frame.step === 1) {
        frame.zero = result; frame.step = 2;
        stack.push({ now: this.child(frame.now, true), before: this.child(frame.before, true),
          level: frame.level - 1, step: 0 });
        this.stats.requestActivationWrites += 3;
      } else {
        result = this.branch(frame.level, frame.zero, result);
        stack.pop();
      }
    }
    return this.cut(result, level);
  }

  private overlay(owned: NativeIncidenceCut<A>, input: NativeIncidenceCut<A>, floor: A,
    memo: NativeIncidenceTransform<A>): NativeIncidenceCut<A> {
    this.stats.requestActivationReads++;
    if (!input.root) return owned;
    const level = Math.max(owned.level, input.level), floorId = this.atom(floor).id;
    interface Frame {
      owned?: NativeIncidenceTree<A>; input?: NativeIncidenceTree<A>;
      level: number; step: number; zero?: NativeIncidenceTree<A>;
      memo?: Map<number, NativeIncidenceTree<A>>; key?: number;
    }
    const stack: Frame[] = [{ owned: this.pad(owned, level), input: this.pad(input, level),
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
        if (!prior && floor.at <= source.minAt) { result = source; stack.pop(); continue; }
        let event: A | undefined;
        if (source.event) {
          event = floor.at >= source.event.at ? floor : source.event;
          // A uniform activation labels its exact support mask. Sparse holes
          // remain holes when a later left activation floors the whole row.
          if (!prior || (source.full || prior.mask === source.mask) && event.at <= prior.minAt) {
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
          const mask = this.maskCombine(prior.mask, source.mask, frame.level, true)!;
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
    return this.cut(result, level);
  }
}
