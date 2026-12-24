/**
 * EZMED's clinical course normal form.
 *
 * Grammar owns CanonicalSigClause and CanonicalParallelRegimen; this module
 * completes that canonical model with course-wide meaning used by execution
 * and by BOTH interchange adapters. It does not extend a FHIR datatype and
 * contains no extension URLs or version-specific sequence/retention markers.
 *
 * Unknown external fields stay in provenance and are never executed. The
 * syntax clauses are read-only evidence, not a second editable dosage truth.
 * A caller editing clinical fields creates the next authoritative course;
 * adapters serialize those fields and preserve unrelated source metadata.
 */
import { convertQuantityValue, sameConvertedQuantityValue } from "../utils/units";
import { additionalInstructionHasAdministrationAmount } from "../advice-coding";
import { statedFrameRelationOwner } from "../typed-action-relation";
import { isCadenceArgument } from "../timing-coding";
import { relationHasSemanticClass } from "../relation-terminology";
import { codingSystemWithSnomedDefault } from "../snomed";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation } from "../types";
import type {
  AdviceArgument,
  AdviceClockLimit,
  BodySiteSpatialRelation,
  CanonicalClinicalAdjuncts,
  CanonicalSigClause,
  CanonicalScheduleExpr,
  CanonicalActivityTimingExpr,
  CanonicalCycleDayConstraint,
  CanonicalOccurrenceCapExpr,
  CanonicalEventWindowExpr,
  MedicationCondition,
  TextRange,
  NextDueDoseOptions,
  TotalUnitsOptions,
} from "../types";
export { FhirPeriodUnit as DurationUnit, EventTiming as TimingEvent } from "../types";
import type {
  FhirPeriodUnit as DurationUnit,
  EventTiming as TimingEvent,
  FhirDayOfWeek as Weekday,
} from "../types";

/** An explicit source-owned procedure is not an unmeasured dose.
 * Any edited prescription fields still take precedence over that source. */
export function isUnscheduledProcedure(member: CanonicalAdministration,
  graph = member.syntax?.instructionGraph): boolean {
  const ownership = graph?.primaryOwnership;
  return !!ownership?.instructionOnly && !ownership.dose && ownership.administrationActionIndex === undefined &&
    !ownership.unresolvedFollowUpDose && !graph?.primaryAdministrationSpan && !graph?.opaqueSpans?.length &&
    !!graph?.actions.length && !member.amounts?.length && !member.carrierVolume && !member.method && !member.route &&
    !member.schedule?.recurrence && !member.schedule?.explicitEvents?.length && !member.unresolvedFollowUpDose;
}

/** A follow-up cadence or course can outlast the primary administration,
 * including when the repeated task consumes no medication. Only a
 * selected sequence endpoint establishes that dependency. */
export function timedRepeatFollowUp(graph: CanonicalSigClause["instructionGraph"], includePoint = false): boolean {
  if (!graph?.relations) return false;
  const primary = graph.primaryOwnership?.administrationActionIndex;
  for (const link of graph.relations) {
    if (link.kind !== AdviceRelation.Then || link.administrationTarget ||
        !link.administrationSource && (primary === undefined || link.fromActionIndex !== primary)) continue;
    const action = graph.actions[link.toActionIndex];
    if (action?.predicate.semanticClass !== "repeat" || action.force !== AdviceForce.Sequence ||
        action.polarity === AdvicePolarity.Negate || link.toActionIndex === primary) continue;
    for (const argument of action.args) {
      // A lone point matters for wording. It does not establish a
      // recurring course on an independent nonmedication procedure.
      if (includePoint && (argument.role === AdviceArgumentRole.Time && argument.relation ||
          argument.role === AdviceArgumentRole.Activity && relationHasSemanticClass(argument.relation, "temporal")) ||
          isCadenceArgument(argument) || argument.role === AdviceArgumentRole.Duration &&
          argument.relation === AdviceRelation.For && argument.quantity) return true;
    }
  }
  return false;
}

/** Only clocks tied to the primary procedure can restrict its daily rounds.
 * A relative clock on a separate instruction belongs to that instruction. */
