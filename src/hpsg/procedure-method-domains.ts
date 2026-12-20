import { selectedActionOrigin } from "../action-origin";
import { hasRegisteredAdviceWording } from "../advice-locale-adapter";
import { hasRegisteredInstructionActionSourcePreference, hasRegisteredInstructionActionWording } from "../instruction-locale-providers";
import { hasRegisteredMedicationLocaleDetector } from "../locale-detection";
import { NativePortIndex, type NativePortClass } from "./native-relation-admission";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../types";
import { hasDirectiveGovernor, hasOpenInstructionDirective } from "./action-directives";
import { selectedActionOwnsMethod, intrinsicActionDirective } from "./action-binding";
import { ownedClinicalSourceRanges, sourceLength } from "./chart";
import { instructionOccurrenceSpan } from "./instruction-occurrences";
import type { HpsgClauseContext } from "./rule-context";
import { independentActionTechnique, type IndependentActionTechnique } from "./administration-technique";
import { selectSchema, signTraits, SIGN_TRAIT_BITS } from "./constructions";
import { ProcedureMethodInterfaceIndex, type ProcedureMethodInterface } from "./procedure-method-interface";
import type { HpsgActiveConstraint, HpsgInstructionDirective, HpsgMethodFeature, HpsgSign } from "./signature";

/** Constant-size native occurrence facts used after the local material Event
 * has closed. Actual Action/Directive/row objects remain in the source. */
export interface ProcedureMethodOccurrence {
  readonly method: ProcedureMethodInterface;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly actionStart: number;
  readonly actionEnd: number;
  readonly originStart: number;
  readonly originEnd: number;
  readonly headStart: number;
  readonly headEnd: number;
  readonly activityForm: HpsgInstructionDirective["activityForm"];
  readonly technique: IndependentActionTechnique;
  readonly traits: number;
}

const methodInterfaces = new WeakMap<HpsgClauseContext, ProcedureMethodInterfaceIndex>();
/** Native leaves and their pure producing operations share one parse-local
 * scalar congruence. No prefix Method or source-range list is interned. */
export function procedureMethodInterfaceIndex(context: HpsgClauseContext): ProcedureMethodInterfaceIndex {
  let index = methodInterfaces.get(context);
  if (!index) methodInterfaces.set(context, index = new ProcedureMethodInterfaceIndex());
  return index;
}

export interface ProcedureMethodConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-method";
  readonly members: 1;
  readonly rows: 0;
  readonly features: 3;
  readonly owned: number;
  readonly argumentValue: NativePortClass;
  readonly argumentStart: number;
  readonly argumentEnd: number;
  readonly actionEnd: number;
  readonly sequence?: ProcedureMethodOccurrence;
  readonly methodVerb: string;
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
}
export interface ProcedureMaterialConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-material";
  readonly participant: NativePortClass;
  readonly role: AdviceArgumentRole;
  readonly members: 0;
  readonly rows: 1;
  readonly features: 2;
  readonly owned: number;
  readonly argumentValue: NativePortClass;
  readonly argumentStart: number;
  readonly argumentEnd: number;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly traits: number;
}
export interface ProcedureAtomConstraint extends HpsgActiveConstraint {
  readonly type: "head-adjunct-phrase";
  readonly sequence?: ProcedureMethodOccurrence;
  readonly kind: "procedure-atom";
  readonly members: 1;
  readonly rows: 1;
  readonly features: 4;
  readonly owned: number;
  readonly methodVerb: string;
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
}
export type ProcedureMethodInputConstraint = ProcedureMethodConstraint | ProcedureMaterialConstraint;

type ProcedureMaterialShape = Pick<ProcedureMaterialConstraint,
  "owned" | "argumentStart" | "argumentEnd" | "spanStart" | "spanEnd" | "sourceStart" | "sourceEnd" | "traits"> &
  { readonly argument: AdviceArgument };

const argumentValues = new WeakMap<HpsgClauseContext, NativePortIndex>();
function argumentValue(context: HpsgClauseContext, argument: object): NativePortClass {
  let index = argumentValues.get(context);
  if (!index) argumentValues.set(context, index = new NativePortIndex());
  return index.intern([{ kind: "value", value: argument }]);
}
/** Material and Substance are two registered readings of the same nominal
 * participant. Only the role may refine: source, relation, coding, all its
 * other AVM facts and the selected Event remain independently observable. */
