import { AdviceForce, AdviceRelation } from "../types";
import type { HpsgSign } from "./signature";
import type { NativeUnificationSource } from "./unification-contracts";

type LexicalBoundaries = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** A separate coordination reading can leave the preceding argument open. */
export function soleSequenceLink(entries: LexicalBoundaries[number]): HpsgSign | undefined {
  if (entries?.length !== 1) return;
  const sign = entries[0].sign;
  if (sign?.type !== "connector-sign" || sign.synsem.cont.coordinationMarker) return;
  const links = sign.synsem.cont.instructionRelationMarkers;
  return links?.length === 1 && links[0].kind === AdviceRelation.Then ? sign : undefined;
}

/** A cut is closed if every lexical path crossing it is a longer
 * realization of its explicit Then, with a separate path ending
 * at that cut in the same row. Only the last closed cut is used. */
export function earlierSequenceLink(starts: LexicalBoundaries, tokens: HpsgSign["tokens"], before: number) {
  const candidates = new Map<number, HpsgSign>();
  const heads = new Map<number, boolean>();
  let last = 0;
  for (let cut = 1; cut < before; cut++) {
    const edge = soleSequenceLink(starts[cut]);
    if (!edge || edge.span.end > before || edge.synsem.cont.instructionRelationMarkers![0].implicit) continue;
    const boundary = edge.span.end;
    let actual = heads.get(boundary);
    if (actual === undefined) {
      const start = tokens[boundary]?.sourceStart;
      actual = !!starts[boundary]?.some(({ sign }) => sign?.synsem.valence.instructionActions?.some(a =>
        a.span.start === start && a.force === AdviceForce.Sequence && !a.polarity && !a.modality));
      heads.set(boundary, actual);
    }
    if (actual) {
      candidates.set(cut, edge);
      last = cut;
    }
  }
  if (!last) return;
  // Count the open interior of each span once. A matching shorter
  // realization releases exactly the occurrences ending with its edge.
  const changes = new Float64Array(last + 1), licensed = new Float64Array(last + 1);
  for (let i = 0; i < last; i++) {
    const row = starts[i];
    if (!row) continue;
    let longer: Map<number, number> | undefined;
    for (const { sign } of row) {
      if (!sign || sign.span.end <= i + 1) continue;
      const end = sign.span.end;
      changes[i + 1]++;
      if (end <= last) changes[end]--;
      if (!i || sign.type !== "connector-sign" || sign.synsem.cont.coordinationMarker) continue;
      const links = sign.synsem.cont.instructionRelationMarkers;
      if (links?.length !== 1 || links[0].implicit || links[0].kind !== AdviceRelation.Then) continue;
      longer ??= new Map();
      longer.set(end, (longer.get(end) ?? 0) + 1);
    }
    if (!longer) continue;
    const seen = new Set<number>();
    for (const { sign } of row) {
      if (!sign || seen.has(sign.span.end)) continue;
      const cut = sign.span.end, edge = candidates.get(cut);
      if (!edge || cut <= i) continue;
      seen.add(cut);
      licensed[cut] += longer.get(edge.span.end) ?? 0;
    }
  }
  let active = 0, cut = 0;
  for (let at = 1; at <= last; at++) {
    active += changes[at];
    if (active === licensed[at] && candidates.has(at)) cut = at;
  }
  if (!cut) return;
  let alternatives: Set<HpsgSign> | undefined;
  if (licensed[cut]) for (let i = 1; i < cut; i++) for (const { sign } of starts[i] ?? []) {
    if (sign && sign.span.end > cut) (alternatives ??= new Set()).add(sign);
  }
  return { cut, connector: candidates.get(cut)!, alternatives };
}

/** Join a certified source dependency once at the complete prefix.
 * Callers prove the actual lexical delimiter and owners with native
 * features. A missing closed result or external selection reopens the
 * chart, which continues to own all materialization and ranking. */
