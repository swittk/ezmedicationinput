import type { TextRange } from "../types";
import { DaughterRoleRows, visitDaughterRoleDelta } from "./daughter-role-incidence";

const nativePair = Symbol("registered-native-pair");
type PairKind = "receiver" | "query";
export type NativePairProof<K extends PairKind> = { readonly [nativePair]: K };
const receiverProof: NativePairProof<"receiver"> = { [nativePair]: "receiver" };
const queryProof: NativePairProof<"query"> = { [nativePair]: "query" };

export function requireNativePairProof<K extends PairKind>(proof: NativePairProof<K>, kind: K): void {
  if (proof !== (kind === "receiver" ? receiverProof : queryProof))
    throw new TypeError("Missing registered native " + kind + " combination proof");
}

type PairVisitor = (left: number, right: number) => void;
type ReceiverVisitor = (proof: NativePairProof<"receiver">, left: number, right: number) => void;
interface AppendCut {
  readonly oldLeft: number;
  readonly oldRight: number;
  readonly newLeft: number;
  readonly newRight: number;
}

/** "native-parse": a real parser invocation reaches the registered production
 * caller, so the growth suite must observe it. "direct-unit-only": exercised
 * by the direct strategy contract; no current staged forest production
 * selects this branch (see declaredReceiverDelta). */
type StrategyCoverage = "native-parse" | "direct-unit-only";
interface StrategyDeclaration {
  readonly coverage: StrategyCoverage;
  readonly partners: string;
  readonly distinction: string;
  readonly sharing: string;
  readonly growth: string;
}

function declareStrategy<Run>(declaration: StrategyDeclaration, run: Run) {
  return { ...declaration, run } as const;
}

/** Enumerate only new rectangles of a previously declared source relation.
 * The caller supplies the cut, not a list of materialized pairs. */
function eachDelta(cut: AppendCut, visit: PairVisitor): void {
  const { oldLeft, oldRight, newLeft, newRight } = cut;
  for (let left = oldLeft; left < newLeft; left++)
    for (let right = 0; right < newRight; right++) visit(left, right);
  for (let left = 0; left < oldLeft; left++)
    for (let right = oldRight; right < newRight; right++) visit(left, right);
}

/** The first newly appended axis separates disjoint tuple rectangles.
 * A recursive live source cannot enlarge the captured ordinal cuts. */
function eachArmDelta(before: readonly number[], through: readonly number[],
  visit: (positions: readonly number[]) => boolean): boolean {
  if (!through.length) return false;
  for (const limit of through) if (!limit) return false;
  for (let pivot = 0; pivot < through.length; pivot++) {
    // Every earlier axis must supply an old arm. Once its cut is
    // empty, all later pivots have an empty rectangle as well.
    if (pivot && before[pivot - 1] === 0) break;
    if (before[pivot] === through[pivot]) continue;
    const at: number[] = [], limit: number[] = [];
    for (let i = 0; i < through.length; i++) {
      at.push(i === pivot ? before[i] : 0);
      limit.push(i < pivot ? before[i] : through[i]);
    }
    for (;;) {
      if (visit(at)) return true;
      let axis = at.length - 1;
      for (; axis >= 0; axis--) {
        at[axis]++;
        if (at[axis] < limit[axis]) break;
        at[axis] = axis === pivot ? before[axis] : 0;
      }
      if (axis < 0) break;
    }
  }
  return false;
}

/** The input cover proves local closure and associativity. Every
 * registered linker is consumed at the same source index once. */
function independentIntervals(count: number,
  visit: (first: number, split: number, end: number) => boolean): boolean {
  for (let width = 1; width < count; width *= 2)
    for (let start = 0; start + width < count; start += 2 * width)
      if (!visit(start, start + width, Math.min(count, start + 2 * width))) return false;
  return true;
}

/** The lexical/source witness is the separator between its actual typed
 * positions. Grammar productions, not this receipt, select the Dose. */
interface AuthoredPositionLink {
  readonly coordination: "conjunction" | "disjunction";
  readonly sourceRange?: TextRange;
  readonly implicit?: true;
}

function scheduledPositionRelation(before: TextRange, after: TextRange, link?: AuthoredPositionLink) {
  const range = link?.sourceRange;
  if (!range || link.implicit || before.end > range.start || range.end > after.start) return;
  switch (link.coordination) {
    case "conjunction": return { kind: "together", range } as const;
    case "disjunction": return { kind: "choose", range } as const;
  }
}