const participantValues = new WeakMap<HpsgClauseContext, WeakMap<AdviceArgument, NativePortClass>>();
function participantValue(context: HpsgClauseContext, argument: AdviceArgument): NativePortClass {
  let values = participantValues.get(context);
  if (!values) participantValues.set(context, values = new WeakMap());
  let result = values.get(argument);
  if (!result) {
    result = argumentValue(context, { ...argument, role: undefined });
    values.set(argument, result);
  }
  return result;
}
export interface MaterialValencePort {
  readonly value: NativePortClass;
  readonly start: number;
  readonly end: number;
}
export function selectedMaterialParticipant(context: HpsgClauseContext, argument: AdviceArgument): MaterialValencePort | undefined {
  if (!argument.span || argument.relation !== AdviceRelation.With ||
      argument.role !== AdviceArgumentRole.Material && argument.role !== AdviceArgumentRole.Substance) return;
  return { value: participantValue(context, argument), start: argument.span.start, end: argument.span.end };
}
const terminalMaterial = new WeakMap<AdviceFrame, AdviceArgument | false>();
export function pendingMaterialParticipant(context: HpsgClauseContext, frame: AdviceFrame,
  through: number): MaterialValencePort | undefined {
  let argument = terminalMaterial.get(frame);
  if (argument === undefined) {
    argument = false;
    for (const item of frame.args) {
      if (item.span?.end !== frame.span.end || item.relation !== AdviceRelation.With ||
          (item.role !== AdviceArgumentRole.Material && item.role !== AdviceArgumentRole.Substance)) continue;
      if (argument) { argument = false; break; }
      argument = item;
    }
    terminalMaterial.set(frame, argument);
  }
  if (argument && argument.span && through < argument.span.start)
    return selectedMaterialParticipant(context, argument);
}
function only(value: object, fields: readonly string[]): boolean {
  for (const key of Object.keys(value))
    if ((value as Record<string, unknown>)[key] !== undefined && fields.indexOf(key) < 0) return false;
  return true;
}
function completeSupport(sign: HpsgSign): boolean {
  if (sign.fs.type !== sign.type || !sign.fs.features.SYNSEM || !sign.tokens.length ||
      sign.synsem.cont.clauseKind !== "administration" ||
      sign.synsem.nonlocal && !only(sign.synsem.nonlocal, []) || sign.warnings?.length ||
      sign.selectedScheduleDaughters?.length || sign.ownedScheduleDaughterStart !== undefined ||
      sign.choiceClockStops?.length || sign.prohibitedAlternative || sign.siteTokenIndices?.length ||
      sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return false;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i) return false;
  return true;
}

/** A lexical Method already nominates its actual Action and material argument,
 * but its token support has not consumed that argument. Keep that obligation. */