export function primaryRoundLimits(graph: CanonicalSigClause["instructionGraph"]):
    { before?: AdviceClockLimit[]; after?: AdviceClockLimit[]; choices?: NonNullable<AdviceArgument["clockAlternatives"]>[] } | undefined {
  const primary = graph?.primaryOwnership?.administrationActionIndex;
  const action = primary !== undefined && graph?.actions[primary];
  if (!action) return undefined;
  let before: AdviceClockLimit[] | undefined, after: AdviceClockLimit[] | undefined;
  let choices: NonNullable<AdviceArgument["clockAlternatives"]>[] | undefined;
  const frameRelation = action.relation;
  const owner = statedFrameRelationOwner(action);
  // An interchange author can state the relation on the selected action.
  // A different explicit owner excludes that relation from this clock.
  const frameClockRelation = (!owner || owner.role === AdviceArgumentRole.Time) &&
    (frameRelation === AdviceRelation.Before || frameRelation === AdviceRelation.After) ? frameRelation : undefined;
  for (const arg of action.args) {
    if (arg.role !== AdviceArgumentRole.Time) continue;
    // The producer or decoder already classified the clinical constraints.
    // Raw wire metadata cannot supply or invalidate an execution limit.
    if (arg.clockAlternatives) {
      const complete: NonNullable<AdviceArgument["clockAlternatives"]> = [];
      for (const option of arg.clockAlternatives) if (!option.incomplete) complete.push(option);
      (choices ??= []).push(complete);
    }
    if (!arg.normalized ||
        !/^\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/u.test(arg.normalized)) continue;
    // The canonical producer states a Time's relation; this consumer
    // does not derive one from the frame's grammar.
    const relation = arg.relation ?? frameClockRelation;
    if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
      const limit: AdviceClockLimit = { relation, time: arg.normalized, quantity: arg.quantity };
      if (relation === AdviceRelation.Before) (before ??= []).push(limit);
      else (after ??= []).push(limit);
    }
  }
  return before || after || choices ? { before, after, choices } : undefined;
}

/** Shared clinical measurements are not a wire-format Quantity. Additional
 * coding metadata is preserved for exact export, but execution uses only the
 * explicitly known numeric value, unit and operator. */
export interface CanonicalMeasure {
  value?: number;
  unit?: string;
  system?: string;
  code?: string;
  comparator?: "<" | "<=" | ">=" | ">" | "~" | "ad";
  id?: string;
}
export interface CanonicalRange {
  low?: CanonicalMeasure;
  high?: CanonicalMeasure;
}
export interface CanonicalRatio {
  numerator?: CanonicalMeasure;
  denominator?: CanonicalMeasure;
}
export interface CanonicalExpression {
  name?: string;
  expression?: string;
  language?: string;
  description?: string;
  reference?: string;
}
export interface CanonicalConcept {
  text?: string;
  coding?: Array<{ system?: string; code?: string; display?: string; version?: string }>;
}
/** The standard semantic role shared by amount realization and wording audit. */
export function standardAmountRoleCode(
  coding: NonNullable<CanonicalConcept["coding"]>[number]
): "ordered" | "calculated" | undefined {
  return coding.system === "http://terminology.hl7.org/CodeSystem/dose-rate-type" &&
    (coding.code === "ordered" || coding.code === "calculated") ? coding.code : undefined;
}

/** An amount role needs clinical wording or coding; wire annotations alone
 * do not turn an ordinary scalar dose into a role-bearing amount. */
export function hasAmountRole(role: CanonicalConcept | undefined): boolean {
  if (!role) return false;
  if (role.text?.trim()) return true;
  if (role.coding) for (const coding of role.coding) if (coding.code || coding.display?.trim()) return true;
  return false;
}
/** Keep an incomplete ordered quantity in the labelled presentation.
 * A supplied zero is still a numeric primary dose. */
export function primaryAdministrationAmount(administration: CanonicalAdministration): CanonicalAmount | undefined {
  if (administration.amounts?.length !== 1) return undefined;
  const amount = administration.amounts[0], role = amount.role;
  if (!hasAmountRole(role)) return amount;
  if (amount.quantity && amount.quantity.value === undefined) return undefined;
  return role?.coding?.some(coding => standardAmountRoleCode(coding) === "ordered") ? amount : undefined;
}
/** One clinical quantity limit retains its scope, independent value choice,
 * period and source identity. Unlike R5's three maximum fields, this list can
 * represent several differently qualified or expression-based limits without
 * demoting the extras into an active compatibility extension. */
export interface AuthoredCountWording {count:number;scope:"period"|"administration";text:string}
export interface CanonicalDoseLimit {
  /** Original complete wording licensed by a selected count/scope. A change
   * to any of the three fields makes it an ordinary supplemental note. */
  authoredCountWording?:AuthoredCountWording;
  /** The authored text is the only representation of this limit's value. */
  valueAsText?: "count" | "quantity";
  /** Absent only for a supplied annotation-only wire scope; it is not an executable ceiling. */
  scope?: "dosage" | "period" | "administration" | "lifetime";
  amount?: CanonicalMeasure;
  count?: number;
  expression?: CanonicalExpression;
  period?: CanonicalMeasure;
  text?: string;
  /** Typed original wire limit; clinical execution uses the fields above. */
  provenance?: import("../types").FhirR6DoseLimit | import("../types").FhirRatio;
}
/** Understood clinical safety policy, not a bag of arbitrary restrictions.
 * Unrecognized FHIR annotations remain ONLY in external source provenance.
 * Dose limits at step/course scope reuse the same typed limit shape. */
