import type { HpsgSign } from "./signature";

/** Join a certified source dependency once at the complete prefix.
 * Callers prove the actual lexical delimiter and owners with native
 * features. A missing closed result or external selection reopens the
 * chart, which continues to own all materialization and ranking. */
export function signedDependencyPrefixDomain(marker: HpsgSign,
  ownsSource: (prefix: HpsgSign) => boolean, ownsProduct: (prefix: HpsgSign) => boolean) {
  const cut = marker.span.start, body = marker.span.end;
  const localSpan = (start: number, end: number) => end <= cut || start >= body;
  return {
    admits(start: number, end: number) {
      return localSpan(start, end) || start === cut || start === 0;
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      const start = left.span.start, split = left.span.end, end = right.span.end;
      if (localSpan(start, end)) return true;
      if (start === cut) return left === marker;
      if (start !== 0) return false;
      if (split === cut || split === body) return ownsSource(left);
      // An already composed prefix can attach subsequent local
      // dependents without reconstructing all interior boundary spans.
      return split > body && ownsProduct(left);
    },
    unrestricted: localSpan,
    owns: ownsProduct,
  };
}
