import type { HpsgSign } from "./signature";

export interface ClosedNativeScope {
  start: number;
  end: number;
  link?: HpsgSign;
}

type NativeInventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** Each operand already has its own closed lexical or local proof.
 * Reduce consecutive intervals of equal width before extending them.
 * A source member appears in at most one pair at each level. Every
 * actual edge and its marker are still selected by the native rule.
 * The caller transfers its temporary array to this reduction. */
export function joinIndependentOperands(
  operands: HpsgSign[],
  attach: (left: HpsgSign, firstRight: number, right: HpsgSign) => HpsgSign | undefined
): HpsgSign | undefined {
  for (let width = 1; width < operands.length; width *= 2) {
    for (let i = 0; i + width < operands.length; i += 2 * width) {
      const j = i + width;
      const merged = attach(operands[i], j, operands[j]);
      if (!merged) return;
      operands[i] = merged;
    }
  }
  return operands[0];
}

/** Fold independently certified local maxima through the actual native
 * linker. The grammar supplies the interface test; this code knows no
 * constructions, lexical identities, or presentation formats. An
 * unresolved local rank or a failed native join returns to the chart. */
export function completeClosedNativeProduct<T extends ClosedNativeScope>(
  scopes: readonly T[], inventory: NativeInventory,
  compatible: (sign: HpsgSign, scope: T, terminal: boolean) => boolean,
  unique: (choices: HpsgSign[]) => HpsgSign | undefined,
  link: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined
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
        const tail = link(preceding, sign);
        if (!tail) continue;
        terminalTails.set(sign, tail);
      }
      choices.push(sign);
    }
    const best = unique(choices);
    if (!best) return;
    winners.push(best);
  }
  return joinIndependentOperands(winners, (left, j, right) => {
    const marker = scopes[j - 1].link;
    if (!marker) return;
    const marked = j === scopes.length - 1 ? terminalTails.get(right) : link(marker, right);
    return marked && link(left, marked);
  });
}
