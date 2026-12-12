import type { HpsgSign } from "./signature";

export interface ClosedNativeScope {
  start: number;
  end: number;
  link?: HpsgSign;
}

type NativeInventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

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
  for (let i = 0; i < scopes.length; i++) {
    const scope = scopes[i], terminal = i === scopes.length - 1;
    const choices: HpsgSign[] = [];
    const preceding = i ? scopes[i - 1].link : undefined;
    for (const { sign } of inventory[scope.start] ?? []) {
      if (!sign || sign.span.end !== scope.end || sign.consumedTokenIndices.length !== scope.end - scope.start ||
          !compatible(sign, scope, terminal) || terminal && preceding && !link(preceding, sign)) continue;
      choices.push(sign);
    }
    const best = unique(choices);
    if (!best) return;
    winners.push(best);
  }
  let root = winners[winners.length - 1];
  for (let i = winners.length - 2; i >= 0; i--) {
    const marker = scopes[i].link;
    const marked = marker && link(marker, root);
    const joined = marked && link(winners[i], marked);
    if (!joined) return;
    root = joined;
  }
  return root;
}
