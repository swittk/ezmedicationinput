import { AdviceArgumentRole, FhirDayOfWeek, type AdviceArgument, type AdviceFrame, type AdviceRelation, type MedicationInstructionActionDefinition, type TextRange } from "./types";
import { relationHasSemanticClass } from "./relation-terminology";

/** Only this registered construction makes the measured interval a displacement
 * from the procedure. Wait uses the same argument parser but can introduce a
 * following administration; its Activity is not a locally owned Stop anchor. */
export function ownsProcedureDisplacement(definition: MedicationInstructionActionDefinition | undefined): boolean {
  return definition?.semanticClass === "stop" && definition.argumentParser === "duration-activity";
}

// The lexical bounded Destination can be a provisional Place. Its original
// slot identity must survive the governed argument's immutable refinements
// without making that provisional Place an executable medication recipient.
const provisionalDestinations = new WeakSet<AdviceArgument>();
const destinationSources = new WeakMap<AdviceArgument | TextRange, AdviceArgumentRole | "opaque">();
export function noteUnresolvedDestination(argument: AdviceArgument): AdviceArgument {
  provisionalDestinations.add(argument);
  return argument;
}
export function selectedDestinationSource(argument: AdviceArgument): AdviceArgumentRole | "opaque" | undefined {
  return destinationSources.get(argument.span ?? argument);
}
export function governedPreparationDestination(argument: AdviceArgument | undefined,
  relation: AdviceRelation | undefined, source: TextRange | undefined): AdviceArgument | undefined {
  const selected = governedActionComplement(argument, relation, source);
  if (argument && selected)
    destinationSources.set(selected.span ?? selected, provisionalDestinations.has(argument) ? "opaque" : argument.role);
  return selected;
}

/** The governor and its selected nominal are one typed complement.
 * Its relation belongs to this daughter, never to a sibling selected later. */
export function governedActionComplement(
  argument: AdviceArgument | undefined,
  relation: AdviceRelation | undefined,
  source?: TextRange
): AdviceArgument | undefined {
  if (!argument || relation === undefined) return argument;
  return { ...argument, relation, span: argument.span ?? source };
}

/** Direct Sites have no governor. No Time or other sibling changes this fact. */
export function selectedActionSiteRelation(frame: AdviceFrame, site?: AdviceArgument): AdviceRelation | undefined {
  const target = site ?? frame.args.find(argument => argument.role === AdviceArgumentRole.Site) ??
    frame.args.find(argument => argument.role === AdviceArgumentRole.Object &&
      relationHasSemanticClass(argument.relation, "locative"));
  const relation = target?.relation;
  return relation && relationHasSemanticClass(relation, "locative") ? relation : undefined;
}

/** The legacy frame summary names this already-selected temporal daughter. */
export function frameRelationNamesTemporalArgument(frame: AdviceFrame, argument: AdviceArgument): boolean {
  return frame.relation !== undefined && argument.relation === frame.relation &&
    (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity);
}

/** A clock keeps its type under a relative governor, even when it cannot
 * realize a direct dosing point. */
export function isClockTimeArgument(arg: AdviceArgument): arg is AdviceArgument & { normalized: string } {
  return arg.role === AdviceArgumentRole.Time && !!arg.normalized &&
    /^[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?$/.test(arg.normalized);
}


const FHIR_DAYS_OF_WEEK = new Set<string>([
  FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
  FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday, FhirDayOfWeek.Sunday
]);

/** The normalized argument is a registered weekday, not another Time kind. */
export function isWeekdayTimeArgument(arg: AdviceArgument): boolean {
  return arg.role === AdviceArgumentRole.Time && !!arg.normalized && FHIR_DAYS_OF_WEEK.has(arg.normalized);
}

/** Direct participant roles whose authored nominal can contain its own Amount. */
export function measuredParticipantRole(role: AdviceArgumentRole): boolean {
  return role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme ||
    role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Material;
}

export function quantityOnlyInstructionArgument(arg: AdviceArgument | undefined): boolean {
  return Boolean(arg?.quantity && !arg.conceptId && !arg.coding && !arg.codings?.length &&
    (arg.normalized !== undefined && arg.normalized === arg.quantity.unit ||
      arg.normalized === undefined && !arg.i18n && arg.quantity.value !== undefined &&
      arg.text.replace(/\s+/gu, "") === `${arg.quantity.value}${arg.quantity.unit ?? ""}`));
}