export function signedDependencyPrefixDomain<T extends HpsgSign | NativeUnificationSource>(marker: HpsgSign,
  ownsSource: (prefix: T) => boolean, ownsProduct: (prefix: T) => boolean,
  alternatives?: ReadonlySet<HpsgSign>) {
  const cut = marker.span.start, body = marker.span.end;
  const localSpan = (start: number, end: number) => end <= (alternatives ? body : cut) || start >= body;
  // Competing realizations may mark either daughter. Keep the full
  // competition through the shared endpoint, including a prefix with
  // the linker already attached. On the right, each realization still
  // opens only at its own lexical boundary.
  let positions: Set<number> | undefined;
  if (alternatives) for (const edge of alternatives) (positions ??= new Set()).add(edge.span.start);
  const begins = (at: number) => at === cut || !!positions?.has(at);
  return {
    begins,
    admits(start: number, end: number) {
      return localSpan(start, end) || start === 0 || begins(start);
    },
    admitsDaughters(left: T, right: T) {
      const start = left.span.start, split = left.span.end, end = right.span.end;
      if (localSpan(start, end)) return true;
      // A native leaf retains the actual lexical Sign. A constructed
      // Action coordinate cannot become a different marker witness.
      const signed = "synsem" in left ? left as HpsgSign : left.nativeSign;
      if (start !== 0) return signed === marker || !!signed && !!alternatives?.has(signed);
      if (split === body || begins(split)) return ownsSource(left);
      // An already composed prefix can attach subsequent local
      // dependents without reconstructing all interior boundary spans.
      return split > body && ownsProduct(left);
    },
    unrestricted: localSpan,
    owns: ownsProduct,
  };
}

/** For a complete-root request whose separately signed ports cannot be
 * discharged together, declare the native selected identity and a
 * monotone rejection witness. Admission is provisional: only complete
 * coverage certifies the result, otherwise the normal agenda rewinds. */
export function closedOwnerIncidence<T, A, O extends object>(
  owners: ReadonlySet<O>, origin: (value: A) => O,
  selected: (source: T) => O | undefined,
  incompatibleSelected: (source: T) => boolean
) {
  return {
    admits(source: T | undefined, values: readonly A[] | undefined) {
      const chosen = source && selected(source);
      if (source && chosen && owners.has(chosen) && incompatibleSelected(source)) return false;
      if (!values || values.length < 2) return true;
      let prior: O | undefined;
      for (const value of values) {
        const owner = origin(value);
        if (!owners.has(owner) || owner === prior) continue;
        if (prior) return false;
        prior = owner;
      }
      return true;
    },
    covers(sources: readonly T[]) {
      const covered = new Set<O>();
      for (const source of sources) {
        const chosen = selected(source);
        if (chosen && owners.has(chosen) && !incompatibleSelected(source)) covered.add(chosen);
      }
      return covered.size === owners.size;
    }
  };
}

/** A prefix-anchored consumer can compose each pair of closed ports
 * from its real prefix. Build an O(1) necessary exterior-span test
 * from nonoverlapping closed source intervals. If intervals compete
 * or have unknown coverage, leave the ordinary agenda unrestricted. */
export function signedPrefixSpanFrontier(
  limit: number, prefixEnd: number, observedStart: number,
  ports: readonly { start: number; end: number }[]
) {
  if (!ports.length) return undefined;
  const source = new Int32Array(limit + 1);
  for (const { start, end } of ports) {
    if (start < 0 || end <= start || end > limit || source[start]) return undefined;
    source[start] = end;
  }
  const nextTwo = new Int32Array(limit + 1);
  let first = limit + 1, second = limit + 1, nextStart = limit + 1;
  for (let at = limit; at >= 0; at--) {
    const end = source[at];
    if (end) {
      // Only disjoint incidences can represent independently closed
      // owners. Reject the projection, not a grammatical alternative.
      if (nextStart < end) return undefined;
      second = first;
      first = end;
      nextStart = at;
    }
    nextTwo[at] = second;
  }
  return (start: number, end: number) => start <= prefixEnd || start >= observedStart || nextTwo[start] > end;
}

/** A scope-introducing edge can mark its still-local right product.
 * Keep both the body and its marked form reachable inside that branch;
 * neither can cross the next actual scope introduction on its own. */
export function signedBranchScopeFrontier(
  boundaries: readonly { start: number; end: number }[], terminal: number
) {
  if (!boundaries.length) return undefined;
  const anchored = new Map<number, number>();
  for (let i = 0; i < boundaries.length; i++) {
    const edge = boundaries[i], stop = boundaries[i + 1]?.start ?? terminal;
    if (edge.start < 0 || edge.start >= edge.end || edge.end >= stop) return undefined;
    anchored.set(edge.start, stop);
    anchored.set(edge.end, stop);
  }
  return (start: number, end: number) => {
    const stop = anchored.get(start);
    return stop !== undefined && end <= stop;
  };
}

interface ScopeAlias {
  groupId: string;
  branchId: string;
  nested?: ScopeAlias;
}

/** An authored OR can connect two nested members of the same outer
 * branch. Their actual local alternatives, not just outer aliases,
 * must witness the relation. */
export function sharesDisjointScope(left: ScopeAlias, right: ScopeAlias): boolean {
  for (let a: ScopeAlias | undefined = left; a; a = a.nested)
    for (let b: ScopeAlias | undefined = right; b; b = b.nested)
      if (a.groupId === b.groupId && a.branchId !== b.branchId) return true;
  return false;
}
