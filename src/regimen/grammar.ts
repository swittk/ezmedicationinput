import { COMPOUND_DOSE_UNITS, DOSE_TARGET_DAYPART_CLOCK_RANGES, isNextDayScheduleRule } from "../hpsg/lexical-classes";
import { hasEventScheduleAnchor, hasRecurringSchedule } from "../hpsg/projection";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, type AdviceFrame, type CanonicalSigClause } from "../types";
import type {
  BoundaryDecision,
  BoundarySite,
  CoordinationConnectorKind,
  CoordinationScopeFacts,
  Evidence,
  Proposal,
  ProbeSummary,
  RegimenSemanticConstruction,
  RegimenSemanticSelection,
  TrailingInstructionScopeFacts
} from '../hpsg/signature';

/** Each independent dose must carry its own selected leading indication.
 * Probe spans are local to the proposed clause, before carry-forward. */
export function hasFrontedPrnDose(probe: ProbeSummary): boolean {
  return probe.complete && probe.prn && probe.hasDose && probe.method &&
    !!probe.clause.prn?.reason && probe.clause.evidence.some(e =>
      e.lexicalCategory === "prn" && e.spans.some(span => span.start === 0));
}

/** A recognized modifier of an administration remains meaningful even when
 * it cannot be assigned a clock time (for example an accompanying snack).
 * @param clause Source-typed clause whose explicit dose is being segmented.
 */
export function hasAdministrationAdjunct(clause: CanonicalSigClause): boolean {
  return Boolean(clause.additionalInstructions?.some(instruction =>
    instruction.frames?.some(frame =>
      frame.predicate.semanticClass === 'administration' &&
      frame.polarity !== AdvicePolarity.Negate &&
      (frame.relation === AdviceRelation.With || frame.relation === AdviceRelation.Before ||
       frame.relation === AdviceRelation.After || frame.relation === AdviceRelation.During) &&
      frame.args.some(arg => arg.role !== AdviceArgumentRole.Amount && Boolean(arg.text.trim()))
    )
  ));
}

/** A selected civil interval locates an independently continuing phase. */
export function hasContinuingRelativePhase(
  clause: CanonicalSigClause, interval: ProbeSummary["relativeAdministrationInterval"]
): boolean {
  const schedule = clause.schedule;
  return Boolean(interval && schedule &&
    (schedule.administrationOffsetMinutes !== undefined || interval.unit === FhirPeriodUnit.Month) &&
    schedule.treatmentStartOffsetDays === undefined && !schedule.phaseStartReference &&
    (clause.regimenAdjustment || hasRecurringSchedule(schedule, false) || schedule.timingCode) &&
    !clause.prn?.enabled &&
    (interval.unit === FhirPeriodUnit.Day || interval.unit === FhirPeriodUnit.Week || interval.unit === FhirPeriodUnit.Month));
}

/** Typed boundary facts are a separate signature from the production clause grammar. */
export interface BoundaryFacts {
  site: BoundarySite; left: ProbeSummary; right: ProbeSummary; inheritedAdministration: boolean;
  connectorKind: CoordinationConnectorKind;
  explicitRightUnit: boolean; rightOpensClock: boolean; rightOpensNumber: boolean; rightHasProcedure: boolean; rightAfterFirstAdministration: boolean;
  rightRepeatsAdministration: boolean;
  productPurpose?: { start: number; end: number };
  leftDateSpan: boolean; rightDateSpan: boolean;
  leftTargetCue: boolean; rightTargetCue: boolean;
}
interface Constraint { feature: string; satisfied: (facts: BoundaryFacts) => boolean }
interface Construction { id: string; priority: number; constraints: readonly Constraint[]; relation: Proposal['relation']; acceptsAdjacentDose?: boolean; inheritFollowingDuration?: boolean; preserveRelationAtSequenceSurface?: boolean; semanticLicense?: Proposal['semanticLicense'] }
interface SemanticConstraint {
  feature: string;
  satisfied: (facts: CoordinationScopeFacts) => boolean;
}
interface SemanticConstruction extends RegimenSemanticConstruction {
  constraints: readonly SemanticConstraint[];
}
const constraint = (feature: string, satisfied: Constraint['satisfied']): Constraint => ({ feature, satisfied });
const coordinationOrSequence = constraint('connector.coordination-or-sequence', f => f.site.kind === 'coordination' || f.site.kind === 'sequence');
const conjunctionOrSequence = constraint('connector.conjunction-or-sequence', f =>
  f.site.kind === 'sequence' || f.connectorKind !== 'disjunction');
const usableLeft = constraint('left.head-or-inherited-complete-schedule', f => f.left.hasHead ||
  f.inheritedAdministration && f.left.complete && f.left.hasSchedule);
const scheduledRight = [
  constraint('right.not-procedural', f => !f.rightHasProcedure),
  constraint('right.complete', f => f.right.complete),
  constraint('right.hasSchedule', f => f.right.hasSchedule)
];
const scheduleRight = [
  ...scheduledRight, constraint('right.omitsHead', f => !f.right.hasHead)
];
const targetSetsDiffer = (left: readonly string[], right: readonly string[]) =>
  left.length !== right.length || left.some(value => right.indexOf(value) < 0);
const clocksDiffer = (a: readonly string[], b: readonly string[]) => a.length !== b.length || a.some((v, i) => v !== b[i]);
const hasSameDayAnchor = (clause: CanonicalSigClause) => Boolean(
  clause.schedule?.timeOfDay?.length ||
  clause.schedule?.eventWindow ||
  clause.schedule?.when?.some(event => event !== EventTiming.Immediate)
);
const hasPhaseBoundary = (clause: CanonicalSigClause) => Boolean(
  clause.schedule && (
    clause.schedule.duration !== undefined || clause.schedule.durationMax !== undefined ||
    clause.schedule.durationUnit !== undefined || clause.schedule.boundsStart !== undefined ||
    clause.schedule.boundsEnd !== undefined || clause.schedule.calendarEvents?.length ||
    clause.schedule.count !== undefined || clause.schedule.countMax !== undefined ||
    clause.schedule.occurrenceCap ||
    clause.schedule.treatmentStartOffsetDays !== undefined ||
    clause.schedule.administrationOffsetMinutes !== undefined
  )
);

/** A repeated method can omit its amount when it starts a compatible cadence phase. */
const hasSameAdministrationCadence = (facts: BoundaryFacts): boolean => {
  const { left, right } = facts;
  if (facts.site.kind !== 'sequence' || !left.hasDose || right.hasDose ||
      !right.hasRecurringCadence || facts.rightAfterFirstAdministration ||
      hasImplicitSingleCount(left.clause)) return false;
  const leftMethod = left.clause.method?.coding, rightMethod = right.clause.method?.coding;
  if (!leftMethod?.code || leftMethod.code !== rightMethod?.code ||
      leftMethod.system !== rightMethod.system || leftMethod.version !== rightMethod.version) return false;
  if (right.productFormKey && right.productFormKey !== left.productFormKey) return false;
  const leftRoute = left.clause.route?.code, rightRoute = right.clause.route?.code;
  if (rightRoute !== undefined && leftRoute !== undefined && rightRoute !== leftRoute) return false;
  return !right.hasTargets || !targetSetsDiffer(left.targets, right.targets);
};

