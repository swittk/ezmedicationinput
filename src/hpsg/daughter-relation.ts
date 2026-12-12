import type { HpsgDaughterRelation, HpsgSign } from "./signature";

type Term = object | number;
interface Posting<T> {
  through: number;
  groups: Map<Term | null, T[]>;
  demand: Term;
  matches: T[][];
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

  rewind(): void {
    // Reinstated entries may have been tombstones when a group was built.
    // Immutable daughter projections themselves survive the rewind.
    for (const projection of this.projections) {
      projection.starts = new WeakMap();
      projection.ends = new WeakMap();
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
        posting = { through: 0, groups: new Map(), demand: term, matches: [] };
        postings.set(entries, posting);
      } else if (posting.demand !== term) {
        posting.demand = term;
        posting.matches.length = 0;
        for (const [key, group] of posting.groups) {
          if (key === null || (neighborsOnLeft ? relation.admits(key, term) : relation.admits(term, key)))
            posting.matches.push(group);
        }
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
