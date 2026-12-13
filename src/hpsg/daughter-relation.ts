import { nativeDaughterPorts } from "./native-relation-admission";
import type { HpsgDaughterDeduction, HpsgDaughterPorts, HpsgPhraseRule, HpsgDaughterKeyValue, HpsgDaughterRelation, HpsgDaughterValueKey, HpsgPhraseDaughterKeys, HpsgSign } from "./signature";

type Term = object | number;

/** A deduction is identified by the two input states in one production.
 * The chart and the staged reader can share the immutable relation while
 * keeping their support, phase and mother competitions independent. */
class Deductions {
  private readonly lefts = new WeakMap<object, WeakMap<object, HpsgDaughterDeduction>>();

  bind(left: object, right: object, meaning?: (port: object) => object): HpsgDaughterDeduction {
    let rights = this.lefts.get(left);
    if (!rights) this.lefts.set(left, rights = new WeakMap());
    let key = rights.get(right);
    if (!key) {
      // Rank and support stay on this key. Only grammar phases consuming
      // the pure projection can reuse a different weight's result.
      key = meaning ? { meaning: this.bind(meaning(left), meaning(right)) } : {};
      rights.set(right, key);
    }
    return key;
  }
}

export interface CompiledDaughterPlan {
  readonly deductions: Deductions;
  readonly equations: readonly HpsgDaughterRelation[];
  readonly ports?: HpsgDaughterPorts;
}

type Operand = { readonly sign?: HpsgSign; readonly live?: boolean };
function active(value: Operand): boolean {
  return !!value.sign && value.live !== false;
}

/** The active term may outlive its first proof. An earlier demand
 * can consult only the proofs that existed at its own frontier. */
export class DaughterFactor<T extends Operand> {
  readonly witnesses: T[] = [];
  private first = 0;
  private seen?: WeakSet<T>;
  constructor(readonly port: object) {}

  retain(entry: T): void {
    const n = this.witnesses.length;
    if (n) {
      if (this.witnesses[n - 1] === entry) return;
      if (!this.seen) this.seen = new WeakSet(this.witnesses);
      if (this.seen.has(entry)) return;
      this.seen.add(entry);
    }
    this.witnesses.push(entry);
  }

  current(through = this.witnesses.length): T | undefined {
    while (this.first < this.witnesses.length && !active(this.witnesses[this.first])) this.first++;
    return this.first < through ? this.witnesses[this.first] : undefined;
  }
}

type Revision = { withdraw(entry: Operand): void };
const dependencies = new WeakMap<Operand, Set<Revision>>();

/** Withdraw only the exposed support. A resumed prefix retains its
 * original witnesses and orders independently of the current row. */
export function retireDaughter(value: Operand): void {
  const rows = dependencies.get(value);
  if (!rows) return;
  dependencies.delete(value);
  for (const row of rows) row.withdraw(value);
}

class PortRow<T extends Operand> {
  through = 0;
  private visible?: T[] = [];
  private readonly live = new Map<T, DaughterFactor<T>>();
  readonly order = new WeakMap<T, number>();

  expose(entry: T, state: DaughterFactor<T>): void {
    this.live.set(entry, state);
    this.visible?.push(entry);
    let rows = dependencies.get(entry);
    if (!rows) dependencies.set(entry, rows = new Set());
    rows.add(this);
  }

  withdraw(entry: T): void {
    const state = this.live.get(entry)!;
    this.live.delete(entry);
    this.visible = undefined;
    const next = state.current();
    if (next) this.expose(next, state);
  }

  read(): T[] {
    // Only requested live results need to restore source order.
    return this.visible ??= Array.from(this.live.keys()).sort((a, b) => this.order.get(a)! - this.order.get(b)!);
  }
}


/** Only an explicitly enumerating grammar observes every pair. */
const exhaustive: HpsgDaughterRelation = {
  left: () => 0, right: () => 0, admits: () => true
};

