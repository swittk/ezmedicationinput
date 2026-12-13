import type { HpsgDaughterRelation, HpsgSign } from "./signature";

type Term = object | number;

export function overlapKeys(term: Term, _left: boolean, emit: (key: Term) => void): void {
  let bits = term as number;
  while (bits) {
    emit(bits & -bits);
    bits &= bits - 1;
  }
}

interface Group<T> {
  term: Term | null;
  entries: T[];
  order: number;
  seen: number;
}
interface Posting<T> {
  through: number;
  groups: Map<Term | null, T[]>;
  demand: Term;
  matches: T[][];
  index?: Map<Term | null, Group<T>[]>;
  generation: number;
}

function indexGroup<T>(posting: Posting<T>, relation: HpsgDaughterRelation, left: boolean,
  term: Term | null, entries: T[], order: number) {
  const group: Group<T> = { term, entries, order, seen: 0 };
  function add(key: Term | null) {
    const rows = posting.index!.get(key);
    if (!rows) posting.index!.set(key, [group]);
    else if (rows[rows.length - 1] !== group) rows.push(group);
  }
  if (term === null) add(null);
  else relation.keys!(term, left, add);
}

/** A single demand uses append order directly. When bindings alternate,
 * index each distinct term once per posting. Store only incidence lists
 * and the current answer, never every pair of source identities. */
function reselect<T>(posting: Posting<T>, relation: HpsgDaughterRelation, onLeft: boolean, term: Term) {
  const matches = posting.matches;
  matches.length = 0;
  posting.demand = term;
  if (!relation.keys || posting.groups.size <= 1) {
    for (const [key, entries] of posting.groups)
      if (key === null || (onLeft ? relation.admits(key, term) : relation.admits(term, key))) matches.push(entries);
    return;
  }
  if (!posting.index) {
    posting.index = new Map();
    let order = 0;
    for (const [key, entries] of posting.groups) indexGroup(posting, relation, onLeft, key, entries, order++);
  }
  const found: Group<T>[] = [], generation = ++posting.generation;
  function visit(key: Term | null) {
    const groups = posting.index!.get(key);
    if (!groups) return;
    for (const group of groups) {
      if (group.seen === generation) continue;
      group.seen = generation;
      const k = group.term;
      if (k === null || (onLeft ? relation.admits(k, term) : relation.admits(term, k))) found.push(group);
    }
  }
  visit(null);
  relation.keys(term, !onLeft, visit);
  // Union keys can intersect. Preserve first occurrence for agenda ties.
  if (found.length > 1) found.sort((a, b) => a.order - b.order);
  for (const group of found) matches.push(group.entries);
}

interface Projection<T> {
  relation: HpsgDaughterRelation;
  left: WeakMap<HpsgSign, Term | null>;
  right: WeakMap<HpsgSign, Term | null>;
  starts: WeakMap<T[], Posting<T>>;
  ends: WeakMap<T[], Posting<T>>;
}

/** Refine an append-only posting by actual daughter terms. Distinct
 * constraints partition only surviving rows. No concrete pair table is
 * stored. Each emitted group retains agenda order and entry identity. */
export class DaughterRelationIndex<T extends { readonly sign?: HpsgSign }> {
  private readonly projections: Projection<T>[] = [];

  constructor(relations: HpsgDaughterRelation | readonly HpsgDaughterRelation[]) {
    for (const relation of "admits" in relations ? [relations] : relations) {
      const left = new WeakMap<HpsgSign, Term | null>();
      this.projections.push({ relation, left, right: relation.left === relation.right ? left : new WeakMap(),
        starts: new WeakMap(), ends: new WeakMap() });
    }
  }

  select(sign: HpsgSign, neighborsOnLeft: boolean, entries: T[], deliver: (group: T[]) => void,
    first = 0): void {
    for (let i = first; i < this.projections.length; i++) {
      const p = this.projections[i], relation = p.relation;
      const current = neighborsOnLeft ? p.right : p.left;
      let term = current.get(sign);
      if (term === undefined) {
        term = (neighborsOnLeft ? relation.right(sign) : relation.left(sign)) ?? null;
        current.set(sign, term);
      }
      if (term === null) continue;
      const postings = neighborsOnLeft ? p.ends : p.starts;
      let posting = postings.get(entries);
      // Keep only the active demand on this posting. A new binding
      // reselects groups, never concrete partners. Repeated demands see
      // appended members through the same live arrays.
      if (!posting) {
        posting = { through: 0, groups: new Map(), demand: term, matches: [], generation: 0 };
        postings.set(entries, posting);
      } else if (posting.demand !== term) {
        reselect(posting, relation, neighborsOnLeft, term);
      }
      const neighbors = neighborsOnLeft ? p.left : p.right;
      while (posting.through < entries.length) {
        const entry = entries[posting.through++], neighbor = entry.sign;
        if (!neighbor) continue;
        let key = neighbors.get(neighbor);
        if (key === undefined) {
          key = (neighborsOnLeft ? relation.left(neighbor) : relation.right(neighbor)) ?? null;
          neighbors.set(neighbor, key);
        }
        const group = posting.groups.get(key);
        if (group) group.push(entry);
        else {
          const fresh = [entry];
          posting.groups.set(key, fresh);
          if (posting.index) indexGroup(posting, relation, neighborsOnLeft, key, fresh, posting.groups.size - 1);
          if (key === null || (neighborsOnLeft ? relation.admits(key, term) : relation.admits(term, key)))
            posting.matches.push(fresh);
        }
      }
      if (!posting.matches.length) return;
      // If this axis made no distinction, the next axis can use the
      // existing ordered posting without fragmenting its cursor.
      if (posting.matches.length === posting.groups.size) continue;
      for (const group of posting.matches) {
        if (i + 1 === this.projections.length) deliver(group);
        else this.select(sign, neighborsOnLeft, group, deliver, i + 1);
      }
      return;
    }
    deliver(entries);
  }
}