export function procedureMethodConstraint(context: HpsgClauseContext, sign: HpsgSign): ProcedureMethodConstraint | undefined {
  const { head, valence: v, cont: c } = sign.synsem, method = head.method;
  if (sign.type !== "method-sign" || !completeSupport(sign) || !only(head, ["method"]) ||
      !only(v, ["instructionActions", "instructionDirectives"]) || !only(c, ["clauseKind"]) ||
      !method || method.headClass !== "procedure" || !method.procedureHead || method.doseReference ||
      !method.sourceRange || method.sourceRanges?.length || v.instructionActions?.length !== 1 ||
      v.instructionDirectives?.length !== 1) return;
  const action = v.instructionActions[0], directive = v.instructionDirectives[0];
  const low = sign.tokens[0].sourceStart, high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const origin = selectedActionOrigin(action);
  if (action.force !== AdviceForce.Sequence || action.polarity || action.modality || action.args.length !== 1 ||
      action.relation !== AdviceRelation.With || !intrinsicActionDirective(action) ||
      intrinsicActionDirective(action)?.terminalMethodManner || action.predicate.lemma === "take" ||
      action.predicate.realizer !== "site-relation" || !action.sourceText ||
      method.sourceRange.start !== low || method.sourceRange.end !== high ||
      action.span.start !== low || action.span.end <= high ||
      origin.span.start < action.span.start || origin.span.end > action.span.end ||
      !selectedActionOwnsMethod(action, method) || directive.frame !== action ||
      !only(directive, ["frame", "head", "activityForm"]) ||
      directive.head.start !== low || directive.head.end !== high ||
      hasOpenInstructionDirective(sign.synsem) || hasDirectiveGovernor(v.instructionActions)) return;
  const argument = action.args[0];
  if ((argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material) ||
      argument.relation !== AdviceRelation.With || argument.quantity || argument.relationAlternatives?.length || !argument.span ||
      argument.span.start < high || argument.span.start >= argument.span.end || argument.span.end !== action.span.end) return;
  const owned = sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
  if (owned !== sourceLength([method.sourceRange], sign.tokens)) return;
  // These callbacks can observe the complete Action or its authored source.
  // Their supplied states stay open before requesting any extra realization.
  if (hasRegisteredAdviceWording("en") || hasRegisteredInstructionActionWording("en", false) ||
      hasRegisteredInstructionActionSourcePreference("en") || hasRegisteredMedicationLocaleDetector()) return;
  // The Method and its selected material establish the opening domain.
  // Rendered equality with the authored source is not a grammatical witness.
  const value = argumentValue(context, argument);
  const nonfinite = directive.activityForm === "nonfinite", cleansing = action.predicate.semanticClass === "cleanse";
  // The original finite Method/material operation remains admitted above.
  // Only its separate growing-source observation needs an unrebound Method,
  // an implicit single range and a complete singleton technique observation.
  const technique = independentActionTechnique(sign.synsem);
  const sequence: ProcedureMethodOccurrence | undefined = !method.actionOwner &&
    method.sourceRanges === undefined && origin.span.start < origin.span.end && technique && !technique.value ? {
      method: procedureMethodInterfaceIndex(context).native(method),
      actionStart: action.span.start, actionEnd: action.span.end,
      originStart: origin.span.start, originEnd: origin.span.end,
      headStart: directive.head.start, headEnd: directive.head.end, activityForm: directive.activityForm,
      spanStart: sign.span.start, spanEnd: sign.span.end, sourceStart: low, sourceEnd: high,
      traits: signTraits(sign), technique
    } : undefined;
  const key = ["procedure-method", method.verb, Number(nonfinite), Number(cleansing), owned,
    action.span.end, argument.span.start, argument.span.end, value.id, procedureMethodOccurrenceKey(sequence)].join("|");
  return { kind: "procedure-method", members: 1, rows: 0, features: 3, owned,
    argumentValue: value, argumentStart: argument.span.start, argumentEnd: argument.span.end,
    actionEnd: action.span.end, sequence, methodVerb: method.verb, nonfinite, cleansing, key, countFreeKey: key };
}

function procedureMethodOccurrenceKey(value: ProcedureMethodOccurrence | undefined): string {
  if (!value) return "";
  return [value.method.key, value.traits, value.spanStart, value.spanEnd, value.sourceStart, value.sourceEnd,
    value.actionStart, value.actionEnd, value.originStart, value.originEnd, value.headStart, value.headEnd,
    value.activityForm, value.technique.key].join("|");
}