export interface CanonicalSafety {
  ifExceeded?: string;
  limits?: CanonicalDoseLimit[];
  maximaDeclared?: boolean;
  requiresReview?: boolean;
}
export interface CanonicalAmount {
  quantity?: CanonicalMeasure;
  range?: CanonicalRange;
  expression?: CanonicalExpression;
  rate?: CanonicalMeasure;
  rateRange?: CanonicalRange;
  rateRatio?: CanonicalRatio;
  rateExpression?: CanonicalExpression;
  role?: CanonicalConcept;
  provenance?: Record<string, unknown>;
}

/** Recurrence and course length are separate meanings. Optional fields retain
 * partial structured input rather than guessing a missing rate or count. */
export interface CanonicalRecurrence {
  count?: number;
  countMax?: number;
  /** A supplied count annotation without either bound is not an open recurrence. */
  countUnresolved?: boolean;
  sharedCount?: CanonicalScheduleExpr["sharedCount"];
  frequency?: number;
  /** A supplied frequency annotation without a numeric bound is not an omitted frequency. */
  frequencyUnresolved?: true;
  /** All divided administrations occur on the first day of each whole civil-day interval. */
  frequencyWithinDay?: true;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: DurationUnit;
  occurrenceDuration?: number;
  occurrenceDurationMax?: number;
  occurrenceDurationUnit?: DurationUnit;
  occurrenceDurationComparator?: CanonicalMeasure["comparator"];
  /** Explicit endpoint quantities retain their independent units/qualifiers. */
  occurrenceDurationRange?: CanonicalRange;
  courseLength?: CanonicalMeasure;
  courseLengthRange?: CanonicalRange;
  calendarWindow?: { start?: string; end?: string };
  dayOfWeek?: Weekday[];
  clocks?: string[];
  anchors?: TimingEvent[];
  eventNouns?: CanonicalScheduleExpr["eventNouns"];
  /** A named anchor qualifying this single daily clock, rather than another occurrence. */
  clockQualifier?: TimingEvent;
  offset?: number;
  offsetMin?: number;
  offsetMax?: number;
  monthDays?: number[];
  weekdayOrdinal?: number;
  activityTiming?: CanonicalActivityTimingExpr[];
  occurrenceCap?: CanonicalOccurrenceCapExpr;
  clockWindow?: { start: string; end: string; endInclusive: boolean };
  eventWindow?: CanonicalEventWindowExpr;
  startOffset?: CanonicalMeasure;
  endOffset?: CanonicalMeasure;
  provenance?: Record<string, unknown>;
}
export interface CanonicalTiming {
  recurrence?: CanonicalRecurrence;
  explicitEvents?: string[];
  code?: CanonicalConcept;
  provenance?: Record<string, unknown>;
}

/** A boundary's anchor is interpreted once at import. A foreign/unknown event
 * remains available for editing, never guessed to be treatment start. */
export interface CanonicalBoundary {
  /** The previous-phase-next-day anchor denotes local midnight following
   * the predecessor's final occupied day, derived from its exclusive end.
   * previous-phase-end retains that exact exclusive end before a typed pause.
   * treatment-day-start denotes midnight of the order's local calendar day,
   * before applying its day displacement. treatment-start retains the clock.
   * Other non-treatment anchors need an external resolver; never reinterpret
   * them as treatment-relative dates. */
  anchor: "treatment-start" | "treatment-day-start" | "previous-phase-next-day" | "previous-phase-end" | "coded-event" | "resource-reference" |
    "definition" | "path" | "unresolved";
  contextCode?: CanonicalConcept & {
    /** Whole event-label translations selected by the originating provider. */
    i18n?: Record<string, string>;
  };
  contextReference?: CanonicalReference;
  contextDefinition?: string;
  contextPath?: string;
  description?: string;
  displacement?: CanonicalMeasure;
  displacementRange?: CanonicalRange;
  /** The original lexical production selected this exact textual event. A
   * source position supports wording only: no date, clock or medical code. */
  readonly selectedEventSpan?: Readonly<TextRange> & { readonly coding?: { system?: string; code: string } };
  /** Uninterpreted external metadata, not an executable anchor. */
  provenance?: Record<string, unknown>;
}
/** The two contextual boundaries share predecessor dependency ownership. */
export function isPreviousPhaseAnchor(
  anchor: CanonicalBoundary["anchor"] | undefined
): anchor is "previous-phase-next-day" | "previous-phase-end" {
  return anchor === "previous-phase-next-day" || anchor === "previous-phase-end";
}
/** The event is a separate condition on the member's relative opening. */
export function acceptsIndependentOnset(start: CanonicalBoundary | undefined): boolean {
  return start?.anchor === "coded-event" || start?.anchor === "unresolved";
}
export interface CanonicalChoice {
  groupId: string;
  branchId: string;
  /** An independent exclusive choice required within this selected branch. */
  nested?: CanonicalChoice;
}