/** A source-unowned single count is an execution default, not a written
 * schedule or phase bound. Both boundary planning and cadence inheritance use
 * this same distinction before a later adjunct completes the administration. */
export function hasImplicitSingleCount(clause: CanonicalSigClause): boolean {
  return clause.schedule?.count === 1 && !clause.evidence.some(item =>
    (item.scheduleFields?.indexOf("count") ?? -1) >= 0 &&
    item.spans.some(span => span.start >= 0 && span.end <= clause.rawText.length));
}

/** A postposed onset completes a dose whose only timing is local runtime
 * or delay. Independent recurrence, anchored positions and authored bounds
 * remain capable of establishing a separate treatment phase. */
export function canReceivePostposedOnset(probe: ProbeSummary): boolean {
  if (!probe.hasDose) return false;
  if (!probe.hasSchedule) return true;
  const clause = probe.clause, schedule = clause.schedule;
  return !hasRecurringSchedule(schedule) && !schedule?.timingCode &&
    !schedule?.clockWindow && !schedule?.eventWindow && !schedule?.activityTiming?.length &&
    schedule?.treatmentStartOffsetDays === undefined && schedule?.phaseStartReference === undefined &&
    schedule?.duration === undefined && schedule?.durationMax === undefined &&
    schedule?.boundsStart === undefined && schedule?.boundsEnd === undefined &&
    schedule?.timingReference === undefined && schedule?.countMax === undefined &&
    (schedule?.count === undefined || hasImplicitSingleCount(clause));
}

/** A single clock without independent recurrence or phase boundaries can
 * locate the initial administration in an explicitly ordered clock sequence. */
export function singleClockWithoutRecurrence(schedule: CanonicalSigClause['schedule']): string | undefined {
  if (schedule?.timeOfDay?.length !== 1 || schedule.when?.length || schedule.eventAlternatives?.length ||
      schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
      schedule.period !== undefined || schedule.periodMax !== undefined || schedule.periodUnit !== undefined ||
      schedule.timingCode || (schedule.count !== undefined && schedule.count !== 1) || schedule.countMax !== undefined ||
      schedule.sharedCount ||
      schedule.duration !== undefined || schedule.durationMax !== undefined || schedule.durationUnit !== undefined ||
      schedule.boundsStart || schedule.boundsEnd || schedule.calendarEvents?.length ||
      schedule.dayOfWeek?.length || schedule.dayOfMonth?.length || schedule.weekdayOrdinal !== undefined ||
      schedule.clockWindow || schedule.eventWindow || schedule.activityTiming?.length ||
      schedule.repeatCycle || schedule.cycleDayConstraint || schedule.occurrenceCap ||
      schedule.treatmentStartOffsetDays !== undefined || schedule.phaseStartReference || schedule.timingReference ||
      schedule.administrationOffsetMinutes !== undefined || schedule.administrationDuration !== undefined ||
      schedule.administrationDurationRange || schedule.offset !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return undefined;
  return schedule.timeOfDay[0];
}

/** A complete NEXT point after a single clock locates a later administration.
 * The ordinary coordinator keeps same-day lists intact unless the right
 * daughter carries this explicit next-day origin. Existing sequence completion
 * supplies the predecessor's occupied day; no event clock is inferred here. */
function typedNextPoint(f: BoundaryFacts): boolean {
  if (!(f.site.kind === "sequence" || f.site.kind === "coordination" && f.connectorKind === "conjunction") ||
      !f.left.complete || !f.left.hasDose || f.left.prn || f.right.prn ||
      singleClockWithoutRecurrence(f.left.clause.schedule) === undefined) return false;
  const schedule = f.right.clause.schedule;
  // Projection's finite NEXT-day bound describes these same positions; it is
  // not an independently authored course duration or recurring cadence.
  // Existing sequence seams retain their licensed continuation construction.
  const nextDayDuration = f.site.kind === "coordination" &&
    schedule?.duration === 1 && schedule.durationUnit === FhirPeriodUnit.Day &&
    !schedule.evidence?.some(item => item.scheduleFields?.some(field =>
      field === "duration" || field === "durationMax" || field === "durationUnit"));
  return Boolean(schedule?.phaseStartReference === "treatment-day-start" &&
    schedule.treatmentStartOffsetDays === 1 &&
    (schedule.count === 1 || (schedule.timeOfDay?.length ?? 0) > 1 && schedule.count === schedule.timeOfDay!.length) &&
    schedule.countMax === undefined &&
    !f.right.hasRecurringCadence && !f.right.hasOffset && !f.right.hasDates &&
    schedule.frequencyMax === undefined && schedule.periodMax === undefined && schedule.periodUnit === undefined &&
    schedule.durationMax === undefined &&
    (schedule.duration === undefined && schedule.durationUnit === undefined || nextDayDuration) &&
    !schedule.boundsStart && !schedule.boundsEnd && !schedule.occurrenceCap &&
    !schedule.clockWindow && !schedule.eventWindow && !schedule.activityTiming?.length &&
    !schedule.repeatCycle && !schedule.cycleDayConstraint && !schedule.dayOfMonth?.length &&
    schedule.weekdayOrdinal === undefined &&
    schedule.evidence?.some(item => isNextDayScheduleRule(item.rule)));
}

/** An explicit later number may omit the repeated dose unit after THEN.
 * The typed predecessor supplies the unit; the recipient keeps its own
 * amount and comparator. A repeated selected head may also omit the unit
 * when it explicitly refers to the preceding timing; independent heads may not. */
const hasContinuationDoseUnit = (f: BoundaryFacts): boolean =>
  f.explicitRightUnit || f.site.kind === 'sequence' &&
    (!f.right.method || f.right.clause.schedule?.timingReference === 'previous' &&
      equalStructuredValues(f.left.clause.method, f.right.clause.method)) &&
    f.right.hasDose &&
    (Boolean(f.left.clause.dose?.unit) || f.inheritedAdministration && f.left.hasDose && !f.left.method) ||
  // "1 tab qam and 2 qhs": a conjoined bare amount with its own time or
  // anatomy elides the same unit.
  f.site.kind === 'coordination' && f.connectorKind === 'conjunction' && !f.right.method &&
    f.right.clause.dose?.value !== undefined && Boolean(f.left.clause.dose?.unit) &&
    (!f.right.clause.dose.unit || f.right.clause.dose.unit === f.left.clause.dose!.unit) &&
    // Calendar days and clock-range members are not amounts.
    !f.rightOpensClock && f.rightOpensNumber &&
    (f.left.hasTargets && f.right.hasTargets ||
      f.left.hasSchedule && Boolean(f.right.clause.schedule?.when?.length || f.right.clause.schedule?.timeOfDay?.length) &&
        !f.right.clause.schedule?.clockWindow);

/** Mixed anchors share one day only when the existing daypart window proves
 * their authored order. No event clock is chosen; overlapping/wrapping ranges
 * retain the sequential reading, and pure event pairs retain their policy. */
function sameDayAnchorOrder(f: BoundaryFacts): boolean {
  const left = f.left.clocks, right = f.right.clocks;
  if (!left.length && !right.length) return true;
  if (left.length && right.length) return left[left.length - 1] <= right[0];
  const clockFirst = Boolean(left.length);
  const clock = clockFirst ? left[left.length - 1] : right[0];
  const schedule = (clockFirst ? f.right : f.left).clause.schedule;
  const events = schedule?.when;
  if (!events?.length || f.left.hasOffset || f.right.hasOffset || schedule?.eventWindow || schedule?.clockWindow) return false;
  const minutes = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5)) +
    Number(clock.slice(6) || 0) / 60;
  return events.every(event => {
    const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
    return Boolean(range && range.startHour < range.endHour &&
      (clockFirst ? minutes <= range.startHour * 60 : minutes >= range.endHour * 60));
  });
}

