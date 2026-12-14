import type { HpsgSign } from "./signature";
import { JoinedCoverage, JoinedVector, SourceCursor, type SourceToken, type SourceVector, type PhaseList } from "./source-history";

/** The selected condition reads native meaning and actual source support.
 * Neither feature graphs nor materialized derivations belong to this equation. */
export type HpsgConditionInput = Pick<HpsgSign,
  "type" | "span" | "synsem" | "choiceClockStops" | "selectedScheduleDaughters" | "prohibitedAlternative"> & {
  readonly tokens: SourceVector<SourceToken>;
} & ({
  readonly coverage: SourceVector<number>;
  readonly consumedTokenIndices?: never;
} | {
  readonly coverage?: undefined;
  readonly consumedTokenIndices: number[];
});

export function conditionInputCoverage(input: HpsgConditionInput): SourceVector<number> {
  return input.coverage !== undefined ? input.coverage : input.consumedTokenIndices;
}

/** Observe an actual position without forcing this source or its prefixes. */
export function conditionInputToken(tokens: SourceVector<SourceToken>, index: number): SourceToken | undefined {
  if (Array.isArray(tokens)) return tokens[index];
  if (index < 0 || index >= tokens.length) return undefined;
  if (index === 0) return tokens.first;
  if (index === tokens.length - 1) return tokens.last;
  let source: PhaseList<SourceToken> = tokens;
  while (source instanceof JoinedVector) {
    if (index < source.left.length) source = source.left;
    else {
      index -= source.left.length;
      source = source.right;
    }
  }
  return source[index];
}

/** The opaque constituent must own every original token in its interval.
 * Joined coverage already proves the ordered case; ordinary signed support
 * retains the original set semantics, including repeated support indices. */
export function completeConditionInput(input: HpsgConditionInput): boolean {
  const coverage = conditionInputCoverage(input), { start, end } = input.span;
  if (coverage instanceof JoinedCoverage && coverage.ascending)
    return coverage.first === start && coverage.last + 1 === end && coverage.length === end - start;
  const consumed = new Set<number>(), cursor = new SourceCursor(coverage);
  for (let index = cursor.next(); index !== undefined; index = cursor.next()) consumed.add(index);
  if (consumed.size !== end - start) return false;
  for (let index = start; index < end; index++) if (!consumed.has(index)) return false;
  return true;
}