/** A member is selected only when every enclosing choice membership is selected. */
export function canonicalChoiceSelected(
  choice: CanonicalChoice | undefined, selections?: Readonly<Record<string, string>>
): boolean {
  for (let membership = choice; membership; membership = membership.nested)
    if (selections?.[membership.groupId] !== membership.branchId) return false;
  return true;
}
/** Known external resource identity semantics. Extra foreign Reference
 * annotations are opaque source metadata, not additional clinical fields. */
export interface CanonicalReference {
  reference?: string;
  type?: string;
  identifier?: {
    system?: string;
    value?: string;
    use?: string;
    type?: CanonicalConcept;
    period?: { start?: string; end?: string };
  };
  display?: string;
  id?: string;
}
export interface CanonicalAdministration {
  kind: "administration";
  schedule?: CanonicalTiming;
  /** Recognized timing retained for display/interchange while eligibility is unresolved. Never executable. */
  provisionalSchedule?: CanonicalTiming;
  amounts?: CanonicalAmount[];
  /** Independently authored vehicle volume, separate from active dose and rate. */
  carrierVolume?: CanonicalMeasure;
  /** Descriptive, uncoded material belonging to the explicit carrier volume. */
  carrierMaterial?: string;
  stageOrdinal?: number;
  /** Typed parser member identity, independent of external dose sequence. */
  sourceMember?: number;
  /** Same-track phase dependencies by sourceMember identity. Presence marks
   * participating nodes; an empty list retains a referenced root identity. */
  phasePredecessors?: number[];
  onsetDays?: number;
  onsetReference?: "previous-phase-next-day" | "previous-phase-end" | "treatment-day-start";
  asNeeded?: boolean;
  targetCount?: number;
  /** Counted amounts may be totals or amounts for each anatomical target.
   * Native omission retains the established discrete per-target convention;
   * independent wire imports explicitly own their total quantity. */
  doseAllocation?: "total" | "per-target";
  target?: CanonicalConcept;
  siteReference?: CanonicalReference;
  siteSpatialRelation?: BodySiteSpatialRelation;
  route?: CanonicalConcept;
  method?: CanonicalConcept;
  text?: string;
  patientInstruction?: string;
  additionalInstructions?: CanonicalConcept[];
  predicate?: MedicationCondition;
  /** Selected-site conditions cannot allocate an undivided authored amount. */
  conditionAllocationUnresolved?: boolean;
  /** A separately measured dose follows this administration but its relative
   * timing is retained for review. It contributes no executable occurrence. */
  unresolvedFollowUpDose?: true;
  /** Selective allowance retained separately from a whole-administration predicate. */
  conditionTarget?: CanonicalClinicalAdjuncts["conditionTarget"];
  calendarPredicate?: MedicationCondition;
  excludedDates?: string[];
  excludedWeekdays?: Weekday[];
  limits?: CanonicalDoseLimit[];
  /** Understood safety policy; opaque source metadata lives in provenance. */
  safety?: CanonicalSafety;
  choice?: CanonicalChoice;
  choiceIssue?: boolean;
  phaseOrigin?: CanonicalMeasure;
  /** A member phase whose event origin is not a concrete treatment offset. */
  phaseStart?: CanonicalBoundary;
  /** Exclusive same-track transition, independent of this member's duration. */
  phaseEnd?: CanonicalBoundary;
  phaseOriginIssue?: boolean;
  delayMinutes?: number;
  /** An authored non-exact displacement, not a schedulable delay. */
  qualifiedDelay?: CanonicalMeasure;
  anchoredLength?: { quantity?: CanonicalMeasure; range?: CanonicalRange };
  cycleDays?: CanonicalCycleDayConstraint;
  contextIssue?: "conflicting-course-phase" | "missing-course-context";
  syntax?: CanonicalSigClause;
  provenance?: { format: "r5" | "r6" | "syntax"; data: Record<string, unknown>;
    /** False when preserved wording has no agreement proof for current clinical facts. */
    sourceTextVerified?: boolean;
    /** This exact component text had established source agreement; current clinical replay is separate. */
    sourceTextAgreed?: boolean;
    /** Original primary schedule clock ownership; independent graph clocks remain source facts. */
    sourceHasStructuredClocks?: boolean;
    /** A legacy wire graph supplied a pending follow-up without the status
     * field. Only its later clinical removal licenses explicit resolution. */
    sourceUnresolvedFollowUpDose?: true;
    /** Original primary schedule anchor ownership; independent graph events remain source facts. */
    sourceHasStructuredEvents?: boolean;
    /** Original structured primary site ownership; graph-only sites remain independent facts. */
    sourceHasStructuredSite?: boolean;
    /** Separate exact baselines for one selected generated numeric cadence code. */
    derivedTimingCode?: string;
    derivedTimingRepeat?: string;
    /** Original foreign fields retained inside an imported R5 row. Only
     * adapters inspect this source; execution reads the typed fields above. */
    retained?: Partial<import("../types").FhirR6Dosage> };
  missingContexts?: string[];
}
export interface CanonicalStage {
  administrations: CanonicalAdministration[];
  start?: CanonicalBoundary;
  end?: CanonicalBoundary;
  count?: number;
  /** Authored stage repetition with a primitive companion but no known scalar. */
  countUnresolved?: true;
  safety?: CanonicalSafety;
  provenance?: Record<string, unknown>;
}
/** A shared count belongs to the course cycle unless an explicit stage
 * repetition opens a new local allowance. Rendering and execution agree. */