/** Compile once per rule and lexical context. Both execution orders use
 * the same conjuncts, including alternative membership on staged inputs. */
export function compileDaughterPlan<TContext>(
  rule: HpsgPhraseRule<TContext>, context: TContext, gaps?: ReadonlyMap<number, number>,
  alternatives?: ReturnType<typeof daughterAlternatives>
): CompiledDaughterPlan {
  const ports = rule.daughterPorts?.(context) ?? (rule.admission === "exhaustive" ? undefined : nativeDaughterPorts());
  const deductions = new Deductions();
  const declared = rule.daughterRelation?.(context, gaps);
  const keys = rule.daughterKeys;
  const union = alternatives ?? (keys && keys.length !== 1 ? daughterAlternatives(keys) : undefined);
  if (rule.admission === "exhaustive") {
    if (!declared) return { equations: [union ?? exhaustive], ports, deductions };
  } else if (rule.admission !== "join" && rule.admission !== "selected" ||
      !declared || !("admits" in declared) && !declared.length ||
      (rule.admission === "selected") !== !!rule.selectedDaughters) {
    throw new TypeError("Incomplete daughter admission for " + rule.id);
  }
  const equations = "admits" in declared ? [declared] : declared;
  return { equations: union ? [...equations, union] : equations, ports, deductions };
}

type Binding = (Term | null)[];

export function overlapKeys(term: Term, _left: boolean, emit: (key: Term) => void): void {
  let bits = term as number;
  while (bits) {
    emit(bits & -bits);
    bits &= bits - 1;
  }
}

interface Group<T> {
  terms: Binding;
  entries: T[];
  order: number;
  seen: number;
}
interface Prefix<T> extends Map<Term | null, Prefix<T> | Group<T>> {}
type Column<T> = Map<Term, Group<T>[]>;
interface TupleIndex<T> {
  through: number;
  size: number;
  // A support replacement stays in the same relation leaf. The tuple
  // and its accepted or rejected status belong to the exposed port.
  leaves?: WeakMap<object, T[]>;
  root: Prefix<T>;
}
interface Boundary<T> extends TupleIndex<T> {
  first?: Partition<T>;
  others?: Map<string, Partition<T>>;
}
interface Partition<T> {
  groups: Group<T>[];
  complete?: Posting<T>;
  projections?: Map<string, Projection<T>>;
}
interface Projection<T> extends TupleIndex<Group<T>> {
  posting: Posting<Group<T>>;
}
interface Joint<T> extends TupleIndex<Group<T>> {
  axes: number[];
}
interface Posting<T> {
  joint?: Joint<T>;
  planned?: number;
  groups: Group<T>[];
  demand: Binding;
  matches: Group<T>[];
  columns?: Column<T>[];
  rejected: Group<T>[][];
  filter?: number | number[];
  generation: number;
}

// Partition only the observed combinations of bound columns. A term
// change cannot reopen an unrelated posting whose projection omits it,
// even when another group at the same boundary binds that column.
function sameColumns(a: Binding, b: Binding) {
  for (let i = 0; i < a.length; i++) if ((a[i] === null) !== (b[i] === null)) return false;
  return true;
}

function missingColumns(terms: Binding): string {
  let key = "";
  for (let i = 0; i < terms.length; i++) if (terms[i] === null) key += i + ",";
  return key;
}
function sameBinding<T>(posting: Posting<T>, demand: Binding): boolean {
  const prior = posting.demand;
  if (prior !== demand) for (let i = 0; i < prior.length; i++)
    if (prior[i] !== demand[i] && posting.groups[0].terms[i] !== null) return false;
  return true;
}

/** Partition once by the observed tuple, independently of the order of
 * demands. Every live occurrence belongs to just one leaf per boundary. */
