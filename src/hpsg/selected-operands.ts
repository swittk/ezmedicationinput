import { compileDaughterPlan, daughterAlternatives, DaughterRelationIndex } from "./daughter-relation";
import type { HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign } from "./signature";

type Row = readonly { readonly sign?: HpsgSign; readonly open?: boolean }[];
interface Operand {
  readonly ordinal: number;
  count: number;
  open: boolean;
  readonly sign: HpsgSign;
}

/** A direct grammar proof with one left operand and a stable local row.
 * Keep this index within that synchronous proof. A later proof, including
 * one on replaced chart entries, must bind the actual row again.
 * A known dependency with two named signs does not need a row lookup. */
export function orderedRightOperands<C>(rule: HpsgPhraseRule<C>, context: C,
  observe: "ordinal" | "port") {
  if (observe !== "ordinal" && observe !== "port")
    throw new TypeError("Missing daughter observation for " + rule.id);
  if (rule.admission !== "join" || rule.left || rule.right || rule.acrossUnparsed)
    throw new TypeError("Expected a local join on actual daughters: " + rule.id);
  // The chart preselects singleton keys when it builds lexical rows.
  // Here the row is supplied directly, so include those keys as well.
  const keys = rule.daughterKeys;
  const plan = compileDaughterPlan(rule, context, undefined, keys && daughterAlternatives(keys));
  // The occurrence query returns the nominated lexical ordinals themselves,
  // including repeated signs. Grammar consumers request a semantic port and
  // its support summary instead of iterating those ordinals as partners.
  const lookup = new DaughterRelationIndex<Operand>(plan, observe);
  const axes = [new WeakMap<Row, Operand[]>(), new WeakMap<Row, Operand[]>()];
  function representatives(row: Row | undefined, left: boolean): Operand[] {
    const postings = axes[left ? 0 : 1];
    if (!row?.length) return [];
    let entries = postings.get(row);
    if (!entries) {
      entries = [];
      for (let ordinal = 0; ordinal < row.length; ordinal++) {
        const sign = row[ordinal].sign;
        if (!sign) continue;
        const entry: Operand = { ordinal, sign, count: 1, open: !!row[ordinal].open };
        if (observe === "port") {
          const factor = lookup.factor(entry, left, row);
          const first = factor.current()!;
          if (first !== entry) {
            first.count++;
            first.open ||= entry.open;
            continue;
          }
        }
        entries.push(entry);
      }
      postings.set(row, entries);
    }
    return entries;
  }
  function select(fixed: HpsgSign, row: Row | undefined, onLeft = false): readonly Operand[] {
    const entries = representatives(row, onLeft);
    if (!entries.length) return [];
    // Distinct bindings can interleave. First support determines order.
    let first: Operand[] | undefined;
    let merged: Operand[] | undefined;
    lookup.select(fixed, onLeft, entries, group => {
      if (!first) first = group;
      else {
        merged ??= first.slice();
        for (const entry of group) merged.push(entry);
      }
    });
    return merged ? merged.sort((a, b) => a.ordinal - b.ordinal) : first ?? [];
  }
  // Named pairs and indexed rows use the very same grammar equations.
  // The rule still sees its actual witnesses and any live clause guards.
  function combine(left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance) {
    return lookup.combine(left, right, acceptMother);
  }
  return Object.assign(select, {
    representatives, combine,
    left: (sign: HpsgSign) => lookup.port(sign, true),
    right: (sign: HpsgSign) => lookup.port(sign, false)
  });
}

/** A position whose next relation is still open has to agree in all
 * observable roles. Keep its first support in the supplied source row. */
export function sharedDaughterViews(row: readonly HpsgSign[], roles: readonly [(sign: HpsgSign) => object, ...((sign: HpsgSign) => object)[]]) {
  if (row.length < 2) return row;
  interface State extends Map<object, State> {}
  const root: State = new Map(), result: HpsgSign[] = [];
  for (const sign of row) {
    let state = root;
    for (let i = 0; i < roles.length; i++) {
      const port = roles[i](sign);
      let next = state.get(port);
      if (!next) {
        state.set(port, next = new Map());
        if (i + 1 === roles.length) result.push(sign);
      }
      state = next;
    }
  }
  return result;
}