export function stageRepeatsSharedAllowance(stage: Pick<CanonicalStage, "count">): boolean {
  return (stage.count ?? 1) > 1;
}

/** Repetition owned by one independent track, using its existing member identities. */
export interface CanonicalTrackCycle {
  members: number[];
  interval: CanonicalMeasure;
  /** Known total complete track cycles, including the first. */
  count?: number;
  /** An authored finite count has primitive metadata but no known scalar. */
  countUnresolved?: true;
}

export interface CanonicalCourse {
  kind: "course";
  stages: CanonicalStage[];
  trackCycles?: CanonicalTrackCycle[];
  instruction?: string;
  cycleInterval?: CanonicalMeasure;
  /** Total complete-course cycles, including the first; independent of each stage's local count. */
  cycleCount?: number;
  /** An authored finite count has primitive metadata but no known scalar. */
  cycleCountUnresolved?: true;
  safety?: CanonicalSafety;
  contextIssue?: "conflicting-course-phase" | "missing-course-context";
  provenance?: { format: "r5" | "r6" | "syntax"; data: Record<string, unknown>;
    /** Source preservation is independent of authority to replay that wording. */
    sourceTextVerified?: boolean;
    /** The producer established coverage of this exact header, independently of clinical replay. */
    sourceTextAgreed?: boolean };
}
/** Exact selected source ownership distinguishes generated course wording from
 * independently authored header directions across realization and interchange. */
export function courseNeedsAuthoredHeader(
  course: CanonicalCourse,
  selectedHeader: string,
  memberTranslation?: (member: CanonicalAdministration) => string | undefined
): boolean {
  if (course.provenance?.sourceTextAgreed === true ||
      course.provenance?.format === "syntax" && course.instruction === selectedHeader) return false;
  for (const stage of course.stages) for (const administration of stage.administrations) {
    const syntax = administration.syntax, graph = syntax?.instructionGraph;
    // A member can repeat the selected header in its base text yet
    // display a different, independently authored translation.
    if (administration.text === selectedHeader &&
        (memberTranslation?.(administration) ?? administration.text) === selectedHeader ||
        graph?.coverage?.complete && graph.sourceText === selectedHeader) return false;
    if (syntax?.rawText === selectedHeader && syntax.raw.text === selectedHeader &&
        syntax.raw.start === 0 && syntax.raw.end === selectedHeader.length &&
        graph?.sourceText === selectedHeader && syntax.leftovers.every(leftover =>
          graph.opaqueSpans?.some(opaque => opaque.start === leftover.start &&
            opaque.end === leftover.end && opaque.text === leftover.text))) return false;
  }
  return true;
}

export type CanonicalScheduleInput =
  | CanonicalCourse
  | CanonicalAdministration
  | readonly CanonicalAdministration[];
export type CanonicalSupplyOptions = Omit<TotalUnitsOptions, "dosage"> & { dosage: CanonicalScheduleInput };
export type CanonicalExecutionOptions = NextDueDoseOptions;
export interface CanonicalRegimenDueTimes {
  dosageIndex: number;
  stageOrdinal: number;
  phaseStart: string;
  timestamps: string[];
}

/** These direct semantic accessors intentionally know nothing about FHIR
 * extensions. Wire readers normalize at the boundary, once per input. */