function append<T>(posting: TupleIndex<T>, terms: Binding, entry: T, port?: object): Group<T> | undefined {
  let prefix = posting.root;
  const last = terms.length - 1;
  for (let i = 0; i < last; i++) {
    const key = terms[i];
    let next = prefix.get(key) as Prefix<T> | undefined;
    if (!next) prefix.set(key, next = new Map());
    prefix = next;
  }
  const key = terms[last];
  const existing = prefix.get(key) as Group<T> | undefined;
  const entries = existing?.entries ?? [];
  entries.push(entry);
  if (port) (posting.leaves ??= new WeakMap()).set(port, entries);
  if (existing) return;
  const group = { terms, entries, order: posting.size++, seen: 0 };
  prefix.set(key, group);
  return group;
}

function indexGroup<T>(columns: Column<T>[], relations: readonly HpsgDaughterRelation[], left: boolean,
  group: Group<T>) {
  for (let i = 0; i < relations.length; i++) {
    const relation = relations[i], column = columns[i], term = group.terms[i];
    if (term === null) continue;
    const insert = (key: Term) => {
      const rows = column.get(key);
      if (!rows) column.set(key, [group]);
      else if (rows[rows.length - 1] !== group) rows.push(group);
    };
    if (!relation.keys) insert(term);
    else relation.keys(term, left, insert);
  }
}

/** Shared typed constraints are conjuncts, never independent branches.
 * A projected key supplies a necessary incidence only. All surviving
 * tuples must also satisfy every observed exact relation. */
export class DaughterRelationIndex<T extends { readonly sign?: HpsgSign }> {
  private readonly relations: readonly HpsgDaughterRelation[];
  private readonly left = new WeakMap<HpsgSign, Binding>();
  private readonly right: WeakMap<HpsgSign, Binding>;
  private readonly starts = new WeakMap<T[], Boundary<T>>();
  private readonly ends = new WeakMap<T[], Boundary<T>>();

  private readonly ports?: HpsgDaughterPorts;
  private readonly deductions: Deductions;
  private readonly axes = [new WeakMap<HpsgSign, object>(), new WeakMap<HpsgSign, object>()];
  private readonly supports = [new WeakMap<object, WeakMap<object, DaughterFactor<T>>>(),
    new WeakMap<object, WeakMap<object, DaughterFactor<T>>>()];
  private readonly rows = [new WeakMap<T[], PortRow<T>>(), new WeakMap<T[], PortRow<T>>()];

  constructor(plan: CompiledDaughterPlan | HpsgDaughterRelation | readonly HpsgDaughterRelation[]) {
    this.deductions = "equations" in plan ? plan.deductions : new Deductions();
    if ("equations" in plan) {
      this.relations = plan.equations;
      this.ports = plan.ports;
    } else this.relations = "admits" in plan ? [plan] : plan;
    this.right = this.relations.every(r => r.left === r.right) ? this.left : new WeakMap();
  }

  port(sign: HpsgSign, left: boolean): object {
    if (!this.ports) return sign;
    const axis = this.axes[left ? 0 : 1];
    const known = axis.get(sign);
    if (known) return known;
    const key = left ? this.ports.left(sign) : this.ports.right(sign);
    axis.set(sign, key);
    return key;
  }

  deduction(left: HpsgSign, right: HpsgSign): HpsgDaughterDeduction {
    return this.deductions.bind(this.port(left, true), this.port(right, false), this.ports?.meaning);
  }

  factor(entry: T, left: boolean, scope: object = this): DaughterFactor<T> {
    const axis = this.supports[left ? 0 : 1];
    let domain = axis.get(scope);
    if (!domain) axis.set(scope, domain = new WeakMap());
    const key = this.port(entry.sign!, left);
    let state = domain.get(key);
    if (!state) domain.set(key, state = new DaughterFactor<T>(key));
    state.retain(entry);
    return state;
  }