const SAME_DAY_DOSE_CONSTRAINTS: readonly Constraint[] = [
    constraint('connector.sequence', f => f.site.kind === 'sequence'),
    constraint('left.complete', f => f.left.complete),
    constraint('right.complete', f => f.right.complete),
    constraint('left.hasDose', f => f.left.hasDose),
    constraint('right.hasDose', f => f.right.hasDose),
    constraint('right.explicit-or-inherited-unit', hasContinuationDoseUnit),
    constraint('left.hasSameDayAnchor', f => hasSameDayAnchor(f.left.clause)),
    constraint('right.hasSameDayAnchor', f => hasSameDayAnchor(f.right.clause)),
    constraint('clocks.preserve-sequence-order', sameDayAnchorOrder),
    constraint('left.omitsPhaseBoundary', f => !hasPhaseBoundary(f.left.clause)),
    constraint('right.omitsPhaseBoundary', f => !hasPhaseBoundary(f.right.clause)),
    constraint('right.not-procedural', f => !f.rightHasProcedure),
    constraint('right.not-after-first-administration', f => !f.rightAfterFirstAdministration)
];

const semanticConstraint = (
  feature: string,
  satisfied: SemanticConstraint['satisfied']
): SemanticConstraint => ({ feature, satisfied });

/**
 * Distributive cadence is licensed only for a coordinated dose continuation.
 * The right daughter is the scoped cadence donor; an independently headed,
 * incomplete, conflicting, or already-timed daughter cannot participate.
 */
