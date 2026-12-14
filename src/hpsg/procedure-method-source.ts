import type { TextRange } from "../types";
import type { HpsgMethodFeature } from "./signature";
import { JoinedVector, materialize, type SourceVector } from "./source-history";

/** The original Method selection reads bounded scalar fields. Its ordered
 * source heads are a different contribution and stay in a retained vector. */
export type MethodMergeFields = Omit<HpsgMethodFeature, "sourceRanges">;

/** Shared scalar part of the original mergeMethod operation. Returning an
 * input selects that whole original Method; a new record requires the
 * original ordered source-range union. No source list is read or copied. */
export function mergeMethodFields(
  left: MethodMergeFields | undefined,
  right: MethodMergeFields | undefined
): MethodMergeFields | undefined {
  if (!left) return right;
  if (!right) return left;
  const leftClass = left.headClass ?? "administration";
  const rightClass = right.headClass ?? "administration";
  if (leftClass !== rightClass) return leftClass === "administration" ? left : right;
  if (left.verb !== right.verb) {
    // These are the original selected dose-reference and generic support
    // cases. Product-specialized and distinct specific heads still compete.
    if (right.doseReference && left.sourceRange && right.sourceRange &&
        left.sourceRange.end <= right.sourceRange.start) return right;
    if (left.doseReference && left.sourceRange && right.sourceRange &&
        right.sourceRange.end <= left.sourceRange.start) return left;
    if (left.supportVerb && !left.productFormKey && !right.supportVerb) return right;
    if (right.supportVerb && !right.productFormKey && !left.supportVerb) return left;
    return undefined;
  }
  const preferred = (right.text?.length ?? 0) > (left.text?.length ?? 0) ? right : left;
  const other = preferred === left ? right : left;
  return {
    verb: left.verb,
    productFormKey: preferred.productFormKey ?? other.productFormKey,
    ...((preferred.actionOwner ?? other.actionOwner)
      ? { actionOwner: preferred.actionOwner ?? other.actionOwner } : {}),
    lexicalHeadLength: preferred.lexicalHeadLength ?? other.lexicalHeadLength,
    sourceRange: preferred.sourceRange ?? other.sourceRange,
    doseReference: preferred.doseReference ?? other.doseReference,
    defaultRoute: preferred.defaultRoute ?? other.defaultRoute,
    usesSiteRoute: preferred.usesSiteRoute ?? other.usesSiteRoute,
    durationValence: preferred.durationValence ?? other.durationValence,
    supportVerb: left.supportVerb ?? right.supportVerb,
    applicationVerb: left.applicationVerb ?? right.applicationVerb,
    procedureHead: left.procedureHead && right.procedureHead ? true : undefined,
    headClass: leftClass,
    text: preferred.text ?? other.text,
    textElement: preferred.textElement ?? other.textElement,
    coding: preferred.coding ?? other.coding
  };
}

/** Publish the original merged Method only after its source heads are
 * requested. A single source retains the original undefined list field. */
export function methodWithSourceRanges(
  fields: MethodMergeFields, ranges: TextRange[]
): HpsgMethodFeature {
  return { ...fields, sourceRanges: ranges.length > 1 ? ranges : undefined };
}

interface ProcedureMethodRangeSource {
  readonly fields: MethodMergeFields;
  readonly ranges: SourceVector<TextRange>;
  readonly firstRange: TextRange;
  readonly lastRange: TextRange;
}

/** Actual Method records remain at the leaves. A joined source retains the
 * two original inputs and the same Method field-selection result; it does
 * not put a flattened prefix into a canonical Method or a semantic shell. */
export type ProcedureMethodSource = ProcedureMethodRangeSource & (
  { readonly kind: "native-method"; readonly method: HpsgMethodFeature } |
  { readonly kind: "merged-method"; readonly left: ProcedureMethodSource;
    readonly right: ProcedureMethodSource; method?: HpsgMethodFeature }
);

// A published Method keeps the identity of the original selected source.
// This is provenance for that actual record, never a value-equivalence alias.
const nativeMethodSources = new WeakMap<HpsgMethodFeature, ProcedureMethodSource>();

export function procedureMethodRecordIdentity(method: HpsgMethodFeature | undefined): object | undefined {
  if (!method) return;
  const source = nativeMethodSources.get(method);
  return source?.kind === "merged-method" ? source : method;
}

export function procedureMethodSourceIdentity(source: ProcedureMethodSource | undefined): object | undefined {
  if (!source) return;
  return source.kind === "native-method" ? procedureMethodRecordIdentity(source.method) : source;
}

/** Certify the actual ordered range contribution once at a native leaf.
 * The producing procedure declaration separately proves positive unmeasured
 * Actions and the Method's original owner. An absent certificate leaves that
 * field obligation open; it is not an incompatible Method judgment. */
export function procedureMethodSource(method: HpsgMethodFeature): ProcedureMethodSource | undefined {
  const existing = nativeMethodSources.get(method);
  if (existing) return existing;
  const primary = method.sourceRange;
  if (!primary || primary.start >= primary.end) return;
  const ranges = method.sourceRanges ?? [primary];
  if (!ranges.length) return;
  let previous: TextRange | undefined, includesPrimary = false;
  for (const range of ranges) {
    if (range.start >= range.end || previous && previous.end > range.start) return;
    if (range.start === primary.start && range.end === primary.end) includesPrimary = true;
    previous = range;
  }
  if (!includesPrimary) return;
  const source: ProcedureMethodSource = { kind: "native-method", method, fields: method, ranges,
    firstRange: ranges[0], lastRange: ranges[ranges.length - 1] };
  nativeMethodSources.set(method, source);
  return source;
}

/** The producing interface must prove that every retained range belongs to
 * its actual disjoint procedure source. For this family the original
 * first-occurrence union is precisely left then right; no prefix scan or
 * deduplication is needed. Overlap is a different source operation, not a
 * grammatical rejection or permission to erase an existing range. */
export function joinDisjointProcedureMethodSources(
  left: ProcedureMethodSource | undefined,
  right: ProcedureMethodSource | undefined
): ProcedureMethodSource | undefined {
  if (!left) return right;
  if (!right) return left;
  const fields = mergeMethodFields(left.fields, right.fields);
  if (!fields) return;
  if (fields === left.fields) return left;
  if (fields === right.fields) return right;
  if (left.lastRange.end > right.firstRange.start)
    throw new TypeError("Declared procedure Method source ranges must be ordered and disjoint");
  return {
    kind: "merged-method", left, right, fields,
    ranges: new JoinedVector(left.ranges, right.ranges),
    firstRange: left.firstRange, lastRange: right.lastRange
  };
}

/** Only an actual consumer requests the complete native Method. Reading a
 * final source materializes that range vector once, never each prefix. */
export function materializeProcedureMethodSource(source: ProcedureMethodSource): HpsgMethodFeature {
  if (source.kind === "native-method") return source.method;
  if (source.method) return source.method;
  const method = methodWithSourceRanges(source.fields, materialize(source.ranges));
  nativeMethodSources.set(method, source);
  return source.method = method;
}
