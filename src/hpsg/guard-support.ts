import { EvidenceHistory } from "./evidence-history";
import type { HpsgEvidence, HpsgSign, HpsgGuardFeature } from "./signature";
import type { CanonicalInstructionCondition, TextRange } from "../types";
import type { Token } from "../parser-state";

/** Each fixed guard edge adds one proof. The ordinary projection reads
 * its extrema. A diagnostic consumer can still request exact coverage
 * and the full postorder derivation, including overlapping daughters. */
type Edge = { left: Proof; right: Proof; contribution: HpsgEvidence };
type Proof = Edge | HpsgSign;
type Bounds = { first: number; last: number };
const edges = new WeakMap<HpsgSign, Edge>();
const extrema = new WeakMap<HpsgEvidence, Bounds>();
const supportBounds = new WeakMap<HpsgSign | Token[], Bounds>();

export function guardEvidenceBounds(item: HpsgEvidence) {
  return extrema.get(item);
}

function bounds(proof: Proof): Bounds {
  if ("left" in proof) return extrema.get(proof.contribution)!;
  // Bound daughters retain their completed token support across parents.
  const cached = supportBounds.get(proof);
  if (cached) return cached;
  const tokens = proof.tokens;
  let result = supportBounds.get(tokens);
  if (!result) {
    let first = Infinity, last = -Infinity;
    for (const token of tokens) {
      first = Math.min(first, token.index);
      last = Math.max(last, token.index);
    }
    supportBounds.set(tokens, result = { first, last });
  }
  supportBounds.set(proof, result);
  return result;
}

function coverage(edge: Edge): Token[] {
  const stack: Proof[] = [edge], result: Token[] = [];
  const seen = new Set<number>(), visited = new Set<Proof | Token[]>();
  while (stack.length) {
    const proof = stack.pop()!;
    if (visited.has(proof)) continue;
    visited.add(proof);
    if ("left" in proof) stack.push(proof.right, proof.left);
    else {
      const tokens = proof.tokens;
      if (visited.has(tokens)) continue;
      visited.add(tokens);
      for (const token of tokens) if (!seen.has(token.index)) {
        seen.add(token.index);
        result.push(token);
      }
    }
  }
  return result.sort((a, b) => a.index - b.index);
}

// A closed Boolean predicate owns its registered coordinators and attached
// conditional markers, not every lexical alternative in its printed extent.
type GuardSyntax = TextRange & { marker?: true; operator?: "any" | "all" };
type GuardSyntaxTree = GuardSyntax | { left: GuardSyntaxTree; right: GuardSyntaxTree };
const guardSyntaxSources = new WeakMap<HpsgSign["fs"] | CanonicalInstructionCondition, GuardSyntaxTree>();
function syntaxSupport(sign: HpsgSign): GuardSyntaxTree | undefined {
  const operator = sign.synsem.cont.guard?.operator;
  if (sign.type === "guard-operator-sign" && (operator === "any" || operator === "all")) {
    const tokens = sign.tokens;
    if (tokens.length) return { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd, operator };
  }
  return guardSyntaxSources.get(sign.fs);
}
export function retainConditionSyntax(predicate: CanonicalInstructionCondition, sign: HpsgSign): void {
  const source = guardSyntaxSources.get(sign.fs);
  if (source) guardSyntaxSources.set(predicate, source);
}
export function visitConditionSyntax(predicate: CanonicalInstructionCondition, visit: (range: GuardSyntax) => void): void {
  const root = guardSyntaxSources.get(predicate);
  if (!root) return;
  const pending = [root];
  while (pending.length) {
    const next = pending.pop()!;
    if ("start" in next) visit(next);
    else pending.push(next.right, next.left);
  }
}