export const COORDINATION_SCOPE_CONSTRUCTIONS: readonly SemanticConstruction[] = [{
  id: 'hpsg.cx.coordination.event-timing-ellipsis-with-trailing-course-duration',
  priority: 955,
  operation: 'inherit-event-timing-and-share-trailing-course-duration',
  constraints: [
    semanticConstraint('relation.typed-event-timing-ellipsis', f => f.relation.semanticLicense === 'event-timing-ellipsis'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.administration', f => f.leftAdministrationContext),
    semanticConstraint('left.schedule', f => f.leftHasSchedule),
    semanticConstraint('right.schedule', f => f.rightHasSchedule),
    semanticConstraint('right.omits-dose-head', f => !f.rightExplicitDose && !f.rightExplicitHead),
    semanticConstraint('left.omitsCourseDuration', f => !f.leftHasCourseDuration),
    semanticConstraint('right.hasCourseDuration', f => f.rightHasCourseDuration),
    semanticConstraint('right.hasTrailingCourseDuration', f => f.rightHasTrailingCourseDuration)
  ]
}, {
  id: 'hpsg.cx.coordination.event-timing-ellipsis',
  priority: 950,
  operation: 'inherit-event-timing-administration',
  constraints: [
    semanticConstraint('relation.typed-event-timing-ellipsis', f =>
      f.relation.semanticLicense === 'event-timing-ellipsis' || f.relation.semanticLicense === 'additive-timing'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.administration', f => f.leftAdministrationContext),
    semanticConstraint('left.schedule', f => f.leftHasSchedule),
    semanticConstraint('right.schedule', f => f.rightHasSchedule),
    semanticConstraint('right.licensed-head', f => f.relation.semanticLicense === 'additive-timing' ||
      !f.rightExplicitDose && !f.rightExplicitHead)
  ]
}, {
  id: 'hpsg.cx.coordination.dosed-head-ellipsis-with-trailing-course-duration',
  priority: 945,
  operation: 'inherit-administration-head-and-share-trailing-course-duration',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.licensed-dosed-coordination', f => f.relation.semanticLicense === 'dose-continuation' ||
      f.relation.semanticLicense === 'target-transition'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.complete', f => f.leftComplete),
    semanticConstraint('right.complete', f => f.rightComplete),
    semanticConstraint('left.available-administration-method', f => f.leftHasMethod),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.cadence', f => f.leftHasCadence),
    semanticConstraint('right.cadence-or-explicit-administration-adjunct', f => f.rightHasCadence || f.rightHasAdministrationAdjunct === true),
    semanticConstraint('right.omits-head', f => !f.rightExplicitHead),
    semanticConstraint('left.omitsCourseDuration', f => !f.leftHasCourseDuration),
    semanticConstraint('right.hasCourseDuration', f => f.rightHasCourseDuration),
    semanticConstraint('right.hasTrailingCourseDuration', f => f.rightHasTrailingCourseDuration),
  ]
}, {
  id: 'hpsg.cx.coordination.dosed-head-ellipsis',
  priority: 940,
  operation: 'inherit-administration-head',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.licensed-dosed-coordination', f => f.relation.semanticLicense === 'dose-continuation' ||
      f.relation.semanticLicense === 'target-transition'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.available-administration-method', f => f.leftHasMethod),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.cadence', f => f.leftHasCadence),
    semanticConstraint('right.cadence-or-explicit-administration-adjunct', f => f.rightHasCadence || f.rightHasAdministrationAdjunct === true),
    semanticConstraint('right.omits-head', f => !f.rightExplicitHead)
  ]
}, {
  id: 'hpsg.cx.coordination.disjunctive-dosage-choice',
  priority: 900,
  operation: 'preserve-disjunctive-dosages',
  constraints: [
    semanticConstraint('relation.alternative', f => f.relation.kind === 'alternative'),
    semanticConstraint('relation.disjunction', f => f.relation.connectorKind === 'disjunction'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose)
  ]
}, {
  id: 'hpsg.cx.coordination.ambiguous-shared-guard',
  priority: 925,
  operation: 'share-trailing-adjuncts',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.conjunction', f => f.relation.connectorKind === 'conjunction'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.adminContext', f => f.leftAdministrationContext),
    semanticConstraint('right.omitsHead', f => !f.rightExplicitHead),
    semanticConstraint('left.hasSite', f => f.leftHasSite),
    semanticConstraint('right.hasSite', f => f.rightHasSite),
    semanticConstraint('targets.distinct', f => f.targetsDistinct),
    semanticConstraint('right.trailingSafetyGuard', f => f.rightHasTrailingSafetyGuard)
  ]
}, {
  id: 'hpsg.cx.coordination.trailing-shared-cadence',
  priority: 800,
  operation: 'share-trailing-cadence',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.conjunction', f => f.relation.connectorKind === 'conjunction'),
    semanticConstraint('relation.licensed-dose-continuation', f => f.relation.semanticLicense === 'dose-continuation'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.complete', f => f.leftComplete),
    semanticConstraint('right.complete', f => f.rightComplete),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.explicit-or-inherited-administration-head', f => f.leftAdministrationContext),
    semanticConstraint('right.omitsAdministrationHead', f => !f.rightExplicitHead),
    semanticConstraint('left.hasSite', f => f.leftHasSite),
    semanticConstraint('right.hasSite', f => f.rightHasSite),
    semanticConstraint('targets.distinct', f => f.targetsDistinct),
    semanticConstraint('left.omitsCadence', f => !f.leftHasCadence),
    semanticConstraint('right.hasCadence', f => f.rightHasCadence),
  ]
}, {
  id: 'hpsg.cx.coordination.trailing-shared-course-duration',
  priority: 795,
  operation: 'share-trailing-course-duration',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    // A typed dose-list seam already licenses coordination, including commas.
    // A complete dose and cadence need no spoken administration verb in a SIG.
    semanticConstraint('relation.licensed-dosed-coordination', f => f.relation.semanticLicense === 'dose-continuation' ||
      f.relation.semanticLicense === 'target-transition'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.complete', f => f.leftComplete),
    semanticConstraint('right.complete', f => f.rightComplete),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('right.omitsAdministrationHead', f => !f.rightExplicitHead),
    semanticConstraint('left.hasCadence', f => f.leftHasCadence),
    semanticConstraint('right.hasCadence', f => f.rightHasCadence),
    semanticConstraint('left.omitsCourseDuration', f => !f.leftHasCourseDuration),
    semanticConstraint('right.hasCourseDuration', f => f.rightHasCourseDuration),
    semanticConstraint('right.hasTrailingCourseDuration', f => f.rightHasTrailingCourseDuration),
  ]
}, {
  id: 'hpsg.cx.coordination.trailing-shared-adjuncts',
  priority: 790,
  operation: 'share-trailing-adjuncts',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.conjunction', f => f.relation.connectorKind === 'conjunction'),
    semanticConstraint('relation.licensed-dose-continuation', f => f.relation.semanticLicense === 'dose-continuation'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.complete', f => f.leftComplete),
    semanticConstraint('right.complete', f => f.rightComplete),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.explicit-or-inherited-administration-head', f => f.leftAdministrationContext),
    semanticConstraint('right.omitsAdministrationHead', f => !f.rightExplicitHead),
    semanticConstraint('left.hasSite', f => f.leftHasSite),
    semanticConstraint('right.hasSite', f => f.rightHasSite),
    semanticConstraint('targets.distinct', f => f.targetsDistinct),
    semanticConstraint('right.omitsCadence', f => !f.rightHasCadence),
    semanticConstraint('right.hasTrailingAdjunct', f =>
      f.rightHasTrailingSchedule || f.rightHasTrailingPrn),
  ]
}, {
  id: 'hpsg.cx.coordination.leading-shared-adjuncts',
  priority: 780,
  operation: 'share-leading-adjuncts',
  constraints: [
    semanticConstraint('relation.coordination', f => f.relation.kind === 'coordination'),
    semanticConstraint('relation.conjunction', f => f.relation.connectorKind === 'conjunction'),
    semanticConstraint('relation.licensed-dose-continuation', f => f.relation.semanticLicense === 'dose-continuation'),
    semanticConstraint('daughters.adjacent', f => f.adjacent),
    semanticConstraint('left.complete', f => f.leftComplete),
    semanticConstraint('right.complete', f => f.rightComplete),
    semanticConstraint('left.explicitDose', f => f.leftExplicitDose),
    semanticConstraint('right.explicitDose', f => f.rightExplicitDose),
    semanticConstraint('left.explicit-or-inherited-administration-head', f => f.leftAdministrationContext),
    semanticConstraint('right.omitsAdministrationHead', f => !f.rightExplicitHead),
    semanticConstraint('left.hasSite', f => f.leftHasSite),
    semanticConstraint('right.hasSite', f => f.rightHasSite),
    semanticConstraint('targets.distinct', f => f.targetsDistinct),
    semanticConstraint('left.hasFrontedAdjunct', f =>
      f.leftHasFrontedSchedule || f.leftHasFrontedPrn),
    semanticConstraint('right.omitsSharedSchedule', f =>
      !f.leftHasFrontedSchedule || !f.rightHasSchedule),
    semanticConstraint('right.omitsSharedPrn', f =>
      !f.leftHasFrontedPrn || !f.rightHasPrn),
  ]
}];

export function grammaticalCoordinationScopes(
  facts: CoordinationScopeFacts
): RegimenSemanticSelection[] {
  const selected: RegimenSemanticSelection[] = [];
  for (const construction of COORDINATION_SCOPE_CONSTRUCTIONS) {
    if (construction.constraints.some(item => !item.satisfied(facts))) continue;
    selected.push({
      construction: {
        id: construction.id,
        priority: construction.priority,
        operation: construction.operation
      },
      evidence: [
        { feature: 'relation.rule', value: facts.relation.rule, range: facts.relation.range },
        { feature: 'relation.kind', value: facts.relation.kind, range: facts.relation.range },
        { feature: 'right.hasCadence', value: facts.rightHasCadence },
        { feature: 'targets.distinct', value: facts.targetsDistinct }
      ]
    });
  }
  return selected.sort((a, b) =>
    b.construction.priority - a.construction.priority ||
    a.construction.id.localeCompare(b.construction.id)
  );
}

const TRAILING_INSTRUCTION_SCOPE_CONSTRUCTION: RegimenSemanticConstruction = {
  id: 'hpsg.cx.regimen.trailing-shared-negative-instruction',
  priority: 800,
  operation: 'share-trailing-instruction'
};

/**
 * License a terminal negative adjunct from typed action and regimen facts.
 * Surface recognition has already happened in HPSG; this rule only decides
 * whether that local adjunct scopes over a related compatible administration.
 */
export function grammaticalTrailingInstructionScope(
  facts: TrailingInstructionScopeFacts
): RegimenSemanticSelection | undefined {
  if (!facts.localNegativeAction || !facts.semicolonDelimited || !facts.related ||
      !facts.sameRoute || !facts.compatibleMethod) return undefined;
  return {
    construction: TRAILING_INSTRUCTION_SCOPE_CONSTRUCTION,
    evidence: [
      { feature: 'instruction.polarity', value: 'negate' },
      { feature: 'instruction.position', value: 'semicolon-terminal' },
      ...facts.relationPath.map(relation => ({
        feature: 'relation.rule',
        value: relation.rule,
        range: relation.range
      }))
    ]
  };
}

/** Select the local terminal action after the medication, regardless of its
 * action-specific meaning. A local non-wait remains a terminal barrier. */
