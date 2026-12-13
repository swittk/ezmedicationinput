import { compileDaughterPlan, daughterAlternatives, DaughterRelationIndex } from "./daughter-relation";
import type { HpsgPhraseRule, HpsgSign } from "./signature";

type Row = readonly { readonly sign?: HpsgSign }[];
interface Operand {
  readonly ordinal: number;
  readonly sign: HpsgSign;
}

/** A direct grammar proof with one left operand and a stable local row.
 * Keep this index within that synchronous proof. A later proof, including
 * one on replaced chart entries, must bind the actual row again.
 * A known dependency with two named signs does not need a row lookup. */
export function orderedRightOperands<C>(rule: HpsgPhraseRule<C>, context: C) {
  if (rule.admission !== "join" || rule.left || rule.right || rule.acrossUnparsed)
    throw new TypeError("Expected a local join on actual daughters: " + rule.id);
  // The chart preselects singleton keys when it builds lexical rows.
  // Here the row is supplied directly, so include those keys as well.
  const keys = rule.daughterKeys;
  const plan = compileDaughterPlan(rule, context, undefined, keys && daughterAlternatives(keys));
  const lookup = new DaughterRelationIndex<Operand>(plan);
  const postings = new WeakMap<Row, Operand[]>();
  return (left: HpsgSign, row: Row | undefined): readonly Operand[] => {
    if (!row?.length) return [];
    let entries = postings.get(row);
    if (!entries) {
      entries = [];
      for (let ordinal = 0; ordinal < row.length; ordinal++) {
        const sign = row[ordinal].sign;
        if (sign) entries.push({ ordinal, sign });
      }
      postings.set(row, entries);
    }
    if (!entries.length) return [];
    // Different binding groups can interleave in the original row. Keep
    // every original occurrence, even when signs or bindings are equal.
    let first: Operand[] | undefined;
    let merged: Operand[] | undefined;
    lookup.select(left, false, entries, group => {
      if (!first) first = group;
      else {
        merged ??= first.slice();
        for (const entry of group) merged.push(entry);
      }
    });
    return merged ? merged.sort((a, b) => a.ordinal - b.ordinal) : first ?? [];
  };
}