export const measureOperator = (q: CanonicalMeasure | undefined) => q?.comparator;
export const administrationCondition = (a: CanonicalAdministration) => a.predicate;
export const administrationCalendarCondition = (a: CanonicalAdministration) => a.calendarPredicate;
export const administrationExcludedDates = (a: CanonicalAdministration) => a.excludedDates ?? [];
export const administrationExcludedWeekdays = (a: CanonicalAdministration) => a.excludedWeekdays ?? [];
export const administrationChoice = (a: CanonicalAdministration) => a.choice;
/** Reuse ordinary course owners for independently repeating tracks. No grouping
 * is needed for ordinary courses; administrations retain their source identities
 * and same-track phase dependencies. */
export function independentTrackCourses(course: CanonicalCourse, firstStageIndices?: number[]): CanonicalCourse[] | undefined {
  if (!course.trackCycles?.length) return undefined;
  const owner = new Map<number, CanonicalTrackCycle>();
  for (const cycle of course.trackCycles) for (const member of cycle.members) owner.set(member, cycle);
  const groups = new Map<CanonicalTrackCycle | undefined, CanonicalCourse>();
  for (let stageIndex = 0; stageIndex < course.stages.length; stageIndex++) {
    const stage = course.stages[stageIndex];
    const members = new Map<CanonicalTrackCycle | undefined, CanonicalAdministration[]>();
    for (const administration of stage.administrations) {
      const cycle = administration.sourceMember === undefined ? undefined : owner.get(administration.sourceMember);
      const selected = members.get(cycle);
      if (selected) selected.push(administration);
      else members.set(cycle, [administration]);
    }
    for (const [cycle, administrations] of members) {
      let view = groups.get(cycle);
      if (!view) {
        view = { kind: "course", stages: [],
          ...(cycle ? { cycleInterval: cycle.interval, cycleCount: cycle.count,
            cycleCountUnresolved: cycle.countUnresolved } : {}) };
        groups.set(cycle, view);
        firstStageIndices?.push(stageIndex);
      }
      view.stages.push({ ...stage, administrations });
    }
  }
  return [...groups.values()];
}

export const courseContextIssue = (c: CanonicalCourse) => c.contextIssue;
export const recurrenceOffset = (r: CanonicalRecurrence | undefined) => r?.offset;
export const recurrenceActivities = (r: CanonicalRecurrence | undefined) => r?.activityTiming;
export const administrationDelay = (a: CanonicalAdministration) => a.delayMinutes;
export const anchoredDuration = (a: Pick<CanonicalAdministration, "anchoredLength">) => a.anchoredLength;
export const recurrenceMonthDays = (r: CanonicalRecurrence | undefined) => r?.monthDays;
export const recurrenceCap = (r: CanonicalRecurrence | undefined) => r?.occurrenceCap;
export const administrationCycleDays = (a: CanonicalAdministration) => a.cycleDays;
export const recurrenceClockWindow = (r: CanonicalRecurrence | undefined) => r?.clockWindow;
export const recurrenceEventWindow = (r: CanonicalRecurrence | undefined) => r?.eventWindow;
/** Absolute-event ownership stays nominal; both execution fences follow
 * the event's elapsed displacement. Relative recurrence keeps its own origin. */
export function absoluteEventCycleDisplacement(administration: CanonicalAdministration): number | undefined {
  return administration.schedule?.explicitEvents?.length
    ? (administration.delayMinutes ?? 0) * 60000 : undefined;
}

/** Calendar facts own the opening separately from actual PRN use.
 * Execution may supply its already-resolved bound; calendar-only consumers
 * retain their existing date admission. Event-relative timing and unresolved
 * choices cannot prove an opening. A selected same-track event may refine an
 * already-owned open-predecessor cut; it cannot truncate an authored finite
 * course. Clinical use retains its own guard. */
function administrationHasCalendarOpening(
  a: CanonicalAdministration, resolvedStart?: Date | null, selectedEvent = false
): boolean {
  const repeat = a.schedule?.recurrence, dates = a.schedule?.explicitEvents;
  const dated = resolvedStart || repeat?.calendarWindow?.start ||
    (repeat?.clocks?.length || repeat?.clockWindow) && dates?.length && dates.every(date => date.length === 10);
  return Boolean(dated &&
    (repeat?.clocks?.length || repeat?.clockWindow || !a.schedule?.explicitEvents?.length) &&
    (!repeat?.anchors?.length || selectedEvent) && !a.calendarPredicate &&
    !a.choice && !a.choiceIssue);
}
export function administrationHasDatedStart(
  a: CanonicalAdministration, resolvedStart?: Date | null, selectedEvent = false
): boolean {
  return !a.asNeeded && !a.predicate && administrationHasCalendarOpening(a, resolvedStart, selectedEvent);
}