export function localTerminalPostAdministrationAction(clause: CanonicalSigClause): AdviceFrame | undefined {
  const graph = clause.instructionGraph;
  const actions = graph?.actions;
  if (!actions?.length) return undefined;
  // Inherited instructions retain source spans outside this clause. They do
  // not replace its locally authored terminal action during regimen composition.
  let terminal = actions.length - 1;
  while (terminal >= 0 && (actions[terminal].span.start < 0 ||
      actions[terminal].span.end > clause.rawText.length)) terminal--;
  const last = actions[terminal];
  return last && (!graph?.primaryAdministrationSpan ||
    last.span.start >= graph.primaryAdministrationSpan.end) ? last : undefined;
}

/** Exact elapsed interval on a terminal wait action, already composed by HPSG. */
export function terminalAdministrationDelay(clause: CanonicalSigClause): number | undefined {
  const last = localTerminalPostAdministrationAction(clause);
  if (!last || last.predicate.semanticClass !== "wait" || last.polarity === AdvicePolarity.Negate) return undefined;
  const quantity = last.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity;
  if (!quantity || quantity.value === undefined || quantity.range || !quantity.unit) return undefined;
  const minutes: Readonly<Record<string, number>> = { s: 1 / 60, min: 1, h: 60, d: 1440, wk: 10080 };
  const factor = minutes[quantity.unit];
  const value = quantity.value * factor;
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Repeated administrations retain their selected route and product identities. */
const conflictingRepeatProduct = (facts: BoundaryFacts): boolean => {
  const left = facts.left, right = facts.right;
  const leftRoute = left.clause.route?.code, rightRoute = right.clause.route?.code;
  if (leftRoute !== undefined && rightRoute !== undefined && leftRoute !== rightRoute) return true;
  return Boolean(right.productFormKey && left.productFormKey && left.productFormKey !== right.productFormKey);
};

const REPEAT_EVENT_DAUGHTERS = [
  constraint('connector.conjunction', f =>
    f.site.kind === 'coordination' && f.connectorKind === 'conjunction' || f.site.kind === 'comma'),
  constraint('left.complete-scheduled-dose', f => f.left.complete && f.left.hasDose && !f.left.prn &&
    (f.left.hasRecurringCadence || Boolean(f.left.clause.schedule?.timeOfDay?.length ||
      f.left.clause.schedule?.when?.length || f.left.clause.schedule?.calendarEvents?.length))),
  constraint('right.measured-event', f => f.right.complete && !f.right.prn && f.right.hasOffset &&
    Boolean(f.right.clause.schedule?.when?.length || f.right.clause.schedule?.activityTiming?.length)),
  constraint('right.repeat-action', f => f.rightRepeatsAdministration),
  constraint('right.not-procedural', f => !f.rightHasProcedure && !f.rightAfterFirstAdministration)
];

/** Rules inspect features only. Surface/locale recognition belongs to lexical and span producers. */
export const CONSTRUCTIONS: readonly Construction[] = [
  { id: 'regimen.treatment-relative-phase-onset', priority: 805, relation: 'sequence',
    semanticLicense: 'dose-continuation', constraints: [
      coordinationOrSequence, conjunctionOrSequence,
      constraint('right.explicit-phase-onset-only', f => !hasRecurringSchedule(f.right.clause.schedule) &&
        !f.right.clause.schedule?.timingCode && !f.right.clause.prn?.enabled &&
        (f.right.clause.schedule?.treatmentStartOffsetDays !== undefined ||
         Boolean(f.right.clause.schedule?.phaseStartReference))),
      constraint('left.complete-administration', f => f.left.complete && f.left.hasDose && f.left.hasSchedule),
      constraint('right.complete-dose', f => f.right.complete && f.right.hasDose),
      constraint('right.explicit-or-inherited-unit', hasContinuationDoseUnit),
      constraint('right.not-procedural', f => !f.rightHasProcedure)
    ] },
  { id: 'regimen.explicit-phase-adjustment', priority: 810, relation: 'sequence',
    semanticLicense: 'dose-continuation', constraints: [
      constraint('connector.sequence-or-comma', f => f.site.kind === 'sequence' || f.site.kind === 'comma'),
      constraint('left.established-dose', f => f.left.hasDose && f.left.hasSchedule),
      constraint('right.typed-continuation', f => Boolean(f.right.clause.regimenAdjustment) ||
        hasContinuingRelativePhase(f.right.clause, f.right.relativeAdministrationInterval)),
      constraint('right.complete', f => f.right.complete),
      constraint('right.timed', f => f.right.hasSchedule)
    ] },
  { id: 'regimen.disjunctive-event-timing', priority: 895, relation: 'alternative',
    semanticLicense: 'event-timing-ellipsis', constraints: [
    constraint('connector.coordination', f => f.site.kind === 'coordination'),
    constraint('connector.disjunction', f => f.connectorKind === 'disjunction'),
    constraint('left.complete-administration', f => f.left.complete && f.left.hasSchedule &&
      (f.left.hasDose || f.inheritedAdministration ||
        f.left.method && f.left.hasTargets && f.left.hasClocks && f.right.hasClocks && !f.right.hasHead &&
        !f.left.prn && !f.left.conditionStarts.length && f.left.clause.evidence.some(e => e.lexicalCategory === 'method') &&
        !f.left.clause.instructionGraph?.actions.some(a => a.polarity === AdvicePolarity.Negate))),
    constraint('right.complete-timing', f => f.right.complete && f.right.hasSchedule),
    // Event, activity and clock choices retain their selected anchors. A
    // lexical frequency range remains one bounded schedule.
    constraint('daughters.event-anchors', f => Boolean(
      (hasEventScheduleAnchor(f.left.clause.schedule) || f.left.clause.schedule?.activityTiming?.length) &&
      (hasEventScheduleAnchor(f.right.clause.schedule) || f.right.clause.schedule?.activityTiming?.length)
    )),
    constraint('right.elliptic-dose', f => !f.right.hasDose && !f.right.method),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.repeated-administration-at-relative-event', priority: 896, relation: 'coordination',
    semanticLicense: 'additive-timing', constraints: [
    ...REPEAT_EVENT_DAUGHTERS,
    constraint('right.compatible-repeat-action', f => {
      if (conflictingRepeatProduct(f)) return false;
      const left = f.left.clause.method?.coding, right = f.right.clause.method?.coding;
      return !!left?.code && left.code === right?.code && left.system === right.system;
    })
  ] },
  { id: 'regimen.independent-product-at-relative-event', priority: 897, relation: 'independent',
    constraints: [
      ...REPEAT_EVENT_DAUGHTERS,
      constraint('products.distinct-or-different-routes', conflictingRepeatProduct)
    ] },
  { id: 'regimen.conjunctive-distinct-event-offsets', priority: 890, relation: 'coordination',
    semanticLicense: 'event-timing-ellipsis', constraints: [
    constraint('connector.coordination', f => f.site.kind === 'coordination' || f.site.kind === 'comma'),
    constraint('connector.conjunction', f => f.connectorKind === 'conjunction' || f.site.kind === 'comma'),
    constraint('left.complete-administration', f => f.left.complete && (f.left.hasDose || f.inheritedAdministration) && f.left.hasSchedule),
    constraint('right.complete-timing', f => f.right.complete && f.right.hasSchedule),
    constraint('right.elliptic-dose', f => !f.right.hasDose && !f.right.method),
    constraint('events.independent-offsets', f => {
      const left = f.left.clause.schedule, right = f.right.clause.schedule;
      return Boolean(left && right && hasEventScheduleAnchor(left) && hasEventScheduleAnchor(right) &&
        (left.offset !== right.offset || left.offsetMin !== right.offsetMin ||
         left.offsetMax !== right.offsetMax));
    }),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.disjunctive-dosage-choice', priority: 900, relation: 'alternative', constraints: [
    constraint('connector.coordination-or-typed-alternative', f =>
      f.site.kind === 'coordination' || f.site.kind === 'alternative'),
    constraint('connector.disjunction', f => f.connectorKind === 'disjunction'),
    constraint('left.complete', f => f.left.complete),
    constraint('right.complete', f => f.right.complete),
    constraint('left.hasDose', f => f.left.hasDose),
    constraint('right.hasDose', f => f.right.hasDose),
    constraint('right.explicitUnit', f => f.explicitRightUnit),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.dose-continuation', priority: 700, relation: 'coordination',
    semanticLicense: 'dose-continuation', constraints: [
    coordinationOrSequence, conjunctionOrSequence,
    // The isolated lexical unit scan cannot recognize a measure licensed
    // only by its site complement. Require both selected measures and sites.
    constraint('right.explicit-or-inherited-unit', f => hasContinuationDoseUnit(f) ||
      f.site.kind === 'coordination' && f.connectorKind === 'conjunction' &&
      f.left.complete && f.right.complete && f.left.hasTargets && f.right.hasTargets &&
      targetSetsDiffer(f.left.targets, f.right.targets) &&
      !!f.right.clause.dose?.unit && f.left.clause.dose?.unit === f.right.clause.dose.unit &&
      COMPOUND_DOSE_UNITS.some(entry => entry.requiresSiteContext && entry.unit === f.right.clause.dose?.unit)),
    constraint('left.has-explicit-or-inherited-dose', f => f.left.hasDose ||
      f.site.kind === 'sequence' && f.inheritedAdministration && f.left.complete && f.left.hasSchedule),
    constraint('right.hasDose', f => f.right.hasDose), constraint('right.not-after-first-administration', f => !f.rightAfterFirstAdministration),
    constraint('right.schedule-method-target-or-adjunct', f => f.right.hasSchedule || f.right.method ||
      f.right.hasTargets || f.right.prn || hasAdministrationAdjunct(f.right.clause))
  ] },
  { id: 'regimen.delayed-target-administration', priority: 790, relation: 'coordination',
    semanticLicense: 'delayed-target', constraints: [
    constraint('connector.sequence', f => f.site.kind === 'sequence'),
    constraint('left.dose-and-timing', f => f.left.hasDose && f.left.hasSchedule),
    constraint('left.terminal-wait', f => terminalAdministrationDelay(f.left.clause) !== undefined),
    // The recipient may name a new amount or an elliptical cardinal; a
    // separate dose does not cancel an explicit inter-administration wait.
    constraint('right.target-without-independent-timing', f => {
      if (!f.right.hasTargets) return false;
      if (!f.right.hasSchedule) return true;
      const clause = f.right.clause, schedule = clause.schedule;
      // An authored occurrence bound can use the delayed donor cadence; an
      // independently located or timed administration keeps its own schedule.
      return !!schedule && (
        schedule.count !== undefined && !hasImplicitSingleCount(clause) ||
        schedule.countMax !== undefined || !!schedule.sharedCount
      ) && !hasRecurringSchedule(schedule) &&
        !schedule.timingCode && !schedule.clockWindow && !schedule.eventWindow &&
        !schedule.activityTiming?.length && schedule.timingReference === undefined &&
        schedule.duration === undefined && schedule.durationMax === undefined &&
        schedule.durationUnit === undefined && schedule.boundsStart === undefined &&
        schedule.boundsEnd === undefined && schedule.treatmentStartOffsetDays === undefined &&
        schedule.phaseStartReference === undefined && schedule.administrationOffsetMinutes === undefined &&
        schedule.administrationDuration === undefined && schedule.administrationDurationMax === undefined &&
        schedule.administrationDurationUnit === undefined && schedule.administrationDurationComparator === undefined &&
        schedule.administrationDurationRange === undefined &&
        schedule.offset === undefined && schedule.offsetMin === undefined && schedule.offsetMax === undefined &&
        !schedule.maxDosePerPeriod?.length;
    }),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets)),
    constraint('right.complete', f => f.right.complete)
  ] },
  // "1 drop right eye at 08:00, then 1 drop left eye": an untimed dose for
  // another target belongs to the same occasion as the open-ended timed one.
  { id: 'regimen.same-occasion-target-administration', priority: 789, relation: 'coordination',
    semanticLicense: 'delayed-target', constraints: [
    constraint('connector.sequence', f => f.site.kind === 'sequence'),
    // "For up to 7 days" left unread still bounds the first dose.
    constraint('left.complete', f => f.left.complete),
    // "Until surgery" ends the first course at an event no schedule field holds.
    constraint('left.no-event-end', f => !f.left.clause.clinicalAdjuncts?.courseEnd &&
      !f.left.clause.instructionGraph?.actions.some(action => action.args.some(arg => arg.relation === AdviceRelation.Until))),
    constraint('left.open-ended-timed-dose', f => {
      const schedule = f.left.clause.schedule;
      return f.left.hasDose && f.left.hasTargets && hasSameDayAnchor(f.left.clause) &&
        f.left.clause.dose?.unit === f.right.clause.dose?.unit && !f.left.prn && !!schedule &&
        schedule.duration === undefined && schedule.durationMax === undefined &&
        schedule.count === undefined && schedule.countMax === undefined && schedule.boundsEnd === undefined;
    }),
    // "Wait 5-10 minutes" names no single delay, so the second dose has no exact time.
    // Nor does "wait 5 minutes, wipe away excess" once another step follows the wait.
    constraint('left.no-unresolved-wait', f => terminalAdministrationDelay(f.left.clause) !== undefined ||
      !localTerminalPostAdministrationAction(f.left.clause) ||
      !f.left.clause.instructionGraph?.actions.some(action => (action.predicate.semanticClass === "wait" ||
        // "Close eyes for 5 minutes" takes time too.
        action.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.quantity)) &&
        action.span.start >= (f.left.clause.instructionGraph?.primaryAdministrationSpan?.end ?? 0))),
    constraint('right.untimed-target-dose', f => f.right.hasDose && f.right.hasTargets &&
      !f.right.hasSchedule && !f.right.clause.schedule?.clockWindow && !f.right.prn && !f.rightAfterFirstAdministration),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets)),
    constraint('right.complete', f => f.right.complete)
  ] },
  { id: 'regimen.prn-phase-dose-ellipsis', priority: 775, relation: 'sequence',
    semanticLicense: 'dose-continuation', constraints: [
    constraint('connector.sequence', f => f.site.kind === 'sequence'),
    constraint('left.complete-administration', f => {
      if (!f.left.complete || !f.left.hasDose) return false;
      if (f.left.method || f.left.hasSchedule) return true;
      // An untimed measured preparation has not established a first treatment
      // phase. Its following PRN use consumes that same selected quantity.
      const graph = f.left.clause.instructionGraph, owner = graph?.primaryOwnership?.dose;
      return !owner || graph!.actions[owner.actionIndex].predicate.semanticClass !== "prepare";
    }),
    constraint('right.complete-prn-predicate', f => f.right.complete && f.right.prn),
    constraint('right.omits-dose', f => !f.right.hasDose),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.quantitative-phase-transition', priority: 775, relation: 'sequence',
    semanticLicense: 'dose-continuation', constraints: [
    constraint('connector.sequence', f => f.site.kind === 'sequence'),
    constraint('left.complete', f => f.left.complete),
    constraint('right.complete', f => f.right.complete),
    constraint('left.explicit-quantity', f => f.left.hasDose || Boolean(f.left.clause.clinicalQuantity)),
    constraint('right.dimensionalQuantity', f => Boolean(f.right.clause.clinicalQuantity)),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.window-interval-origin', priority: 786, relation: 'coordination',
    preserveRelationAtSequenceSurface: true, semanticLicense: 'interval-origin', constraints: [
    ...SAME_DAY_DOSE_CONSTRAINTS,
    constraint('left.event-is-right-window-origin', f => {
      const left = f.left.clause.schedule;
      const right = f.right.clause.schedule;
      return Boolean(left?.when?.length === 1 && !left.timeOfDay?.length &&
        right?.eventWindow && left.when[0] === right.eventWindow.start &&
        !right.when?.length && !right.timeOfDay?.length && right.period &&
        (right.periodUnit === 'h' || right.periodUnit === 'min' || right.periodUnit === 's'));
    })
  ] },
  { id: 'regimen.same-day-scheduled-doses', priority: 785, relation: 'coordination',
    preserveRelationAtSequenceSurface: true, semanticLicense: 'dose-continuation', constraints: [...SAME_DAY_DOSE_CONSTRAINTS
  ] },
  { id: 'regimen.sequence', priority: 750, relation: 'sequence', constraints: [
    constraint('connector.sequence-or-typed-next-point', f => f.site.kind === 'sequence' || typedNextPoint(f)),
    ...scheduledRight,
    constraint('right.omitsHead-or-independent-phase', f => !f.right.hasHead || typedNextPoint(f) ||
      f.left.complete && f.left.method && f.left.hasSchedule && hasPhaseBoundary(f.left.clause) &&
      f.right.method && (Boolean(f.right.clause.dose?.unit || f.right.clause.clinicalQuantity) ||
        hasSameAdministrationCadence(f))), usableLeft
  ] },
  { id: 'regimen.target-phase-transition', priority: 770, relation: 'sequence',
    semanticLicense: 'target-transition', constraints: [
    coordinationOrSequence, conjunctionOrSequence,
    constraint('left.targetCue', f => f.leftTargetCue),
    constraint('right.targetCue', f => f.rightTargetCue),
    constraint('neighbors.two-date-spans', f => f.leftDateSpan && f.rightDateSpan),
    constraint('left.hasExactDate', f => f.left.hasDates),
    constraint('left.notRecurring', f => !f.left.hasRecurringCadence),
    constraint('right.hasExactAnchor', f => f.right.hasDates),
    constraint('right.recurring', f => f.right.hasRecurringCadence),
    constraint('left.hasTargets', f => f.left.hasTargets),
    constraint('right.hasTargets', f => f.right.hasTargets),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets))
  ] },
  { id: 'regimen.target-change', priority: 755, relation: 'coordination',
    semanticLicense: 'target-transition', constraints: [
    coordinationOrSequence, conjunctionOrSequence,
    constraint('right.not-typed-next-point', f => !typedNextPoint(f)),
    constraint('left.targetCue', f => f.leftTargetCue),
    constraint('right.targetCue', f => f.rightTargetCue),
    constraint('left.hasIndependentCadence', f =>
      f.left.hasRecurringCadence || f.left.hasClocks || f.left.hasOffset),
    constraint('right.hasIndependentCadence', f =>
      f.right.hasRecurringCadence || f.right.hasClocks || f.right.hasOffset),
    constraint('left.hasTargets', f => f.left.hasTargets),
    constraint('right.hasTargets', f => f.right.hasTargets),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets))
  ] },
  { id: 'regimen.distinct-date-clock-pairs', priority: 740, relation: 'coordination', constraints: [
    constraint('neighbors.two-date-spans', f => f.leftDateSpan && f.rightDateSpan),
    ...scheduleRight, usableLeft, constraint('left.hasDates', f => f.left.hasDates), constraint('right.hasDates', f => f.right.hasDates),
    constraint('left.hasClocks', f => f.left.hasClocks), constraint('right.hasClocks', f => f.right.hasClocks),
    constraint('clocks.distinct', f => clocksDiffer(f.left.clocks, f.right.clocks))
  ] },
  { id: 'regimen.exact-recurring-union', priority: 730, relation: 'coordination', constraints: [
    constraint('neighbors.calendar-context', f => f.leftDateSpan || f.rightDateSpan),
    ...scheduleRight, usableLeft, constraint('neighbors.exact-and-recurring', f =>
      f.left.hasDates && f.right.hasRecurringCadence || f.left.hasRecurringCadence && f.right.hasDates)
  ] },
  { id: 'regimen.relative-administration', priority: 720, relation: 'coordination', constraints: [
    coordinationOrSequence, ...scheduleRight, usableLeft, constraint('left.hasOffset', f => f.left.hasOffset)
  ] },
  { id: 'regimen.comma-timed-administrations', priority: 760, relation: 'coordination',
    semanticLicense: 'dose-continuation', constraints: [
    constraint('connector.comma', f => f.site.kind === 'comma'),
    constraint('right.explicitUnit', f => f.explicitRightUnit),
    constraint('left.complete', f => f.left.complete), constraint('left.hasDose', f => f.left.hasDose),
    constraint('left.hasSchedule', f => f.left.hasSchedule), constraint('right.complete', f => f.right.complete),
    constraint('right.hasDose', f => f.right.hasDose), constraint('right.hasSchedule', f => f.right.hasSchedule),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.adjacent-prn-doses', priority: 785, relation: 'independent',
    acceptsAdjacentDose: true, constraints: [
    constraint('connector.adjacent-dose', f => f.site.kind === 'adjacent-dose'),
    constraint('left.fronted-prn-dose', f => hasFrontedPrnDose(f.left)),
    constraint('right.fronted-prn-dose', f => hasFrontedPrnDose(f.right)),
    constraint('right.explicitUnit', f => f.explicitRightUnit),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.adjacent-independent-administrations', priority: 780, relation: 'independent',
    acceptsAdjacentDose: true, constraints: [
    constraint('connector.adjacent-dose', f => f.site.kind === 'adjacent-dose'),
    constraint('left.complete', f => f.left.complete),
    constraint('right.complete', f => f.right.complete),
    constraint('left.hasDose', f => f.left.hasDose),
    constraint('right.hasDose', f => f.right.hasDose),
    constraint('left.hasSchedule', f => f.left.hasSchedule),
    constraint('right.hasSchedule', f => f.right.hasSchedule),
    constraint('left.hasTargets', f => f.left.hasTargets),
    constraint('right.hasTargets', f => f.right.hasTargets),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets)),
    constraint('right.explicitUnit', f => f.explicitRightUnit),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  // A separately timed daughter naming another site is its own administration.
  // It shares the selected dose instead of adding its time to the first site.
  { id: 'regimen.site-and-time-ellipsis', priority: 725, relation: 'coordination',
    semanticLicense: 'dose-continuation', constraints: [
    constraint('connector.not-adjacent', f => f.site.kind === 'comma' || coordinationOrSequence.satisfied(f)),
    constraint('connector.not-disjunction', f => f.connectorKind !== 'disjunction'),
    ...scheduledRight,
    constraint('right.omitsDoseAndMethod', f => !f.right.hasDose && !f.right.method),
    constraint('left.complete', f => f.left.complete), constraint('left.hasSchedule', f => f.left.hasSchedule),
    constraint('left.administration', f => f.left.hasDose || f.left.method || f.inheritedAdministration),
    constraint('left.hasTargets', f => f.left.hasTargets),
    constraint('right.hasTargets', f => f.right.hasTargets),
    constraint('targets.distinct', f => targetSetsDiffer(f.left.targets, f.right.targets))
  ] },
  // A need or selected product purpose can close a prescription without a
  // fixed clock. An independently timed site dose in a different
  // unit cannot supply a target or cadence for that prescription.
  { id: 'regimen.adjacent-prn-and-site-dose', priority: 780, relation: 'independent',
    acceptsAdjacentDose: true, constraints: [
    constraint('connector.adjacent-dose', f => f.site.kind === 'adjacent-dose'),
    constraint('left.complete-qualified-dose', f => f.left.complete && f.left.hasDose && f.left.method &&
      (f.left.prn || !!f.productPurpose && !!f.left.clause.additionalInstructions?.some(instruction =>
        instruction.evidence?.some(item => item.lexicalCategory === 'instruction' &&
          item.spans.some(span => f.left.start + span.start === f.productPurpose!.start &&
            f.left.start + span.end === f.productPurpose!.end))))),
    constraint('right.explicitUnit', f => f.explicitRightUnit),
    constraint('right.complete-site-dose', f => f.right.complete && f.right.hasDose && f.right.hasTargets && f.right.hasSchedule),
    constraint('units.distinct', f => !!f.left.clause.dose?.unit && !!f.right.clause.dose?.unit &&
      f.left.clause.dose.unit !== f.right.clause.dose.unit),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] },
  { id: 'regimen.adjacent-timed-doses', priority: 760, relation: 'coordination',
    acceptsAdjacentDose: true, inheritFollowingDuration: true, constraints: [
    constraint('connector.adjacent-dose', f => f.site.kind === 'adjacent-dose'),
    constraint('left.complete', f => f.left.complete), constraint('left.hasDose', f => f.left.hasDose),
    constraint('left.hasSchedule', f => f.left.hasSchedule), constraint('right.complete', f => f.right.complete),
    constraint('right.hasDose', f => f.right.hasDose), constraint('right.hasSchedule', f => f.right.hasSchedule),
    constraint('right.not-procedural', f => !f.rightHasProcedure)
  ] }
];

export interface RejectedConstruction { rule: string; failedConstraints: string[] }
export function grammaticalProposals(f: BoundaryFacts, rejected?: RejectedConstruction[]): Proposal[] {
  const describe = (): Evidence[] => [
    { feature: 'connector.kind', value: f.connectorKind, range: f.site },
    { feature: 'left.hasDose', value: f.left.hasDose, range: f.left },
    { feature: 'left.hasDates', value: f.left.hasDates, range: f.left },
    { feature: 'left.hasRecurringCadence', value: f.left.hasRecurringCadence, range: f.left },
    { feature: 'left.clocks', value: f.left.clocks, range: f.left },
    { feature: 'left.targets', value: f.left.targets, range: f.left },
    { feature: 'right.complete', value: f.right.complete, range: f.right },
    { feature: 'right.hasDose', value: f.right.hasDose, range: f.right },
    { feature: 'right.hasDates', value: f.right.hasDates, range: f.right },
    { feature: 'right.hasRecurringCadence', value: f.right.hasRecurringCadence, range: f.right },
    { feature: 'right.clocks', value: f.right.clocks, range: f.right },
    { feature: 'right.targets', value: f.right.targets, range: f.right },
    { feature: 'inheritedAdministration', value: f.inheritedAdministration }
  ].map(e => e.range ? { ...e, range: { start: e.range.start, end: e.range.end } } : e);
  const proposals: Proposal[] = [];
  for (const rule of CONSTRUCTIONS) {
    if (f.site.kind === 'adjacent-dose' && !rule.acceptsAdjacentDose) continue;
    const failed: string[] = [];
    for (const constraint of rule.constraints) {
      if (!constraint.satisfied(f)) {
        failed.push(constraint.feature);
        if (!rejected) break;
      }
    }
    if (failed.length) { rejected?.push({ rule: rule.id, failedConstraints: failed }); continue; }
    proposals.push({ action: 'split', rule: rule.id, priority: rule.priority,
      relation: f.site.kind === 'sequence' && rule.semanticLicense !== 'delayed-target' &&
        !rule.preserveRelationAtSequenceSurface ? 'sequence' : rule.relation,
      inheritFollowingDuration: rule.inheritFollowingDuration,
      semanticLicense: rule.semanticLicense,
      evidence: describe() });
  }
  return proposals;
}

/** Hard constraints dominate licensed rules; equal-priority conflicting actions stay unresolved/kept. */
export function arbitrate(site: BoundarySite, proposals: Proposal[]): BoundaryDecision {
  const sorted = [...proposals].sort((a, b) => b.priority - a.priority || a.rule.localeCompare(b.rule));
  const winner = sorted[0] ?? { action: 'keep' as const, rule: 'boundary.no-licensed-split', priority: 0,
    evidence: [{ feature: 'licensedSplitCount', value: 0 }] };
  const conflict = sorted.some(p => p.priority === winner.priority &&
    (p.action !== winner.action || p.action === 'split' && p.relation !== winner.relation));
  return { site, conflict, selected: conflict
    ? { action: 'keep', rule: 'boundary.unresolved-conflict', priority: winner.priority,
      evidence: [{ feature: 'conflictingRules', value: sorted.filter(p => p.priority === winner.priority).map(p => p.rule) }] }
    : winner, alternatives: sorted.filter(p => p !== winner) };
}