export function guardSupport(left: HpsgSign, right: HpsgSign, rule: string,
  mother: Omit<HpsgSign, "tokens" | "consumedTokenIndices" | "evidence">): HpsgSign {
  let tokens: Token[] | undefined, indices: number[] | undefined;
  const a = edges.get(left) ?? left, b = edges.get(right) ?? right;
  const l = bounds(a), r = bounds(b);
  const edge: Edge = {
    left: a, right: b,
    contribution: { rule, get tokenIndices() { return indices ??= (tokens ??= coverage(edge)).map(t => t.index); } }
  };
  extrema.set(edge.contribution, { first: Math.min(l.first, r.first), last: Math.max(l.last, r.last) });
  const history = new EvidenceHistory(left, right, [edge.contribution]);
  const result: HpsgSign = {
    ...mother,
    get tokens() { return tokens ??= coverage(edge); },
    get consumedTokenIndices() { return edge.contribution.tokenIndices; },
    get evidence() { return history.read(); }
  };
  // The original head-marker mother already attached this overt conditional
  // to the selected inner predicate. A suffix beginning at that same marker
  // is a local alternative, not a second external consequent obligation.
  const boundMarker = mother.type === "head-marker-phrase" && mother.synsem === right.synsem &&
    left.type === "guard-marker-sign" && left.synsem.cont.guard?.marker && right.synsem.cont.guard?.expression;
  const leftSyntax: GuardSyntaxTree | undefined = boundMarker && left.tokens.length
    ? { start: left.tokens[0].sourceStart, end: left.tokens[left.tokens.length - 1].sourceEnd, marker: true }
    : syntaxSupport(left);
  const rightSyntax = syntaxSupport(right);
  if (leftSyntax || rightSyntax) guardSyntaxSources.set(result.fs, leftSyntax && rightSyntax ? { left: leftSyntax, right: rightSyntax } : (leftSyntax ?? rightSyntax)!);
  edges.set(result, edge);
  return history.attach(result);
}

type GuardNominals = { leaf: NonNullable<HpsgGuardFeature["nominalComplements"]>; count: number } |
  { left: GuardNominals; right: GuardNominals; count: number };
const nominalSupports = new WeakMap<HpsgGuardFeature, GuardNominals>();
const nominalValues = new WeakMap<GuardNominals, NonNullable<HpsgGuardFeature["nominalComplements"]>>();

function nominalSupport(guard: HpsgGuardFeature): GuardNominals | undefined {
  const known = nominalSupports.get(guard);
  if (known) return known;
  const leaf = guard.nominalComplements;
  return leaf && { leaf, count: leaf.length };
}

export function guardNominalCount(guard: HpsgGuardFeature | undefined): number {
  return guard ? nominalSupports.get(guard)?.count ?? guard.nominalComplements?.length ?? 0 : 0;
}

/** Copy the scalar guard features without requesting its selected list. */
export function withoutGuardNominals(guard: HpsgGuardFeature): HpsgGuardFeature {
  const result: HpsgGuardFeature = {};
  for (const key of Reflect.ownKeys(guard)) {
    if (key === "nominalComplements" || !Object.getOwnPropertyDescriptor(guard, key)?.enumerable) continue;
    (result as Record<PropertyKey, unknown>)[key] = (guard as unknown as Record<PropertyKey, unknown>)[key];
  }
  return result;
}

/** A nominated Boolean edge adds at most one list node. Only a typed
 * feature or output observer needs its complete ordered complements. */
export function withGuardNominals(result: HpsgGuardFeature, left: HpsgGuardFeature,
  right?: HpsgGuardFeature): HpsgGuardFeature {
  const a = nominalSupport(left), b = right && nominalSupport(right);
  if (!a && !b) return result;
  const support: GuardNominals = a && b ? { left: a, right: b, count: a.count + b.count } : (a ?? b)!;
  nominalSupports.set(result, support);
  Object.defineProperty(result, "nominalComplements", {
    enumerable: true, configurable: true,
    get() {
      const known = nominalValues.get(support);
      if (known) return known;
      if ("leaf" in support) return support.leaf;
      const stack: GuardNominals[] = [support], flat: NonNullable<HpsgGuardFeature["nominalComplements"]>[number][] = [];
      while (stack.length) {
        const current = stack.pop()!;
        if ("leaf" in current) for (const value of current.leaf) flat.push(value);
        else stack.push(current.right, current.left);
      }
      nominalValues.set(support, flat);
      return flat;
    }
  });
  return result;
}