/** Clock, weekday and month-day selection defer a calendar cut to execution.
 * A clinical guard or PRN use does not move an authored clock to midnight;
 * clockless clinical conditions retain their existing admission. */
export function administrationHasDatedSelectedStart(
  a: CanonicalAdministration, resolvedStart?: Date | null, selectedEvent = false
): boolean {
  const repeat = a.schedule?.recurrence;
  return Boolean((repeat?.clocks?.length || repeat?.clockWindow ||
    (repeat?.dayOfWeek?.length || repeat?.monthDays?.length || selectedEvent && repeat?.anchors?.length) &&
      !a.predicate && !a.asNeeded) && administrationHasCalendarOpening(a, resolvedStart, selectedEvent));
}

/** The earliest successor date owns any calendar-only cutoff. Selected clocks,
 * calendar days or elapsed displacement leave the exact cut to execution; an unselected date-only member
 * on the same day opens first, at midnight. */
export function earliestCalendarOpening(administrations: readonly CanonicalAdministration[]):
  { start: string; deferred: boolean } | undefined {
  let opening: { start: string; deferred: boolean } | undefined;
  for (const administration of administrations) {
    // Unselected alternatives, calendar-day conditions and clockless optional
    // use cannot prove a replacement. Keep looking for an independently
    // authored opening; selected clocks retain their deferred execution owner.
    if (administration.choice || administration.choiceIssue || administration.calendarPredicate ||
        administration.asNeeded && !administrationHasDatedSelectedStart(administration)) continue;
    const timing = administration.schedule;
    let start = timing?.recurrence?.calendarWindow?.start;
    if (!start) for (const event of timing?.explicitEvents ?? []) {
      if (start === undefined || event < start) start = event;
    }
    if (!start) continue;
    const deferred = Boolean(administration.delayMinutes) ||
      Boolean(timing?.recurrence?.anchors?.length) ||
      start.length === 10 && administrationHasDatedSelectedStart(administration);
    if (!opening || start < opening.start) opening = { start, deferred };
    else if (start === opening.start && !deferred) opening.deferred = false;
  }
  return opening;
}

/** Intersect usable scoped maxima in the administration's quantity unit.
 * Incomplete or incomparable retained constraints do not erase another
 * known maximum. `multiple` records constraints still requiring evaluation. */
export function numericAdministrationLimits(
  a: CanonicalAdministration,
  strength?: Parameters<typeof convertQuantityValue>[3]
): {
  administration?: CanonicalMeasure;
  lifetime?: CanonicalMeasure;
  multiple: boolean;
} {
  let administration: CanonicalMeasure | undefined;
  let lifetime: CanonicalMeasure | undefined;
  let administrationUnit: CanonicalMeasure | undefined, lifetimeUnit: CanonicalMeasure | undefined;
  let administrationValue: number | undefined, lifetimeValue: number | undefined;
  let multiple = false;
  let dose: CanonicalMeasure | undefined;
  let doseResolved = false;
  for (const limit of a.limits ?? []) {
    if (limit.scope !== "administration" && limit.scope !== "lifetime") continue;
    const bound = limit.amount;
    // Open upper bounds retain their operator; the execution owner decides
    // which complete administrations fit without replacing the authored dose.
    const strictMaximum = bound?.comparator === "<";
    if (limit.period || limit.expression || bound?.value === undefined ||
        !Number.isFinite(bound.value) || bound.value < 0 ||
        (bound.comparator && bound.comparator !== "~" && bound.comparator !== "<=" && !strictMaximum)) {
      multiple = true;
      continue;
    }
    if (!doseResolved) {
      const amount = a.amounts?.[0];
      const high = amount?.range?.high;
      // Metadata alone does not make the upper endpoint measurable. Match
      // supply's numeric endpoint while retaining both authored quantities.
      dose = amount?.quantity ??
        (high?.value !== undefined && Number.isFinite(high.value) && high.value > 0
          ? high : amount?.range?.low);
      doseResolved = true;
    }
    // A supplied dose, including a unitless count, owns the comparison basis.
    // Without a dose quantity, the first bound with a unit identity owns the
    // scope. Keep returning the original winning quantity and its metadata.
    const target = (dose?.value !== undefined || dose?.code || dose?.unit ? dose : undefined) ??
      (limit.scope === "administration" ? administrationUnit : lifetimeUnit) ??
      (bound.code || bound.unit ? bound : undefined);
    const value = target ? convertQuantityValue(bound.value, bound, target, strength) : null;
    if (value === null || !Number.isFinite(value)) {
      multiple = true;
      continue;
    }
    const previous = limit.scope === "administration" ? administration : lifetime;
    const previousValue = limit.scope === "administration" ? administrationValue : lifetimeValue;
    // A code-only cap and a dimensional cap can both match the dose without
    // matching one another. Keep their common-basis values alongside the
    // authored winner. Direct comparison still preserves exact same-scale values.
    const compared = previous ? convertQuantityValue(bound.value, bound, previous, strength) : null;
    const equal = previous && (compared !== null
      ? sameConvertedQuantityValue(compared, previous.value!, bound, previous, strength)
      : sameConvertedQuantityValue(value, previousValue!, bound, target, strength) ||
        sameConvertedQuantityValue(value, previousValue!, previous, target, strength));
    const tighter = !previous || (equal
      ? strictMaximum && previous.comparator !== "<"
      : (compared ?? value) < (compared !== null ? previous.value! : previousValue!));
    if (limit.scope === "administration") {
      administrationUnit ??= target;
      if (tighter) { administration = bound; administrationValue = value; }
    } else {
      lifetimeUnit ??= target;
      if (tighter) { lifetime = bound; lifetimeValue = value; }
    }
  }
  return { administration, lifetime, multiple };
}

