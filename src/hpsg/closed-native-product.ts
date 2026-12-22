import { equalStructuredValues } from "../stable-structure";
import { nativeCombinationStrategies } from "./native-combination-registry";
import { NativePacking } from "./native-relation-admission";
import { equalFeatureGraphs } from "./type-system";
import { registeredNativeDaughter } from "./daughter-relation";
import type { HpsgPhraseRule, HpsgSign } from "./signature";

const selectedLocalProducts = new WeakSet<object>();
const localProductSource: unique symbol = Symbol("original local product");

/** One complete original adjacent operation, not another recognition of
 * its grammatical roles. Its exact evaluated daughter pair remains part
 * of the receipt; a consumer may observe the resulting Sign or coverage. */
export interface RegisteredLocalProduct {
  readonly [localProductSource]: true;
  readonly operation: string;
  readonly left: HpsgSign;
  readonly right: HpsgSign;
  readonly result: HpsgSign;
}

export function registeredLocalProduct<C extends object>(rule: HpsgPhraseRule<C>, context: C,
  left: HpsgSign, right: HpsgSign): RegisteredLocalProduct | undefined {
  if (left.span.end !== right.span.start) return;
  const result = registeredNativeDaughter(rule, context, left, right);
  if (!result || result.warnings?.length || result.span.start !== left.span.start || result.span.end !== right.span.end ||
      result.tokens.length !== result.span.end - result.span.start ||
      result.consumedTokenIndices.length !== result.tokens.length) return;
  let at = 0;
  for (const daughter of [left, right]) for (const source of daughter.tokens) {
    if (result.tokens[at] !== source || result.consumedTokenIndices[at] !== source.index ||
        source.index !== left.span.start + at) return;
    at++;
  }
  if (at !== result.tokens.length) return;
  const receipt = Object.freeze({ [localProductSource]: true as const, operation: rule.id, left, right, result });
  selectedLocalProducts.add(receipt);
  return receipt;
}

/** Lexical coverage is an observation of this exact product, never
 * another opportunity to infer whether the same daughter was admitted. */
export function coverRegisteredLocalProduct(product: RegisteredLocalProduct, coverage: Uint8Array): void {
  if (!selectedLocalProducts.has(product)) return;
  for (const token of product.result.consumedTokenIndices) coverage[token] = 1;
}

export interface ClosedNativeScope {
  start: number;
  end: number;
  link?: HpsgSign;
  /** Already materialized original local grammar deduction, when available. */
  proof?: HpsgSign;
}

type NativeInventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

type LocalProduct = {
  localOperandSpans: readonly ClosedNativeScope[];
  admits(start: number, end: number): boolean;
  unrestricted(start: number, end: number): boolean;
  owns(sign: HpsgSign): boolean;
  completeProduct(inventory: NativeInventory, unique: (readings: HpsgSign[]) => HpsgSign | undefined): HpsgSign | undefined;
};

/** A certified product can be a daughter of another product. Read its actual
 * operands once and present its native result to the parent. An unavailable
 * or ambiguous daughter never licenses an early result. */