  // Classify new support once, before lookup by any fixed operand.
  // A later support of an existing state never becomes a new partner.
  // Retirement publishes a fresh ordered view for subsequent readers.
  // Earlier obligations keep their original immutable prefixes.
  operands(entries: T[], left: boolean): T[] {
    const rows = this.rows[left ? 0 : 1];
    let row = rows.get(entries);
    if (!row) rows.set(entries, row = new PortRow<T>());
    while (row.through < entries.length) {
      const at = row.through++, entry = entries[at];
      if (!active(entry)) continue;
      const state = this.factor(entry, left, row);
      if (row.order.has(entry)) continue;
      row.order.set(entry, at);
      if (state.current() === entry) row.expose(entry, state);
    }
    return row.read();
  }

  private project(sign: HpsgSign, left: boolean): Binding {
    const cache = left ? this.left : this.right;
    const known = cache.get(sign);
    if (known) return known;
    const terms: Binding = [];
    for (const relation of this.relations)
      terms.push((left ? relation.left(sign) : relation.right(sign)) ?? null);
    cache.set(sign, terms);
    return terms;
  }

  private rejection(left: Binding, right: Binding): number {
    for (let i = 0; i < this.relations.length; i++) {
      const a = left[i], b = right[i];
      if (a !== null && b !== null && !this.relations[i].admits(a, b)) return i;
    }
    return -1;
  }

  admits(left: HpsgSign, right: HpsgSign): boolean {
    return this.rejection(this.project(left, true), this.project(right, false)) < 0;
  }

  private classify<U>(posting: Posting<U>, group: Group<U>, onLeft: boolean, terms: Binding) {
    const axis = onLeft ? this.rejection(group.terms, terms) : this.rejection(terms, group.terms);
    if (axis < 0) posting.matches.push(group);
    else (posting.rejected[axis] ??= []).push(group);
  }

  // A selective conjunction may have no selective column. Bind the
  // most repeated terms first, following only prefixes actually present
  // in the boundary. Overlap keys alone do not imply equal observations.
  private joint<U>(posting: Posting<U>, onLeft: boolean, terms: Binding, width: number) {
    const { groups, columns } = posting;
    let view = posting.joint;
    // A growing boundary can change which columns repeat. Replan
    // after geometric growth so the total indexing work stays linear.
    if (!posting.planned || groups.length >= 2 * posting.planned) {
      posting.planned = groups.length;
      posting.joint = undefined;
      const axes: number[] = [], counts: number[] = [];
      for (let i = 0; i < terms.length; i++) {
        const column = columns![i];
        if (!column) continue;
        let count = column.size;
        if (this.relations[i].keys) {
          const values = new Set<Term>();
          for (const group of groups) values.add(group.terms[i]!);
          count = values.size;
        }
        if (count < groups.length) { axes.push(i); counts[i] = count; }
      }
      if (axes.length < 2) return;
      axes.sort((a, b) => counts[a] - counts[b]);
      view = posting.joint = { axes, through: 0, size: 0, root: new Map() };
    }
    if (!view) return;
    const { axes, root } = view;
    while (view.through < groups.length) {
      const group = groups[view.through++], key: Binding = [];
      for (const i of axes) key.push(group.terms[i]);
      append(view, key, group);
    }
    const lists: Group<U>[][] = [];
    let size = 0;
    const visit = (node: Prefix<Group<U>>, depth: number): boolean => {
      const axis = axes[depth], relation = this.relations[axis], term = terms[axis]!;
      for (const [other, prefix] of node) {
        if (!(onLeft ? relation.admits(other!, term) : relation.admits(term, other!))) continue;
        if (depth + 1 < axes.length) {
          if (!visit(prefix as Prefix<Group<U>>, depth + 1)) return false;
        } else {
          const entries = (prefix as Group<Group<U>>).entries;
          size += entries.length;
          if (size >= width) return false;
          lists.push(entries);
        }
      }
      return true;
    };
    if (visit(root, 0)) return { lists, size, axes };
  }