/** Choose the last fully numeric source constraint where the clinical API
 * expects a single bound; other choices remain retained and explicitly
 * unevaluated. Period constraints are consumed independently by the engine. */
export function singleNumericLimit(
  a: CanonicalAdministration,
  scope: "administration" | "lifetime"
): CanonicalMeasure | undefined {
  let value: CanonicalMeasure | undefined;
  for (const limit of a.limits ?? []) {
    if (limit.scope === scope && limit.amount && !limit.period && !limit.expression) value = limit.amount;
  }
  return value;
}
export function hasPeriodLimits(a: CanonicalAdministration): boolean {
  return a.limits?.some((limit) => limit.scope === "period") ?? false;
}

/** Nonnegative treatment-relative positions keep calendar months distinct
 * from civil days. Cross-unit order is known only when conservative calendar
 * bounds do not overlap; these bounds never become an executable duration. */
export interface RegimenPosition { unit: 'd' | 'mo'; value: number }
export function compareRegimenPositions(
  left: RegimenPosition,
  right: RegimenPosition
): -1 | 0 | 1 | undefined {
  if (left.value === 0 && right.value === 0) return 0;
  if (left.value === 0) return -1;
  if (right.value === 0) return 1;
  if (left.unit === right.unit) {
    return left.value < right.value ? -1 : left.value > right.value ? 1 : 0;
  }
  const leftMin = left.unit === 'mo' ? left.value * 28 : left.value;
  const leftMax = left.unit === 'mo' ? left.value * 31 : left.value;
  const rightMin = right.unit === 'mo' ? right.value * 28 : right.value;
  const rightMax = right.unit === 'mo' ? right.value * 31 : right.value;
  return leftMax < rightMin ? -1 : rightMax < leftMin ? 1 : undefined;
}

function expressionHasContent(expression: CanonicalExpression | undefined): boolean {
  return Boolean(expression && (expression.expression || expression.reference ||
    expression.description || expression.name));
}

/** Text and foreign Element metadata alone do not establish clinical facts
 * that can replace an authored instruction with a generated preview. */
export function administrationHasAmountFacts(
  a: Pick<CanonicalAdministration, "amounts" | "additionalInstructions">,
  includeRates = true
): boolean {
  const amounts = a.amounts;
  if (amounts) for (let index = 0; index < amounts.length; index++) {
    const amount = amounts[index];
    if (amount.quantity?.value !== undefined || amount.range?.low?.value !== undefined ||
        amount.range?.high?.value !== undefined || expressionHasContent(amount.expression) || includeRates && (
          amount.rate?.value !== undefined || amount.rateRange?.low?.value !== undefined ||
          amount.rateRange?.high?.value !== undefined || amount.rateRatio?.numerator?.value !== undefined ||
          expressionHasContent(amount.rateExpression))) return true;
  }
  // Coded qualitative amounts use the same typed administration templates
  // as clause realization. Unrelated advice cannot replace source-only dose
  // wording, and opaque text never supplies an amount here.
  const instructions = a.additionalInstructions;
  if (instructions) for (let index = 0; index < instructions.length; index++) {
    const codings = instructions[index].coding;
    if (!codings) continue;
    for (let codingIndex = 0; codingIndex < codings.length; codingIndex++) {
      const coding = codings[codingIndex];
      const system = codingSystemWithSnomedDefault(coding);
      if (coding.code && system !== undefined &&
          additionalInstructionHasAdministrationAmount(system, coding.code)) return true;
    }
  }
  return false;
}
