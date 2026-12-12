import type { HpsgSign } from "./signature";

/** Join a certified source dependency once at the complete prefix.
 * Callers prove the actual lexical delimiter and owners with native
 * features. A missing closed result or external selection reopens the
 * chart, which continues to own all materialization and ranking. */
export function signedDependencyPrefixDomain(marker: HpsgSign,
  ownsSource: (prefix: HpsgSign) => boolean, ownsProduct: (prefix: HpsgSign) => boolean,
  alternatives?: readonly HpsgSign[]) {
  const cut = marker.span.start, body = marker.span.end;
  const localSpan = (start: number, end: number) => end <= (alternatives ? body : cut) || start >= body;
  // Competing realizations may mark either daughter. Keep the full
  // competition through the shared endpoint, including a prefix with
  // the linker already attached. On the right, each realization still
  // opens only at its own lexical boundary.
  function begins(at: number): boolean {
    if (at === cut) return true;
    if (alternatives) for (const edge of alternatives) if (edge.span.start === at) return true;
    return false;
  }
  return {
    admits(start: number, end: number) {
      return localSpan(start, end) || start === 0 || begins(start);
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      const start = left.span.start, split = left.span.end, end = right.span.end;
      if (localSpan(start, end)) return true;
      if (start !== 0) return left === marker || !!alternatives && alternatives.indexOf(left) >= 0;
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