  private reselect<U>(posting: Posting<U>, onLeft: boolean, terms: Binding) {
    const { groups, matches } = posting;
    if (groups.length < 2) {
      matches.length = 0;
      if (posting.rejected.length) posting.rejected = [];
      if (groups.length) this.classify(posting, groups[0], onLeft, terms);
      return;
    }
    let best: Group<U>[][] | undefined, width = groups.length, filter: number | number[] | undefined;
    // A rejected tuple stays rejected while its blocking argument is
    // unchanged. Groups outside a selected posting are blocked by that
    // posting's own column, without storing those groups a second time.
    const prior = posting.demand, previous = posting.filter;
    let retained = true;
    if (typeof previous === "number") retained = terms[previous] === prior[previous];
    else if (previous) for (const i of previous) if (terms[i] !== prior[i]) { retained = false; break; }
    if (retained) {
      width = matches.length;
      for (let i = 0; i < terms.length; i++) if (terms[i] !== prior[i])
        width += posting.rejected[i]?.length ?? 0;
    }
    if (!width) return;
    if (!posting.columns) {
      posting.columns = [];
      for (let i = 0; i < terms.length; i++)
        if (groups[0].terms[i] !== null) posting.columns[i] = new Map();
      for (const group of groups) indexGroup(posting.columns, this.relations, onLeft, group);
    }
    for (let i = 0; i < terms.length && width; i++) {
      const term = terms[i], relation = this.relations[i], column = posting.columns[i];
      if (term === null || !relation.keys || !column) continue;
      const lists: Group<U>[][] = [];
      let size = 0;
      const consider = (key: Term) => {
        const list = column.get(key);
        if (list) { lists.push(list); size += list.length; }
      };
      relation.keys(term, !onLeft, consider);
      if (size < width) { best = lists; width = size; filter = i; }
    }
    // Joint binding only saves work beyond the observed live output.
    // A fully admitted posting still needs to deliver all its supports.
    if (posting.columns.length > 2 && width > 2 && matches.length < width) {
      const joint = this.joint(posting, onLeft, terms, width);
      if (joint) { best = joint.lists; width = joint.size; filter = joint.axes; }
    }
    // An exact relation without overlap keys can still have very few
    // observed values. Test those values once, before crossing each
    // with every unrelated component of its binding. A narrower key
    // posting always bounds this search. Missing projections stay live.
    for (let i = 0; i < terms.length && width > 1; i++) {
      const term = terms[i], relation = this.relations[i], column = posting.columns[i];
      if (term === null || relation.keys || !column || column.size >= width) continue;
      const lists: Group<U>[][] = [];
      let size = 0;
      for (const [other, list] of column) {
        if (!(onLeft ? relation.admits(other, term) : relation.admits(term, other))) continue;
        lists.push(list);
        size += list.length;
        if (size >= width) break;
      }
      if (size < width) { best = lists; width = size; filter = i; }
    }
    if (best || width === groups.length) {
      posting.filter = filter;
      if (posting.rejected.length) posting.rejected = [];
      matches.length = 0;
      if (!best || best.length === 1) {
        const candidates = best ? best[0] : groups;
        for (let i = 0; i < candidates.length; i++) this.classify(posting, candidates[i], onLeft, terms);
        return;
      }
    } else {
      best = [matches.slice()];
      matches.length = 0;
      for (let i = 0; i < terms.length; i++) if (terms[i] !== prior[i] && posting.rejected[i]?.length) {
        best.push(posting.rejected[i]);
        posting.rejected[i] = [];
      }
    }
    const generation = ++posting.generation;
    for (const list of best) for (const group of list) {
      if (group.seen === generation) continue;
      group.seen = generation;
      this.classify(posting, group, onLeft, terms);
    }
    if (best.length > 1 && matches.length > 1) matches.sort((a, b) => a.order - b.order);
  }

