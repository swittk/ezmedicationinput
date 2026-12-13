import type { HpsgSign } from "./signature";
import { RetainedDependencies, type RetainedDemand } from "./retained-dependencies";

export interface DaughterFactors {
  readonly scope?: { key: object; admits(start: number, end: number): boolean };
  /** Interior cuts through an indivisible signed argument. */
  readonly lexical?: readonly (object | undefined)[];
  /** An obligation depends on which side the sign occupies. */
  project(sign: HpsgSign): { readonly left?: object; readonly right?: object } | undefined;
}

interface Posting<T> {
  through: number;
  groups: Map<object | undefined, T[]>;
}

interface Window<T, R> {
  fixed: T;
  relation: R;
  onLeft: boolean;
  posting: T[];
  limit: number;
}

type Block<T, R> = RetainedDemand<Window<T, R>[]>;

/** Apply signed incidence to the existing typed posting, before visiting
 * individual partners. A dependency is shared by its projection pair across
 * both directions, all turns and all applicable rules. */
export class DaughterDemand<T extends { readonly sign?: HpsgSign }, R> {
  private readonly starts = new WeakMap<T[], Posting<T>>();
  private readonly ends = new WeakMap<T[], Posting<T>>();
  private readonly single = new Map<object, Block<T, R>>();
  private readonly joint = new Map<object, Map<object, Block<T, R>>>();
  private readonly ready = new Set<Block<T, R>>();
  private readonly dependencies = new RetainedDependencies<Window<T, R>[]>(
    h => this.ready.add(h), h => this.ready.delete(h)
  );

  constructor(private readonly factors: DaughterFactors) {}

  private block(a: object | undefined, b: object | undefined): Block<T, R> | undefined {
    if (!a && !b) return;
    if (!a || !b || a === b) {
      const key = a ?? b!;
      let handle = this.single.get(key);
      if (!handle) this.single.set(key, handle = this.dependencies.retain([], [key]));
      return handle;
    }
    let row = this.joint.get(a);
    if (!row) this.joint.set(a, row = new Map());
    let handle = row.get(b);
    if (!handle) row.set(b, handle = this.dependencies.retain([], [a, b]));
    return handle;
  }

  select(fixed: T, sign: HpsgSign, relation: R, onLeft: boolean, entries: T[], deliver: (group: T[]) => void): void {
    const fixedTerms = this.factors.project(sign);
    const key = onLeft ? fixedTerms?.right : fixedTerms?.left;
    const postings = onLeft ? this.ends : this.starts;
    let posting = postings.get(entries);
    if (!posting) postings.set(entries, posting = { through: 0, groups: new Map() });
    while (posting.through < entries.length) {
      const entry = entries[posting.through++], other = entry.sign;
      if (!other) continue;
      const terms = this.factors.project(other);
      const term = onLeft ? terms?.left : terms?.right;
      const group = posting.groups.get(term);
      if (group) group.push(entry);
      else posting.groups.set(term, [entry]);
    }
    for (const [term, group] of posting.groups) {
      const block = onLeft ? this.block(term, key) : this.block(key, term);
      if (!block || block.live) deliver(group);
      else block.payload.push({ fixed, relation, onLeft, posting: group, limit: group.length });
    }
  }

  private readonly leaves = new Set<Block<T, R>>();

  /** The staged grammar consumes the same lexical operands. A leaf
   * cutting a signed argument needs the same support as an adjacent
   * daughter, even if it has no adjacent partner yet. */
  defer(signs: readonly HpsgSign[], prior?: ReadonlySet<HpsgSign>) {
    const lexical = this.factors.lexical;
    if (!lexical?.length) return prior;
    let deferred: Set<HpsgSign> | undefined;
    for (const sign of signs) {
      const block = this.block(lexical[sign.span.start], lexical[sign.span.end]);
      if (!block || block.live) continue;
      this.leaves.add(block);
      (deferred ??= new Set(prior)).add(sign);
    }
    return deferred ?? prior;
  }

  /** Keep a staged span under the same signed obligation as the live
   * postings. An unmet witness reopens both in the next selection. */
  stagedScope() {
    const scope = this.factors.scope;
    if (!scope) return;
    const block = this.block(scope.key, undefined)!;
    if (block.live) return;
    this.leaves.add(block);
    return scope.admits;
  }

  support(key: object, witness: object): void {
    this.dependencies.support(key, witness);
  }

  withdraw(key: object, witness: object): void {
    this.dependencies.withdraw(key, witness);
  }

  drain(visit: (fixed: T, relation: R, onLeft: boolean, entries: T[], limit: number) => void): boolean {
    let admitted = false;
    for (const handle of this.ready) {
      if (this.leaves.delete(handle)) admitted = true;
      this.ready.delete(handle);
      const pending = handle.payload;
      for (let i = 0; i < pending.length; i++) {
        const w = pending[i];
        visit(w.fixed, w.relation, w.onLeft, w.posting, w.limit);
      }
      pending.length = 0;
    }
    return admitted;
  }
}