function procedureMaterialShape(sign: HpsgSign): ProcedureMaterialShape | undefined {
  const { head, valence: v, cont: c } = sign.synsem;
  if (sign.type !== "event-complement-phrase" || !completeSupport(sign) || !only(head, []) ||
      !only(v, ["instructions"]) || !only(c, ["clauseKind", "eventSyntax", "eventSelections"]) ||
      v.instructions?.length !== 1 || c.eventSelections?.length !== 1 || c.eventSyntax?.kind !== "phrase") return;
  const event = c.eventSelections[0], row = v.instructions[0];
  const low = sign.tokens[0].sourceStart, high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (event.kind !== "complement" || event.owner || event.representation !== "instruction" ||
      c.eventSyntax.selection !== event || event.instruction !== row || event.daughters.length !== 1 ||
      event.arguments?.length !== 1 || event.start !== sign.span.start || event.end !== sign.span.end ||
      event.source.start !== low || event.source.end !== high ||
      !only(event, ["kind", "start", "end", "daughters", "source", "sourceText", "representation", "arguments", "instruction"]) ||
      row.attachment !== "administration" || row.coding || row.i18n || row.frames?.length !== 1) return;
  const daughter = event.daughters[0], nominal = daughter.nominal, argument = event.arguments[0], local = row.frames[0];
  if (daughter.relation !== AdviceRelation.With || daughter.quantity || daughter.timing ||
      nominal.action || nominal.actionSynsem || nominal.administrationRange || !nominal.argument ||
      (argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material) ||
      argument.relation !== AdviceRelation.With || argument.quantity || argument.relationAlternatives?.length || !argument.span ||
      argument.span.start < low || argument.span.start >= argument.span.end || argument.span.end !== high ||
      local.force !== AdviceForce.Instruction || intrinsicActionDirective(local) ||
      local.authoredOccurrenceId !== undefined || local.predicate.lemma !== "take" ||
      local.predicate.semanticClass !== "administration" ||
      local.span.start !== low || local.span.end !== high || local.args.length !== 1) return;
  const span = instructionOccurrenceSpan(row);
  if (!span || span.start !== low || span.end !== high) return;
  const owned = sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
  if (owned !== sourceLength([event.source], sign.tokens)) return;
  return { owned, argument, argumentStart: argument.span.start, argumentEnd: argument.span.end,
    spanStart: sign.span.start, spanEnd: sign.span.end, sourceStart: low, sourceEnd: high, traits: signTraits(sign) };
}

export function procedureMaterialConstraint(context: HpsgClauseContext, sign: HpsgSign): ProcedureMaterialConstraint | undefined {
  const shape = procedureMaterialShape(sign);
  if (!shape) return;
  const { argument, ...fields } = shape;
  const value = argumentValue(context, argument);
  const key = ["procedure-material", fields.owned, fields.traits, fields.spanStart, fields.spanEnd,
    fields.sourceStart, fields.sourceEnd, fields.argumentStart, fields.argumentEnd, value.id].join("|");
  return { ...fields, kind: "procedure-material", members: 0, rows: 1, features: 2,
    argumentValue: value, role: argument.role, participant: participantValue(context, argument), key, countFreeKey: key };
}

export function procedureMethodInputConstraint(context: HpsgClauseContext, sign: HpsgSign):
  ProcedureMethodInputConstraint | undefined {
  return procedureMethodConstraint(context, sign) ?? procedureMaterialConstraint(context, sign);
}

export function composeProcedureMethodConstraint(left: HpsgActiveConstraint, right: HpsgActiveConstraint):
  ProcedureAtomConstraint | undefined {
  const a = left as ProcedureMethodInputConstraint, b = right as ProcedureMethodInputConstraint;
  if (a.kind !== "procedure-method" || b.kind !== "procedure-material" ||
      a.argumentValue !== b.argumentValue || a.argumentStart !== b.argumentStart ||
      a.argumentEnd !== b.argumentEnd || a.actionEnd !== b.sourceEnd) return;
  // These are observations for the later growing sequence, not additional
  // admission conditions on the original fixed Method/material operation.
  let sequence: ProcedureMethodOccurrence | undefined;
  const occurrence = a.sequence;
  if (occurrence && occurrence.spanEnd === b.spanStart && occurrence.sourceEnd <= b.sourceStart) {
    const selection = selectSchema(occurrence.traits, b.traits, undefined, undefined, false);
    if (selection?.construction.kind === "head-adjunct" && selection.construction.operation === "unify" &&
        selection.construction.headSide === "left" && selection.motherType === "head-adjunct-phrase") {
      sequence = { ...occurrence, spanEnd: b.spanEnd, sourceEnd: b.sourceEnd,
        traits: (occurrence.traits | SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS.procedure) & ~SIGN_TRAIT_BITS.marked };
    }
  }
  const owned = a.owned + b.owned;
  const key = ["procedure-atom", a.methodVerb, Number(a.nonfinite), Number(a.cleansing), owned,
    procedureMethodOccurrenceKey(sequence)].join("|");
  return { kind: "procedure-atom", type: "head-adjunct-phrase", members: 1, rows: 1, features: 4, owned,
    sequence, methodVerb: a.methodVerb, nonfinite: a.nonfinite, cleansing: a.cleansing, key, countFreeKey: key };
}