  private insert<U>(posting: Posting<U>, group: Group<U>, left: boolean) {
    posting.groups.push(group);
    if (posting.columns) indexGroup(posting.columns, this.relations, left, group);
    this.classify(posting, group, left, posting.demand);
  }

  private matches(row: Partition<T>, left: boolean, terms: Binding): Group<T>[] {
    if (row.groups.length > 1) {
      const shape = row.groups[0].terms;
      let omitted = "", observed = false;
      for (let i = 0; i < terms.length; i++) if (shape[i] !== null) {
        if (terms[i] === null) omitted += i + ",";
        else observed = true;
      }
      if (!observed) return row.groups;
      if (omitted) return this.projectedMatches(row, left, terms, omitted);
    }
    const posting = row.complete ??= { groups: [], demand: terms, matches: [], rejected: [], generation: 0 };
    this.refresh(posting, left, terms);
    for (let i = posting.groups.length; i < row.groups.length; i++) this.insert(posting, row.groups[i], left);
    return posting.matches;
  }

  private refresh<U>(posting: Posting<U>, left: boolean, terms: Binding) {
    if (!sameBinding(posting, terms)) {
      this.reselect(posting, left, terms);
      posting.demand = terms;
    }
  }

  private projectedMatches(row: Partition<T>, left: boolean, terms: Binding, omitted: string): Group<T>[] {
    // Only equations with two values distinguish partners. Project
    // once per observed set of equations, keeping the original leaves
    // for later, more specific demands and for support replacement.
    let view = row.projections?.get(omitted);
    if (!view) {
      view = { through: 0, size: 0, root: new Map(),
        posting: { groups: [], demand: terms, matches: [], rejected: [], generation: 0 } };
      (row.projections ??= new Map()).set(omitted, view);
    }
    const { posting } = view;
    this.refresh(posting, left, terms);
    const { matches } = posting;
    while (view.through < row.groups.length) {
      const group = row.groups[view.through++], shared = group.terms.slice();
      for (let i = 0; i < terms.length; i++) if (terms[i] === null) shared[i] = null;
      const tuple = append(view, shared, group);
      if (tuple) this.insert(view.posting, tuple, left);
    }
    if (!matches.length) return [];
    if (matches.length === view.size) return row.groups;
    if (matches.length === 1) return matches[0].entries;
    const result: Group<T>[] = [];
    for (const tuple of matches) for (const group of tuple.entries) result.push(group);
    return result.sort((a, b) => a.order - b.order);
  }

  select(sign: HpsgSign, neighborsOnLeft: boolean, entries: T[], deliver: (group: T[]) => void): void {
    // A bound pair needs no posting state. This is also the interface
    // used when the forest has already selected both daughters.
    if (entries.length === 1) {
      if (!active(entries[0])) return;
      const other = entries[0].sign;
      if (other && (neighborsOnLeft ? this.admits(other, sign) : this.admits(sign, other))) deliver(entries);
      return;
    }
    // Key the index by the append-only source boundary. Replacing one
    // visible witness cannot invalidate a different tuple's admission.
    const terms = this.project(sign, !neighborsOnLeft);
    const postings = neighborsOnLeft ? this.ends : this.starts;
    let row = postings.get(entries);
    if (!row) {
      row = { through: 0, size: 0, root: new Map() };
      postings.set(entries, row);
    }
    while (row.through < entries.length) {
      const entry = entries[row.through++], neighbor = entry.sign;
      if (!neighbor || !active(entry)) continue;
      const port = this.ports && this.port(neighbor, neighborsOnLeft);
      const leaf = port && row.leaves?.get(port);
      if (leaf) {
        leaf.push(entry);
        continue;
      }
      const binding = this.project(neighbor, neighborsOnLeft);
      const group = append(row, binding, entry, port);
      if (!group) continue;
      let posting = row.first, shape: string | undefined;
      if (posting && !sameColumns(binding, posting.groups[0].terms)) {
        shape = missingColumns(binding);
        posting = row.others?.get(shape);
      }
      if (!posting) {
        posting = { groups: [] };
        if (shape === undefined) row.first = posting;
        else (row.others ??= new Map()).set(shape, posting);
      }
      posting.groups.push(group);
    }
    if (!row.first) return;
    let matched = this.matches(row.first, neighborsOnLeft, terms);
    if (row.others) {
      let multiple: Group<T>[] | undefined;
      for (const other of row.others.values()) {
        const matches = this.matches(other, neighborsOnLeft, terms);
        if (!matches.length) continue;
        if (!matched.length) matched = matches;
        else {
          multiple ??= matched.slice();
          for (const group of matches) multiple.push(group);
        }
      }
      if (multiple) matched = multiple.length === row.size ? multiple : multiple.sort((a, b) => a.order - b.order);
    }
    if (!matched.length) return;
    // Preserve insertion order across interleaved groups only after
    // every distinct tuple has passed the construction's equations.
    const emit = (source: T[]) => {
      const visible = this.ports ? this.operands(source, neighborsOnLeft) : source;
      if (visible.length) deliver(visible);
    };
    if (matched.length === row.size) emit(entries);
    else for (const group of matched) emit(group.entries);
  }
}

