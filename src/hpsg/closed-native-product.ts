import { nativeCombinationStrategies } from "./native-combination-registry";
import type { HpsgSign } from "./signature";

export interface ClosedNativeScope {
  start: number;
  end: number;
  link?: HpsgSign;
}

type NativeInventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

// Emit two adjacent intervals and their union once per internal edge.
// The right interval always starts with the member after its own marker.
export function orderedIntervals(count: number,
  visit: (first: number, split: number, end: number) => boolean
): boolean {
  return nativeCombinationStrategies.independentIntervalFold.run(count, visit);
}

/** Each operand already has its own closed lexical or local proof.
 * Reduce consecutive intervals of equal width before extending them.
 * A source member appears in at most one pair at each level. Every
 * actual edge and its marker are still selected by the native rule.
 * The caller transfers its temporary array to this reduction. */
export function joinIndependentOperands(
  operands: HpsgSign[],
  attach: (left: HpsgSign, firstRight: number, right: HpsgSign) => HpsgSign | undefined
): HpsgSign | undefined {
  const complete = orderedIntervals(operands.length, (i, j) => {
    const merged = attach(operands[i], j, operands[j]);
    if (!merged) return false;
    operands[i] = merged;
    return true;
  });
  return complete ? operands[0] : undefined;
}

/** Fold independently certified local maxima through the actual native
 * linker. The grammar supplies the interface test; this code knows no
 * constructions, lexical identities, or presentation formats. An
 * unresolved local rank or a failed native join returns to the chart. */
export function completeClosedNativeProduct<T extends ClosedNativeScope>(
  scopes: readonly T[], inventory: NativeInventory,
  compatible: (sign: HpsgSign, scope: T, terminal: boolean) => boolean,
  unique: (choices: HpsgSign[]) => HpsgSign | undefined,
  link: (left: HpsgSign, right: HpsgSign, previous?: HpsgSign) => HpsgSign | undefined,
  reduce: typeof joinIndependentOperands = joinIndependentOperands
): HpsgSign | undefined {
  if (scopes.length < 2) return;
  const winners: HpsgSign[] = [];
  const terminalTails = new Map<HpsgSign, HpsgSign>();
  for (let i = 0; i < scopes.length; i++) {
    const scope = scopes[i], terminal = i === scopes.length - 1;
    const choices: HpsgSign[] = [];
    const preceding = i ? scopes[i - 1].link : undefined;
    for (const { sign } of inventory[scope.start] ?? []) {
      if (!sign || sign.span.end !== scope.end || sign.consumedTokenIndices.length !== scope.end - scope.start ||
          !compatible(sign, scope, terminal)) continue;
      if (terminal && preceding) {
        // This terminal is the actual rightmost marked operand once
        // its local reading wins. Preserve that deduction for the fold.
        const tail = link(preceding, sign, winners[i - 1]);
        if (!tail) continue;
        terminalTails.set(sign, tail);
      }
      choices.push(sign);
    }
    const best = unique(choices);
    if (!best) return;
    winners.push(best);
  }
  return reduce(winners, (left, j, right) => {
    const marker = scopes[j - 1].link;
    if (!marker) return;
    // Normalizing the selected local operand can resolve its own
    // dependencies. A cached terminal belongs only to that exact Sign.
    const marked = terminalTails.get(right) ?? link(marker, right);
    return marked && link(left, marked);
  });
}


/** Close each actual linked scope before combining independent operands.
 * Equal adjacent link kinds compose in balanced order. Different link
 * kinds keep their original left association within the scope. */
export function joinLinkedOperands(operands: HpsgSign[],
  scopedKind: (after: number) => string | undefined,
  attach: (left: HpsgSign, firstRight: number, right: HpsgSign) => HpsgSign | undefined): HpsgSign | undefined {
  const groups: HpsgSign[] = [], offsets: number[] = [];
  let first = 0, firstKind: string | undefined, mixed = false;
  for (let i = 0; i < operands.length; i++) {
    const kind = i + 1 < operands.length ? scopedKind(i) : undefined;
    if (kind !== undefined) {
      if (i === first) firstKind = kind;
      else if (kind !== firstKind) mixed = true;
      continue;
    }
    let group: HpsgSign | undefined = operands[first];
    if (i !== first) {
      if (mixed) {
        for (let j = first + 1; group && j <= i; j++) group = attach(group, j, operands[j]);
      } else {
        group = joinIndependentOperands(operands.slice(first, i + 1), (a, j, b) => attach(a, first + j, b));
      }
    }
    if (!group) return;
    groups.push(group);
    offsets.push(first);
    first = i + 1;
    mixed = false;
  }
  return joinIndependentOperands(groups, (a, j, b) => attach(a, offsets[j], b));
}
