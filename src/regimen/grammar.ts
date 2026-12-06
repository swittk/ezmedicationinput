import { hasEventScheduleAnchor } from "../hpsg/schedule-recurrence";
import { hasRecurringSchedule } from "../hpsg/projection";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, type AdviceFrame, type CanonicalSigClause } from "../types";
import type {
  CoordinationScopeFacts,
  ProbeSummary,
  RegimenSemanticConstruction,
  RegimenSemanticSelection,
  TrailingInstructionScopeFacts
} from '../hpsg/signature';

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

interface SemanticConstraint {
  feature: string;
  satisfied: (facts: CoordinationScopeFacts) => boolean;
}
interface SemanticConstruction extends RegimenSemanticConstruction {
  constraints: readonly SemanticConstraint[];
}
/** A source-unowned single count is an execution default, not a written
 * schedule or phase bound. Both boundary planning and cadence inheritance use
 * this same distinction before a later adjunct completes the administration. */
export function hasImplicitSingleCount(clause: CanonicalSigClause): boolean {
  return clause.schedule?.count === 1 && !clause.evidence.some(item =>
    (item.scheduleFields?.indexOf("count") ?? -1) >= 0 &&
    item.spans.some(span => span.start >= 0 && span.end <= clause.rawText.length));
}

/** A single clock without independent recurrence or phase boundaries can
 * locate the initial administration in an explicitly ordered clock sequence. */
export function singleClockWithoutRecurrence(schedule: CanonicalSigClause['schedule']): string | undefined {
  if (schedule?.timeOfDay?.length !== 1 || schedule.when?.length ||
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
