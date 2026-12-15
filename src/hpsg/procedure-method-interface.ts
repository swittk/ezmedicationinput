import { NativePortIndex, type NativePortClass } from "./native-relation-admission";
import { mergeMethodFields, type MethodMergeFields } from "./procedure-method-source";
import type { HpsgMethodFeature } from "./signature";
import { equalStructuredValues } from "../stable-structure";

interface ProcedureMethodObservation {
  readonly port: NativePortClass;
  /** Valid only within the parse-scoped index that produced this observation. */
  readonly key: string;
}

/** Only the bounded inputs read or selected by the original scalar merge.
 * This snapshot is never a canonical Method or a substitute for its source.
 * In particular, an absent Method is a value, not an incompatible merge. */
export type ProcedureMethodInterface = ProcedureMethodObservation & (
  { readonly kind: "absent-method"; readonly fields: undefined } |
  { readonly kind: "method-fields"; readonly fields: MethodMergeFields }
);

/** A single shared Method value is associative when all observable
 * fields match and the only differing field is its ordered source range.
 * The original tie picks the leftmost range and appends every source head.
 * Competing wording, a reference or a selected owner keeps both splits. */
export function associativeProcedureMethod(
  left: ProcedureMethodInterface, right: ProcedureMethodInterface
): boolean {
  const a = left.fields, b = right.fields;
  if (!a || !b) return true;
  return a.headClass === "procedure" && b.headClass === "procedure" &&
    a.procedureHead === true && b.procedureHead === true &&
    !a.actionOwner && !b.actionOwner && !a.doseReference && !b.doseReference &&
    a.verb === b.verb && a.text === b.text && a.productFormKey === b.productFormKey &&
    a.defaultRoute === b.defaultRoute && a.usesSiteRoute === b.usesSiteRoute &&
    a.lexicalHeadLength === b.lexicalHeadLength && a.requiresPreparation === b.requiresPreparation &&
    a.durationValence === b.durationValence && a.supportVerb === b.supportVerb &&
    a.applicationVerb === b.applicationVerb &&
    !!a.sourceRange && !!b.sourceRange && a.sourceRange.end <= b.sourceRange.start &&
    equalStructuredValues(a.textElement, b.textElement) && equalStructuredValues(a.coding, b.coding);
}

/** One instance belongs to one parse's Method merge equation. Equal keys
 * certify that equation's observations only: they do not prove range
 * disjointness, implicit ownership, or another Method consumer's demands.
 * The native source independently retains its actual Method records,
 * selected scalar references, and complete source-range vector. */
export class ProcedureMethodInterfaceIndex {
  private readonly ports = new NativePortIndex();
  private readonly absent: ProcedureMethodInterface;

  constructor() {
    const port = this.ports.intern([{ kind: "absent" }]);
    this.absent = { kind: "absent-method", fields: undefined, port,
      key: "procedure-method-merge|" + port.id };
  }

  native(method: HpsgMethodFeature | undefined): ProcedureMethodInterface {
    if (!method) return this.absent;
    // Copy named scalar slots without reading sourceRanges. The exhaustive
    // key set makes a new Method field require review of this observation;
    // this projection never licenses discarding fields on the actual source.
    const fields = {
      defaultRoute: method.defaultRoute,
      usesSiteRoute: method.usesSiteRoute,
      verb: method.verb,
      productFormKey: method.productFormKey,
      actionOwner: method.actionOwner,
      lexicalHeadLength: method.lexicalHeadLength,
      sourceRange: method.sourceRange,
      requiresPreparation: method.requiresPreparation,
      doseReference: method.doseReference,
      durationValence: method.durationValence,
      supportVerb: method.supportVerb,
      applicationVerb: method.applicationVerb,
      procedureHead: method.procedureHead,
      headClass: method.headClass,
      text: method.text,
      textElement: method.textElement,
      coding: method.coding
    } satisfies Record<keyof MethodMergeFields, unknown>;
    return this.observe(fields);
  }

  /** The shared original operation selects every scalar. A whole-input
   * selection retains that interface; a new result is observed by the same
   * equation. Undefined denotes incompatibility, while two absent inputs
   * produce the explicit absent interface. */
  compose(left: ProcedureMethodInterface, right: ProcedureMethodInterface): ProcedureMethodInterface | undefined {
    const fields = mergeMethodFields(left.fields, right.fields);
    if (!fields) return left.kind === "absent-method" && right.kind === "absent-method" ? this.absent : undefined;
    if (fields === left.fields) return left;
    if (fields === right.fields) return right;
    return this.observe(fields);
  }

  private observe(fields: MethodMergeFields): ProcedureMethodInterface {
    const range = fields.sourceRange, reference = fields.doseReference;
    const port = this.ports.intern([
      // Metadata is compared by value. None of these selected records grows
      // by scalar merging; exact text is retained as well as its preference
      // length, and the primary range keeps the original ordering operands.
      { kind: "value", value: [
        fields.headClass,
        fields.verb,
        fields.productFormKey,
        fields.lexicalHeadLength,
        range ? [range.start, range.end] : undefined,
        fields.requiresPreparation,
        reference !== undefined,
        reference?.unit,
        fields.defaultRoute,
        fields.usesSiteRoute,
        fields.durationValence,
        fields.supportVerb,
        fields.applicationVerb,
        fields.procedureHead,
        fields.text,
        fields.text?.length ?? 0,
        fields.textElement,
        fields.coding
      ] },
      // These are exact selected objects. Their Action or argument contents
      // must not enter a value hash or collapse to an earlier origin.
      fields.actionOwner ? { kind: "nominal", origin: fields.actionOwner } : { kind: "absent" },
      reference ? { kind: "nominal", origin: reference.frame } : { kind: "absent" },
      reference ? { kind: "nominal", origin: reference.argument } : { kind: "absent" }
    ]);
    // Only the observation class is interned. A value-equivalent interface
    // retains its own actual selected scalar references for the next merge.
    return { kind: "method-fields", fields, port, key: "procedure-method-merge|" + port.id };
  }
}