interface ChoiceSet {
  next?: Map<number, ChoiceSet>;
  ids?: number[];
}

/** The alternatives of one rule are a union. A sign can support several
 * alternatives at once, but a matching pair is still one deduction. */
export function daughterAlternatives(choices: readonly HpsgPhraseDaughterKeys[]) {
  const root: ChoiceSet = {};
  function projection(side: "left" | "right") {
    const seen = new WeakMap<HpsgSign, number[]>();
    const plain: number[] = [];
    const keyed = new Map<HpsgDaughterValueKey["read"], Map<HpsgDaughterKeyValue, number[]>>();
    const tests = new Map<(sign: HpsgSign) => boolean, number>();
    const slots: number[] = [];
    for (let i = 0; i < choices.length; i++) {
      const choice = choices[i], test = choice[side];
      const value = side === "left" ? choice.leftValue : choice.rightValue;
      if (value) {
        let bucket = keyed.get(value.read);
        if (!bucket) keyed.set(value.read, bucket = new Map());
        const list = bucket.get(value.equals);
        if (!list) bucket.set(value.equals, [i]);
        else list.push(i);
      } else plain.push(i);
      if (!test) { slots.push(-1); continue; }
      let slot = tests.get(test);
      if (slot === undefined) tests.set(test, slot = tests.size);
      slots.push(slot);
    }
    return (sign: HpsgSign) => {
      const prior = seen.get(sign);
      if (prior) return prior;
      const matched: boolean[] = [], ids: number[] = [];
      function include(indices: number[]) {
        for (const i of indices) {
          const slot = slots[i];
          if (slot < 0 || (matched[slot] ??= choices[i][side]!(sign))) ids.push(i);
        }
      }
      include(plain);
      for (const [read, values] of keyed) {
        const value = read(sign), hits = value === undefined ? undefined : values.get(value);
        if (hits) include(hits);
      }
      if (keyed.size && ids.length > 1) ids.sort((a, b) => a - b);
      let state = root;
      for (const i of ids) {
        const next: Map<number, ChoiceSet> = state.next ??= new Map();
        let child = next.get(i);
        if (!child) next.set(i, child = {});
        state = child;
      }
      const result = state.ids ??= ids;
      seen.set(sign, result);
      return result;
    };
  }
  return {
    left: projection("left"), right: projection("right"),
    keys(term: Term, _left: boolean, emit: (key: Term) => void) {
      for (const i of term as number[]) emit(i);
    },
    admits(left: Term, right: Term) {
      const a = left as number[], b = right as number[];
      let i = 0, j = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) return true;
        if (a[i] < b[j]) i++;
        else j++;
      }
      return false;
    }
  };
}