export function factorNativeOperands(scopes: readonly ClosedNativeScope[],
  inspect: (scope: ClosedNativeScope) => LocalProduct | undefined) {
  let products: Map<number, LocalProduct> | undefined;
  for (const scope of scopes) {
    const child = inspect(scope);
    if (child) (products ??= new Map()).set(scope.start, child);
  }
  if (!products) return;
  const children = products, owners: (LocalProduct | undefined)[] = [], spans: ClosedNativeScope[] = [];
  for (const scope of scopes) {
    const child = children.get(scope.start);
    if (!child) { spans.push(scope); continue; }
    for (const member of child.localOperandSpans) spans.push(member);
    for (let i = scope.start; i < scope.end; i++) owners[i] = child;
  }
  return { spans, admits: (start: number, end: number) => owners[start]?.admits(start, end) !== false,
    unrestricted: (start: number, end: number) => owners[start]?.unrestricted(start, end) !== false,
    collect(inventory: NativeInventory, unique: (readings: HpsgSign[]) => HpsgSign | undefined) {
      const rows = inventory.slice();
      for (const [start, child] of children) {
        const sign = child.completeProduct(inventory, unique);
        if (!sign || !child.owns(sign)) return;
        rows[start] = [...(inventory[start] ?? []), { sign }];
      }
      return rows;
    }
  };
}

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
  reduce: typeof joinIndependentOperands = joinIndependentOperands,
  alternatives?: {
    accepts(choices: HpsgSign[]): boolean;
    /** Classifies an adjacent dependency from both actual local operands. */
    readonly dependency?: (after: number, left: HpsgSign, right: HpsgSign) => string | undefined;
    publish(roots: HpsgSign[]): void;
  }
): HpsgSign | undefined {
  if (scopes.length < 2) return;
  const winners: HpsgSign[] = [];
  const terminalTails = new Map<HpsgSign, HpsgSign>();
  let open: { index: number; choices: HpsgSign[] } | undefined;
  let packing: NativePacking | undefined;
  function sameDeduction(a: HpsgSign, b: HpsgSign): boolean {
    if (a === b) return true;
    if (a.score !== b.score || a.span.start !== b.span.start || a.span.end !== b.span.end ||
        !(packing ??= new NativePacking()).sameSign(a, b)) return false;
    const { fs: aGraph, ...aRead } = a, { fs: bGraph, ...bRead } = b;
    // Lazy FS views may have different objects for the same typed graph.
    // Their actual reentrancies still have to match, as does every
    // observable source and evidence feature of the original deduction.
    return equalFeatureGraphs(aGraph, bGraph) && equalStructuredValues(aRead, bRead);
  }
  for (let i = 0; i < scopes.length; i++) {
    const scope = scopes[i], terminal = i === scopes.length - 1;
    const choices: HpsgSign[] = [];
    const preceding = i ? scopes[i - 1].link : undefined;
    let seenProof = false;
    const consider = (sign: HpsgSign | undefined) => {
      if (!sign || sign.span.end !== scope.end || sign.span.start !== scope.start ||
          sign.consumedTokenIndices.length !== scope.end - scope.start || !compatible(sign, scope, terminal)) return;
      if (terminal && preceding && open?.index !== i - 1) {
        // This terminal is the actual rightmost marked operand once
        // its local reading wins. Preserve that deduction for the fold.
        const tail = link(preceding, sign, winners[i - 1]);
        if (!tail) return;
        terminalTails.set(sign, tail);
      }
      choices.push(sign);
    };
    for (const { sign } of inventory[scope.start] ?? []) {
      // The forest can materialize the same deduction a second time. Keep its
      // actual chart witness; a second vote for the identical proof is not
      // ambiguity. Equal meaning alone is insufficient: distinct evidence,
      // source ownership, construction or rank must still compete.
      if (!seenProof && sign && scope.proof && sameDeduction(sign, scope.proof)) seenProof = true;
      consider(sign);
    }
    // Register the actual local deduction alongside every chart alternative.
    // It has the same compatibility check, marker and ranking as other roots.
    if (scope.proof && !seenProof) consider(scope.proof);
    const best = unique(choices);
    if (terminal && open?.index === i - 1 && choices.length !== 1) return;
    if (best) winners.push(best);
    else {
      // A single unresolved operand with a fixed exterior is a disjoint
      // set of native proofs, not a Cartesian product. If another operand
      // also needs a contextual choice, leave both to the normal forest.
      if (open || !choices.length || !alternatives?.accepts(choices) ||
          reduce !== joinIndependentOperands && !alternatives.dependency) return;
      open = { index: i, choices };
      // This slot is replaced before each fold; it is never a chosen reading.
      winners.length++;
    }
  }
  const terminal = winners[winners.length - 1], predecessor = winners.length - 2;
  const attach = (left: HpsgSign, j: number, right: HpsgSign, previous?: HpsgSign) => {
    const marker = scopes[j - 1].link;
    if (!marker) return;
    // A locally normalized operand can have its own dependencies. Use
    // the actual donor for this branch if its predecessor is still open.
    const marked = terminalTails.get(right) ?? link(marker, right,
      open?.index === predecessor && right === terminal ? previous : left);
    return marked && link(left, marked);
  };
  if (!open) return reduce(winners, attach);
  // Only the ancestors of the unresolved operand observe its choice. All
  // other intervals have the identical registered daughters and marker.
  // Keep every complete root in its original local order for the ranker.
  const source = open.choices, roots = source.slice();
  let varying = open.index;
  const dependency = alternatives!.dependency;
  let kinds: (string | undefined)[] | undefined;
  if (dependency) {
    kinds = [];
    for (let i = 0; i + 1 < scopes.length; i++) {
      if (i !== open.index && i + 1 !== open.index) {
        kinds.push(dependency(i, winners[i], winners[i + 1]));
        continue;
      }
      // Every genuine rival must give the same original exterior plan.
      // Neither equivalent source bounds nor tied scores establish this.
      const classify = (sign: HpsgSign) => i === open.index
        ? dependency(i, sign, winners[i + 1]) : dependency(i, winners[i], sign);
      const kind = classify(source[0]);
      for (let j = 1; j < source.length; j++) if (classify(source[j]) !== kind) return;
      kinds.push(kind);
    }
  }
  const visit = (i: number, j: number) => {
    if (i !== varying && j !== varying) {
      const fixed = attach(winners[i], j, winners[j]);
      if (!fixed) return false;
      winners[i] = fixed;
      return true;
    }
    for (let k = 0; k < roots.length; k++) {
      const root = attach(i === varying ? roots[k] : winners[i], j,
        j === varying ? roots[k] : winners[j], source[k]);
      if (!root) return false;
      roots[k] = root;
    }
    varying = i;
    return true;
  };
  if (!(kinds ? linkedIntervals(scopes.length, after => kinds[after], visit) : orderedIntervals(scopes.length, visit))) return;
  alternatives!.publish(roots);
}


/** Close each actual linked scope before combining independent operands.
 * Equal adjacent link kinds compose in balanced order. Different link
 * kinds keep their original left association within the scope. */
export function joinLinkedOperands(operands: HpsgSign[],
  scopedKind: (after: number) => string | undefined,
  attach: (left: HpsgSign, firstRight: number, right: HpsgSign) => HpsgSign | undefined): HpsgSign | undefined {
  const values = operands.slice();
  if (!linkedIntervals(values.length, scopedKind, (i, j) => {
    const sign = attach(values[i], j, values[j]);
    if (!sign) return false;
    values[i] = sign;
    return true;
  })) return;
  return values[0];
}

function linkedIntervals(count: number, scopedKind: (after: number) => string | undefined,
  visit: (first: number, split: number) => boolean): boolean {
  const groups: number[] = [];
  let first = 0, firstKind: string | undefined, mixed = false;
  for (let i = 0; i < count; i++) {
    const kind = i + 1 < count ? scopedKind(i) : undefined;
    if (kind !== undefined) {
      if (i === first) firstKind = kind;
      else if (kind !== firstKind) mixed = true;
      continue;
    }
    if (mixed) {
      for (let j = first + 1; j <= i; j++) if (!visit(first, j)) return false;
    } else if (i !== first && !orderedIntervals(i - first + 1, (a, j) => visit(first + a, first + j))) return false;
    groups.push(first);
    first = i + 1;
    mixed = false;
  }
  return orderedIntervals(groups.length, (a, j) => visit(groups[a], groups[j]));
}