export const nativeCombinationStrategies = {
  scheduledPositionRelation: declareStrategy({
    coverage: "native-parse",
    partners: "Original typed scheduled positions on the two sides of an authored connector.",
    distinction: "Conjunctive positions stay together; disjunction selects exactly one operand.",
    sharing: "The same ordered source witness is used by native receipt and materialization.",
    growth: "One range comparison per original connector, independent of downstream alternatives."
  }, scheduledPositionRelation),
  correlatedArmDelta: declareStrategy({
    coverage: "native-parse",
    partners: "Original arms of the same source edge and current receiving conjunction.",
    distinction: "All jointly required child supports and their observation modes.",
    sharing: "Disjoint arm tuples and exact paired child facts; revisits are source-driven.",
    growth: "Potentially a product of correlated alternatives. No general linear bound is asserted for this strategy."
  }, eachArmDelta),
  independentIntervalFold: declareStrategy({
    coverage: "native-parse",
    partners: "Certified adjacent closed intervals and their original registered linker.",
    distinction: "Only associative independent groups participate; mixed native links keep original scope.",
    sharing: "One linked result per internal edge, in balanced interval order.",
    growth: "At most n-1 combinations for n certified independent intervals, excluding caller validation."
  }, independentIntervals),
  receiverRoleDelta: declareStrategy({
    coverage: "native-parse",
    partners: "Overlap of the producing rule's declared directed receiver roles.",
    distinction: "All admitted interfaces and original proof identities.",
    sharing: "Append-only role postings; one publication per compatible ordered pair.",
    growth: "Posting maintenance plus matching incidences, not disjoint products."
  }, (left: DaughterRoleRows, right: DaughterRoleRows, cut: AppendCut, visit: ReceiverVisitor): void => {
    visitDaughterRoleDelta(left, right, cut.oldLeft, cut.oldRight, cut.newLeft, cut.newRight,
      (i, j) => visit(receiverProof, i, j));
  }),
  singletonReceiverDelta: declareStrategy({
    coverage: "native-parse",
    partners: "A receiver with only one possible input on at least one axis.",
    distinction: "The receiving rule still validates its source pair and roles.",
    sharing: "Disjoint append rectangles preserve original delivery order.",
    growth: "At most the length of the other axis."
  }, (cut: AppendCut, visit: ReceiverVisitor): void => {
    if (cut.newLeft > 1 && cut.newRight > 1)
      throw new TypeError("A singleton receiver requires one fixed source axis");
    eachDelta(cut, (i, j) => visit(receiverProof, i, j));
  }),
  declaredReceiverDelta: declareStrategy({
    coverage: "direct-unit-only",
    partners: "The original explicitly enumerating receiving projection, without a declared role equality.",
    distinction: "Every native interface and unknown support obligation.",
    sharing: "Each new ordered input pair once; the original receiver handles support.",
    growth: "Output-sensitive only when every pair is distinguishable; otherwise the declared receiver needs a stronger relation."
  }, (cut: AppendCut, visit: ReceiverVisitor): void =>
    eachDelta(cut, (i, j) => visit(receiverProof, i, j))),
  observedReceiverPair: declareStrategy({
    coverage: "native-parse",
    partners: "The one original static pair licensed by the receiving rule.",
    distinction: "Actual native source identities and their declared join.",
    sharing: "One stable pair receipt; no enumeration at this operation.",
    growth: "One composition."
  }, (visit: (proof: NativePairProof<"receiver">) => void): void => visit(receiverProof)),
  querySupportWake: declareStrategy({
    coverage: "native-parse",
    partners: "One original-side row waiting for its exact unary source witness.",
    distinction: "The original row, obligation and source identity.",
    sharing: "Support is published once on the original side, before it meets any partner.",
    growth: "At most one readiness delivery per original-side row."
  }, (visit: (proof: NativePairProof<"query">) => void): void => visit(queryProof)),
  querySourceDelta: declareStrategy({
    coverage: "native-parse",
    partners: "Original edge restricted individually by its exact upstream source ports.",
    distinction: "Each distinct compatible query row and correlated support fact.",
    sharing: "Unary source obligations are reused; deferred exact pairs retain their original facts.",
    growth: "One unary observation per source row; one visit per newly supported compatible pair."
  }, function <Row>(left: readonly Row[], right: readonly Row[], cut: AppendCut,
    visit: (proof: NativePairProof<"query">, left: Row, right: Row) => void): void {
    eachDelta(cut, (i, j) => visit(queryProof, left[i], right[j]));
  })
} as const;

export type NativeCombinationStrategy = keyof typeof nativeCombinationStrategies;
