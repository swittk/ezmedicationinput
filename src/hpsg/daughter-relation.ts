import type { HpsgDaughterKeyValue, HpsgDaughterRelation, HpsgDaughterValueKey, HpsgPhraseDaughterKeys, HpsgSign } from "./signature";

type Term = object | number;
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
type Column<T> = Map<Term | null, Group<T>[]>;
interface Posting<T> {
  through: number;
  groups: Group<T>[];
  root: Prefix<T>;
  demand: Binding;
  matches: Group<T>[];
  columns?: Column<T>[];
  generation: number;
}

function sameBinding(a: Binding, b: Binding) {
  if (a === b) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Partition once by the observed tuple, independently of the order of
 * demands. Every live occurrence belongs to just one leaf per boundary. */
function append<T>(posting: Posting<T>, terms: Binding, entry: T): Group<T> | undefined {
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
  if (existing) { existing.entries.push(entry); return; }
  const group = { terms, entries: [entry], order: posting.groups.length, seen: 0 };
  posting.groups.push(group);
  prefix.set(key, group);
  return group;
}

function indexGroup<T>(columns: Column<T>[], relations: readonly HpsgDaughterRelation[], left: boolean,
  group: Group<T>) {
  for (let i = 0; i < relations.length; i++) {
    const relation = relations[i], column = columns[i], term = group.terms[i];
    if (!relation.keys) continue;
    const insert = (key: Term | null) => {
      const rows = column.get(key);
      if (!rows) column.set(key, [group]);
      else if (rows[rows.length - 1] !== group) rows.push(group);
    };
    if (term === null) insert(null);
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
  private readonly starts = new WeakMap<T[], Posting<T>>();
  private readonly ends = new WeakMap<T[], Posting<T>>();

  constructor(relations: HpsgDaughterRelation | readonly HpsgDaughterRelation[]) {
    this.relations = "admits" in relations ? [relations] : relations;
    this.right = this.relations.every(r => r.left === r.right) ? this.left : new WeakMap();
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

  private compatible(left: Binding, right: Binding): boolean {
    for (let i = 0; i < this.relations.length; i++) {
      const a = left[i], b = right[i];
      if (a !== null && b !== null && !this.relations[i].admits(a, b)) return false;
    }
    return true;
  }

  admits(left: HpsgSign, right: HpsgSign): boolean {
    return this.compatible(this.project(left, true), this.project(right, false));
  }

  private reselect(posting: Posting<T>, onLeft: boolean, terms: Binding) {
    const { groups, matches } = posting;
    matches.length = 0;
    posting.demand = terms;
    const generation = ++posting.generation;
    const collect = (group: Group<T>) => {
      if (group.seen === generation) return;
      group.seen = generation;
      const left = onLeft ? group.terms : terms, right = onLeft ? terms : group.terms;
      if (this.compatible(left, right)) matches.push(group);
    };
    if (groups.length <= 1) {
      if (groups.length) collect(groups[0]);
      return;
    }
    if (!posting.columns) {
      posting.columns = this.relations.map(() => new Map());
      for (const group of groups) indexGroup(posting.columns, this.relations, onLeft, group);
    }
    // Read only incidence lengths until a complete conjunct is chosen.
    // A missing value has no filtering power on that axis alone.
    let best: Group<T>[][] | undefined, width = groups.length;
    for (let i = 0; i < terms.length && width; i++) {
      const term = terms[i], relation = this.relations[i], column = posting.columns[i];
      if (term === null || !relation.keys) continue;
      const lists: Group<T>[][] = [];
      let size = 0;
      const consider = (key: Term | null) => {
        const list = column.get(key);
        if (list) { lists.push(list); size += list.length; }
      };
      consider(null);
      relation.keys(term, !onLeft, consider);
      if (size < width) { best = lists; width = size; }
    }
    if (!best) {
      for (const group of groups) collect(group);
      return;
    }
    for (const list of best) for (const group of list) collect(group);
    if (best.length > 1 && matches.length > 1) matches.sort((a, b) => a.order - b.order);
  }

  select(sign: HpsgSign, neighborsOnLeft: boolean, entries: T[], deliver: (group: T[]) => void): void {
    // A bound pair needs no posting state. This is also the interface
    // used when the forest has already selected both daughters.
    if (entries.length === 1) {
      const other = entries[0].sign;
      if (other && (neighborsOnLeft ? this.admits(other, sign) : this.admits(sign, other))) deliver(entries);
      return;
    }
    const terms = this.project(sign, !neighborsOnLeft);
    if (terms.every(term => term === null)) { deliver(entries); return; }
    const postings = neighborsOnLeft ? this.ends : this.starts;
    let posting = postings.get(entries);
    if (!posting) {
      posting = { through: 0, groups: [], root: new Map(), demand: terms, matches: [], generation: 0 };
      postings.set(entries, posting);
    } else if (!sameBinding(posting.demand, terms)) {
      this.reselect(posting, neighborsOnLeft, terms);
    }
    while (posting.through < entries.length) {
      const entry = entries[posting.through++], neighbor = entry.sign;
      if (!neighbor) continue;
      const binding = this.project(neighbor, neighborsOnLeft);
      const group = append(posting, binding, entry);
      if (!group) continue;
      if (posting.columns) indexGroup(posting.columns, this.relations, neighborsOnLeft, group);
      if (neighborsOnLeft ? this.compatible(binding, terms) : this.compatible(terms, binding))
        posting.matches.push(group);
    }
    if (!posting.matches.length) return;
    if (posting.matches.length === posting.groups.length) deliver(entries);
    else for (const group of posting.matches) deliver(group.entries);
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
