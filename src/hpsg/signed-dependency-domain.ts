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
