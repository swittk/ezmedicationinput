import { isPreviousPhaseAnchor } from "../canonical/course";
import { choiceAnchorCount } from "../timing-summary";
import { normalizeClock } from "../execution/calendar";
import { eventAlternativeScheduleProjections, remainingDosePositions, sharePartitionedAdministrationAllowance } from "./coordination-scope";
import { NEXT_DAY_SCHEDULE_RULE, TREATMENT_DAY_RULE, DOSE_TARGET_EVENT_MEMBERS, clockHourInRange, DOSE_TARGET_DAYPART_CLOCK_RANGES, isNextDayScheduleRule } from "../hpsg/lexical-classes";
import { hasImplicitSingleCount, singleClockWithoutRecurrence, terminalAdministrationDelay, localTerminalPostAdministrationAction, hasContinuingRelativePhase } from "./grammar";
import { applyAdministrationDurationSemantics } from "../hpsg/defaults";
import { boundNextDayPositions, hasRecurringSchedule as hasIndependentRecurrence, selectedAdministrationTargetIndex } from "../hpsg/projection";
import { EventTiming as SequenceEventTiming, FhirPeriodUnit } from '../types';
import { equalStructuredValues, cloneStructuredValue } from '../stable-structure';
import type { BoundaryPlan, BoundaryRelation } from '../hpsg/signature';
import type { HpsgSigSegment } from '../hpsg/segmenter';
import { ParserState } from '../parser-state';
import type {
  CanonicalEvidence,
  CanonicalScheduleExpr,
  CanonicalScheduleSemanticField,
  CanonicalSigClause,
  CanonicalSourceSpan,
  FhirQuantity,
  ParseOptions
} from '../types';

export interface RegimenPhase {
  id: number;
  members: number[];
  /** Alternative rows cannot collectively supply concurrent positions. */
  hasAlternatives?: true;
  /** Cycle agreed by every typed administration member in this phase. */
  repeatCycle?: FhirQuantity;
  repeatCount?: number;
}
export interface PhaseEdge { from: number; to: number; relation: BoundaryRelation }
export interface RegimenGraph {
  /** Per-administration dependencies within a repeating phase. */
  administrationDependencies?: Array<{ from: number; to: number; delayMinutes: number }>;
  phases: RegimenPhase[];
  sequences: PhaseEdge[];
  /** Whole-course interval contributed by a typed recurring cycle sign. */
  repeatCycle?: FhirQuantity;
  /** Explicit finite number of whole-course repetitions. */
  repeatCount?: number;
}
/** Resolve after expansion. Return the actual donor positions only when the
 * selected reference requires separate rows for different offsets in one option. */
export type PendingPhaseReferences = Map<ParserState,
  (states: ParserState[], segments: HpsgSigSegment[], prior: number[], target: number) => number[] | undefined>;

export interface InheritanceEvidence { rule: string; phase: number; sources: number[]; target: number; fields: string[] }

/** Retain coordination as a group; sequence and independent delimiters start new groups. */
export function buildRegimenGraph(
  plan: BoundaryPlan,
  segments: readonly HpsgSigSegment[],
  states?: readonly ParserState[]
): RegimenGraph {
  const phases: RegimenPhase[] = [], sequences: PhaseEdge[] = [];
  const administrationDependencies: NonNullable<RegimenGraph["administrationDependencies"]> = [];
  let original = 0;
  for (let index = 0; index < segments.length; index++) {
    while (original + 1 < plan.segments.length && segments[index].start >= plan.segments[original + 1].start) original++;
    const sameSource = index > 0 && segments[index].start === segments[index - 1].start;
    const incoming = sameSource ? undefined : plan.relations.find(e => e.to === original);
    if (incoming?.semanticLicense === "delayed-target" && index > 0) {
      const donor = states?.[index - 1]?.primaryClause;
      const delayMinutes = donor ? terminalAdministrationDelay(donor) ?? 0 : undefined;
      if (delayMinutes !== undefined) administrationDependencies.push({ from: index - 1, to: index, delayMinutes });
    }
    if (!phases.length || incoming && (incoming.kind === 'sequence' || incoming.kind === 'independent')) {
      const id = phases.length;
      phases.push({ id, members: [] });
      if (incoming?.kind === 'sequence' && id > 0) sequences.push({ from: id - 1, to: id, relation: incoming });
    }
    if (incoming?.kind === "alternative") phases[phases.length - 1].hasAlternatives = true;
    phases[phases.length - 1].members.push(index);
  }
  for (const phase of phases) {
    const firstSchedule = states?.[phase.members[0]]?.primaryClause.schedule;
    const firstCycle = firstSchedule?.repeatCycle;
    if (!firstCycle || !phase.members.every(member => {
      const schedule = states?.[member]?.primaryClause.schedule;
      const candidate = schedule?.repeatCycle;
      return Boolean(candidate &&
        candidate.value === firstCycle.value &&
        candidate.comparator === firstCycle.comparator &&
        candidate.unit === firstCycle.unit &&
        candidate.system === firstCycle.system &&
        candidate.code === firstCycle.code &&
        schedule?.repeatCount === firstSchedule.repeatCount);
    })) continue;
    phase.repeatCycle = { ...firstCycle };
    phase.repeatCount = firstSchedule.repeatCount;
  }
  const wholeCourseCycle = phases.length === 1 ? phases[0].repeatCycle : undefined;
  return {
    phases,
    sequences,
    administrationDependencies: administrationDependencies.length ? administrationDependencies : undefined,
    ...(wholeCourseCycle
      ? {
        repeatCycle: { ...wholeCourseCycle },
        ...(phases[0].repeatCount !== undefined ? { repeatCount: phases[0].repeatCount } : {})
      }
      : {})
  };
}

function advanceDate(value: string, days = 1): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return undefined;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Calendar selection makes a dated opening an eligibility floor, not a
 * completed administration from which a NEXT phase can be dated. */
function hasCalendarSelection(schedule: CanonicalSigClause["schedule"]): boolean {
  return Boolean(schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length || schedule?.weekdayOrdinal !== undefined);
}

/** Whether the authored endpoints identify one exact course duration. */
export function hasExactScheduleDuration(
  schedule: CanonicalSigClause["schedule"]
): schedule is NonNullable<CanonicalSigClause["schedule"]> & { duration: number } {
  return Boolean(schedule && schedule.duration !== undefined &&
    !schedule.durationComparator && !schedule.durationMaxComparator &&
    (!schedule.durationIsRange || schedule.durationMax !== undefined) &&
    (schedule.durationMax === undefined || schedule.durationMax === schedule.duration &&
      (!schedule.durationMaxUnit || schedule.durationMaxUnit === schedule.durationUnit)));
}

/**
 * A date-anchored whole-day or calendar-month duration has one inclusive window.
 * Materialize that window on the typed schedule before FHIR projection so the
 * wire layer never has to choose between boundsPeriod and boundsDuration.
 */
export function anchoredScheduleDurationEnd(
  schedule: CanonicalSigClause['schedule']
): string | undefined {
  if (!hasExactScheduleDuration(schedule) || !schedule.boundsStart) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.boundsStart) || schedule.duration <= 0) {
    return undefined;
  }
  const date = new Date(`${schedule.boundsStart}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return undefined;
  const months = schedule.durationUnit === 'mo' ? schedule.duration :
    schedule.durationUnit === 'a' ? schedule.duration * 12 : undefined;
  if (months !== undefined) {
    if (!Number.isInteger(months)) return undefined;
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    // Clamp the exclusive anniversary before converting it to an inclusive day.
    date.setUTCDate(Math.min(day, lastDay) - 1);
  } else {
    const factor = schedule.durationUnit === 'd' ? 1 : schedule.durationUnit === 'wk' ? 7 : undefined;
    if (factor === undefined || !Number.isInteger(schedule.duration * factor)) return undefined;
    date.setUTCDate(date.getUTCDate() + schedule.duration * factor - 1);
  }
  return date.toISOString().slice(0, 10);
}

function materializeAnchoredScheduleWindow(schedule: CanonicalSigClause['schedule']): string | undefined {
  if (!schedule || schedule.boundsEnd) return;
  const durationEnd = anchoredScheduleDurationEnd(schedule);
  if (durationEnd) schedule.boundsEnd = durationEnd;
  return durationEnd;
}
/** Exact administration counts complete at their actual accepted occurrence. */
function hasExactScheduleCount(schedule: CanonicalSigClause["schedule"]): boolean {
  const count = schedule?.sharedCount ?? schedule;
  return count?.count !== undefined && Number.isInteger(count.count) && count.count > 0 &&
    (count.countMax === undefined || count.countMax === count.count);
}

/** An exact fixed-day phase can establish a later relative origin. */
function exactPhaseDurationDays(schedule: CanonicalSigClause["schedule"]): number | undefined {
  if (!hasExactScheduleDuration(schedule) || hasExactScheduleCount(schedule)) return undefined;
  const days = schedule.durationUnit === "d" ? schedule.duration :
    schedule.durationUnit === "wk" ? schedule.duration * 7 : undefined;
  // Only undisplaced whole local days compose with a civil-day pause.
  // Delayed and fractional phases retain their actual elapsed completion
  // through the existing predecessor-end owner.
  return !schedule.administrationOffsetMinutes && days !== undefined && Number.isInteger(days) ? days : undefined;
}

/** Half-open phase endpoint derived from explicit dates, end bounds, or anchored duration. */
function phaseEndExclusive(schedule: CanonicalSigClause['schedule']): string | undefined {
  // A displaced completion is an instant, not this date-only summary. The
  // existing native phase resolver retains that dependency for the successor.
  if (!schedule || schedule.administrationOffsetMinutes || hasExactScheduleCount(schedule)) return undefined;
  let endpoint = schedule.boundsEnd ? advanceDate(schedule.boundsEnd) : undefined;
  const inclusiveDurationEnd = anchoredScheduleDurationEnd(schedule);
  const durationEnd = inclusiveDurationEnd ? advanceDate(inclusiveDurationEnd) : undefined;
  if (durationEnd && (!endpoint || durationEnd < endpoint)) endpoint = durationEnd;
  // Explicit finite phase bounds take precedence over the date of its last dose.
  if (endpoint) return endpoint;
  if (schedule.calendarEvents?.length) {
    let latest = '';
    for (const event of schedule.calendarEvents) if (event.isoDate > latest) latest = event.isoDate;
    return advanceDate(latest);
  }
  return undefined;
}

function sameSet(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  return (left?.length ?? 0) === (right?.length ?? 0) && (left ?? []).every(v => (right?.indexOf(v) ?? -1) >= 0);
}

function sameSpan(left: CanonicalSourceSpan, right: CanonicalSourceSpan): boolean {
  return left.start === right.start && left.end === right.end && left.text === right.text;
}

function appendEvidence(target: CanonicalEvidence[], candidate: CanonicalEvidence): void {
  if (!target.some(item =>
    item.rule === candidate.rule &&
    item.spans.length === candidate.spans.length &&
    item.spans.every((span, index) => sameSpan(span, candidate.spans[index]))
  )) target.push(candidate);
}

function shiftEvidence(
  evidence: CanonicalEvidence,
  donorStart: number,
  recipientStart: number
): CanonicalEvidence {
  return {
    ...evidence,
    spans: evidence.spans.map(span => ({
      start: span.start + donorStart - recipientStart,
      end: span.end + donorStart - recipientStart,
      text: span.text
    }))
  };
}

/** Keep inherited source evidence in the recipient's local coordinate space.
 * The standard final rebase will then point back to the actual donor text.
 * Only cross-segment inheritance uses this; local parser evidence is unchanged.
 */
function cloneInheritedValue<T extends { evidence?: CanonicalEvidence[] }>(
  source: T | undefined,
  donorStart: number,
  recipientStart: number
): T | undefined {
  if (!source) return undefined;
  const copy = cloneStructuredValue(source);
  if (copy.evidence?.length) {
    copy.evidence = copy.evidence.map(item => shiftEvidence(item, donorStart, recipientStart));
  }
  return copy;
}

function cloneInheritedSite(
  source: CanonicalSigClause["site"],
  donorStart: number,
  recipientStart: number
): CanonicalSigClause["site"] {
  const copy = cloneInheritedValue(source, donorStart, recipientStart);
  if (!copy) return undefined;
  const delta = donorStart - recipientStart;
  const shift = (span: { start: number; end: number } | undefined) => {
    if (span) { span.start += delta; span.end += delta; }
  };
  shift(copy.range);
  for (const restriction of copy.restrictions ?? []) {
    shift(restriction.range);
    shift(restriction.markerRange);
    shift(restriction.predicate.range);
  }
  return copy;
}

function appendPredecessorScheduleEvidence(
  target: CanonicalEvidence[],
  clause: CanonicalSigClause,
  donorStart: number,
  recipientStart: number
): void {
  for (const item of clause.schedule?.evidence ?? []) {
    appendEvidence(target, shiftEvidence(item, donorStart, recipientStart));
  }
  for (const item of clause.evidence) {
    if (!item.rule.startsWith('hpsg.lex.schedule.')) continue;
    appendEvidence(target, shiftEvidence(item, donorStart, recipientStart));
  }
}

/** Core recurrence is shared with HPSG. Phase inheritance additionally admits
 * code-only cadence and eligible anchors, but not Immediate or a single dated point. */
function hasPhaseRecurrence(schedule: CanonicalSigClause['schedule']): boolean {
  return hasIndependentRecurrence(schedule, false) || Boolean(schedule && (
    schedule.timingCode ||
    schedule.when?.some(event => event !== SequenceEventTiming.Immediate) ||
    schedule.eventAlternatives?.some(alternative => alternative.when?.some(event => event !== SequenceEventTiming.Immediate)) ||
    schedule.timeOfDay?.length
  ));
}

/** "On day 1" or "on days 2-5" holds those days of doses. A dose alone is given
 * once on each; after one day a cadence longer than a day ("on day 1, then every 3 days") only starts there. */
function applyNamedTreatmentDay(clause: CanonicalSigClause, schedule: NonNullable<CanonicalSigClause['schedule']>): void {
  const longer = schedule.duration === 1 && schedule.periodUnit !== undefined && schedule.period !== undefined && (
    schedule.periodUnit === FhirPeriodUnit.Day ? schedule.period > 1 :
      schedule.periodUnit === FhirPeriodUnit.Hour ? schedule.period > 24 :
      schedule.periodUnit === FhirPeriodUnit.Week || schedule.periodUnit === FhirPeriodUnit.Month || schedule.periodUnit === FhirPeriodUnit.Year);
  if (longer) {
    delete schedule.duration;
    delete schedule.durationUnit;
    return;
  }
  if (clause.prn?.enabled || schedule.count !== undefined || schedule.countMax !== undefined || schedule.sharedCount ||
      hasPhaseRecurrence(schedule) || schedule.periodUnit !== undefined || schedule.activityTiming?.length ||
      schedule.clockWindow || schedule.eventWindow || schedule.calendarEvents?.length || schedule.occurrenceCap ||
      schedule.administrationOffsetMinutes !== undefined) return;
  schedule.frequency = 1;
  schedule.period = 1;
  schedule.periodUnit = FhirPeriodUnit.Day;
  clause.evidence.push({ rule: "hpsg.regimen.named-treatment-day", spans: [],
    scheduleFields: ["frequency", "period", "periodUnit"],
    note: "A dose placed on named treatment days is given once on each unless a recurrence is independently stated." });
}

/** Consume the HPSG pause only at the end of its administration program. */
function terminalTreatmentPauseDays(clause: CanonicalSigClause): number | undefined {
  const pause = clause.clinicalAdjuncts?.treatmentPause;
  if (!pause) return undefined;
  const last = localTerminalPostAdministrationAction(clause);
  if (!last || last.span.start !== pause.range.start ||
      last.span.end !== pause.range.end) return undefined;
  return pause.durationDays;
}

/** A divided daily total retains its denominator as derivation; the resolved
 * per-administration dose does not become an infusion-method antecedent. */
function isAdministrationRate(quantity: CanonicalSigClause["clinicalQuantity"]): boolean {
  return !!quantity && (quantity.representation !== "dose" ||
    quantity.status !== "resolved" && !!quantity.dailyTotal &&
      quantity.denominators.some(term => term.dimension === "time"));
}

// Continuations retain the original administration's local lint coverage.
// Only the new phase can supply its onset or end. An absent onset leaves
// ordinary sequencing in charge of the transition.
function isCourseBoundaryEvidence(item: CanonicalEvidence): boolean {
  return item.rule === "hpsg.lex.instruction.eventCourseStart" ||
    item.rule === "hpsg.lex.instruction.eventCourseEnd" ||
    item.rule === "hpsg.lex.instruction.relativeCourseEnd";
}

function setContinuationBoundaries(
  clause: CanonicalSigClause, target: CanonicalSigClause, targetStart: number, clauseStart: number
): void {
  const prior = clause.clinicalAdjuncts;
  // Donor evidence remains inspectable, but its original clause no longer
  // states the boundaries of a continued administration.
  if (prior?.courseStart || prior?.courseEnd || target.clinicalAdjuncts?.courseStart ||
      target.clinicalAdjuncts?.courseEnd) clause.sourceProjectionVerified = false;
  if (prior?.courseStart) delete prior.courseStart;
  if (prior?.courseEnd) delete prior.courseEnd;
  if (prior?.evidence?.some(isCourseBoundaryEvidence)) {
    clause.sourceProjectionVerified = false;
    // The selected unresolved end has a readable instruction too. Its
    // existing adjunct span identifies the corresponding occurrence.
    if (clause.additionalInstructions?.length) {
      for (const item of prior.evidence) {
        if (!isCourseBoundaryEvidence(item) || item.clinicalKind !== "unresolved") continue;
        const index = clause.additionalInstructions.findIndex(instruction =>
          item.spans.some(span => span.text === instruction.text));
        if (index >= 0) clause.additionalInstructions.splice(index, 1);
      }
      if (!clause.additionalInstructions.length) delete clause.additionalInstructions;
    }
    prior.evidence = prior.evidence.filter(item => !isCourseBoundaryEvidence(item));
  }

  const current = target.clinicalAdjuncts;
  if (current?.courseStart)
    (clause.clinicalAdjuncts ??= {}).courseStart = current.courseStart;
  if (current?.courseEnd)
    (clause.clinicalAdjuncts ??= {}).courseEnd = current.courseEnd;
  for (const item of current?.evidence ?? []) if (isCourseBoundaryEvidence(item)) {
    clause.sourceProjectionVerified = false;
    const adjuncts: NonNullable<CanonicalSigClause["clinicalAdjuncts"]> = clause.clinicalAdjuncts ??= {};
    appendEvidence(adjuncts.evidence ??= [], shiftEvidence(item, targetStart, clauseStart));
  }
}

/** Inherit a source administration before selective target/clock partitioning. */
export function scopeDelayedTargetAdministrations(
  states: readonly ParserState[], segments: readonly HpsgSigSegment[], graph: RegimenGraph
): void {
  for (const dependency of graph.administrationDependencies ?? []) {
    const donor = states[dependency.from]?.primaryClause;
    const recipient = states[dependency.to]?.primaryClause;
    if (!donor?.dose || !donor.schedule || !recipient) continue;
    const donorStart = segments[dependency.from]?.start ?? 0;
    const recipientStart = segments[dependency.to]?.start ?? 0;
    recipient.dose = recipient.dose ?? cloneInheritedValue(donor.dose, donorStart, recipientStart);
    recipient.method = recipient.method ?? cloneInheritedValue(donor.method, donorStart, recipientStart);
    recipient.route = recipient.route ?? cloneInheritedValue(donor.route, donorStart, recipientStart);
    const localSchedule = recipient.schedule;
    const authoredCount = localSchedule?.count !== undefined && !hasImplicitSingleCount(recipient);
    const alternatives = donor.schedule.eventAlternatives;
    recipient.schedule = {
      ...cloneInheritedValue(alternatives ? { ...donor.schedule, eventAlternatives: undefined } : donor.schedule,
        donorStart, recipientStart),
      administrationOffsetMinutes:
        (donor.schedule.administrationOffsetMinutes ?? 0) + dependency.delayMinutes || undefined
    };
    // A NEXT option carries a generated allowance and civil-day fence.
    // A target with its own allowance inherits the onset and choice only.
    // Leave local options and independently authored windows intact.
    if (alternatives && !localSchedule?.eventAlternatives?.length &&
        (authoredCount || localSchedule?.countMax !== undefined || localSchedule?.sharedCount)) {
      if (alternatives.some(option => option.count !== undefined)) {
        recipient.schedule.eventAlternatives = alternatives.map(({ count: _count, ...option }) => option);
        states[dependency.to].eventAlternativeSource = states[dependency.from].eventAlternativeSource ?? alternatives[0];
      } else recipient.schedule.eventAlternatives = [...alternatives];
      if (donor.schedule.duration === 1 && donor.schedule.durationUnit === FhirPeriodUnit.Day &&
          donor.schedule.evidence?.some(item => isNextDayScheduleRule(item.rule)) &&
          !donor.schedule.evidence.some(item => (item.scheduleFields?.indexOf("duration") ?? -1) >= 0)) {
        delete recipient.schedule.duration;
        delete recipient.schedule.durationUnit;
      }
    } else if (alternatives) recipient.schedule.eventAlternatives = [...alternatives];
    if (localSchedule) {
      // The selected recipient keeps its local features; the donor supplies
      // missing schedule semantics. Undefined/default fields own no feature.
      const localFields = new Set<CanonicalScheduleSemanticField>();
      const writable = recipient.schedule as unknown as Record<string, unknown>;
      for (const field of Object.keys(localSchedule) as (keyof CanonicalScheduleExpr)[]) {
        if (field === "evidence" || field === "count" && !authoredCount) continue;
        const value = localSchedule[field];
        if (value === undefined || Array.isArray(value) && !value.length) continue;
        writable[field] = value;
        if (field !== "timingCodeTextOnly" && field !== "timingTextIsLiteral" && field !== "openEndedStart") localFields.add(field);
      }
      if (authoredCount || localSchedule.countMax !== undefined || localSchedule.sharedCount) {
        // A local occurrence bound owns the entire group, including absent endpoints.
        recipient.schedule.count = authoredCount ? localSchedule.count : undefined;
        recipient.schedule.countMax = localSchedule.countMax;
        recipient.schedule.sharedCount = localSchedule.sharedCount;
        localFields.add("count").add("countMax").add("sharedCount");
      }
      if (localFields.size || localSchedule.evidence?.length) {
        const evidence: CanonicalEvidence[] = [];
        for (const item of recipient.schedule.evidence ?? []) {
          const fields = item.scheduleFields?.filter(field => !localFields.has(field));
          if (!fields || fields.length === item.scheduleFields?.length) evidence.push(item);
          else if (fields.length) evidence.push({ ...item, scheduleFields: fields });
        }
        for (const item of localSchedule.evidence ?? []) appendEvidence(evidence, item);
        recipient.schedule.evidence = evidence;
      }
    }
    appendEvidence(recipient.evidence, {
      rule: "hpsg.regimen.delayed-target-administration", spans: [],
      note: "The target inherits this administration's arguments and base schedule with the explicit intervening wait."
    });
  }
}

/**
 * License sequential schedule inheritance on the typed regimen graph before
 * canonical clauses are lowered to FHIR. A complete predecessor phase owns
 * the derived start, and only anchors shared by every predecessor daughter
 * may fill an otherwise unanchored successor.
 */
export function scopeSequentialPhaseSemantics(
  states: readonly ParserState[],
  segments: readonly HpsgSigSegment[],
  graph: RegimenGraph,
  source: string,
  options?: ParseOptions,
  pending?: PendingPhaseReferences
): InheritanceEvidence[] {
  let derivedEnds: Map<NonNullable<CanonicalSigClause["schedule"]>, string> | undefined;
  for (let index = 0; index < states.length; index++) {
    const state = states[index], clause = state.primaryClause, schedule = clause.schedule;
    const interval = state.relativeAdministrationInterval;
    // Only a selected continuing phase can turn its interval into an onset.
    // Civil months stay typed; elapsed points retain their existing minute delay.
    const continuing = interval && schedule && hasContinuingRelativePhase(clause, interval) &&
      graph.sequences.find(edge => graph.phases[edge.to].members.indexOf(index) >= 0);
    if (interval?.unit === FhirPeriodUnit.Month) {
      const spans: CanonicalSourceSpan[] = [];
      for (const item of clause.evidence)
        if (item.rule === "hpsg.lex.schedule.administrationOffset.relativeInterval") spans.push(...item.spans);
      state.relativePhaseStart = continuing
        ? { anchor: "treatment-start", displacement: {
          value: interval.value, unit: interval.unit, code: interval.unit, system: "http://unitsofmeasure.org" } }
        : { anchor: "unresolved", description: spans.map(span => span.text).join(" ") || clause.rawText };
      if (continuing) {
        // The selected sequence opens the complete coordinated phase.
        // Independently authored member onsets keep their local boundary.
        for (const member of graph.phases[continuing.to].members) {
          const recipient = states[member], own = recipient.primaryClause.schedule;
          if (recipient.relativeAdministrationInterval || recipient.relativePhaseStart ||
              own?.treatmentStartOffsetDays !== undefined || own?.phaseStartReference ||
              own?.administrationOffsetMinutes !== undefined || own?.boundsStart || own?.calendarEvents?.length) continue;
          recipient.relativePhaseStart = state.relativePhaseStart;
        }
        clause.evidence.push({ rule: "hpsg.cx.regimen.relative-phase-onset", spans,
          note: "The selected phase retains its authored calendar interval at the native boundary." });
      }
    } else if (continuing) {
      schedule.treatmentStartOffsetDays = interval.value * (interval.unit === FhirPeriodUnit.Week ? 7 : 1);
      delete schedule.administrationOffsetMinutes;
      const spans: CanonicalSourceSpan[] = [];
      for (const item of clause.evidence)
        if ((item.scheduleFields?.indexOf("administrationOffsetMinutes") ?? -1) >= 0) spans.push(...item.spans);
      clause.evidence.push({ rule: "hpsg.cx.regimen.relative-phase-onset", spans,
        scheduleFields: ["treatmentStartOffsetDays"],
        note: "The selected phase scopes its authored interval over the continuing administration." });
    }
    const derivedEnd = materializeAnchoredScheduleWindow(schedule);
    if (derivedEnd && schedule) (derivedEnds ??= new Map()).set(schedule, derivedEnd);
    // A typed relative delay locates one future administration unless the
    // clause supplies recurring or as-needed use. Establish it before native
    // and R5 projection; an empty repeat cannot decide this at execution time.
    if (schedule?.administrationOffsetMinutes !== undefined && !clause.prn?.enabled &&
        schedule.count === undefined && schedule.countMax === undefined && !schedule.sharedCount &&
        !hasPhaseRecurrence(schedule) && schedule.periodUnit === undefined &&
        !schedule.activityTiming?.length && !schedule.clockWindow && !schedule.eventWindow &&
        !schedule.calendarEvents?.length && !schedule.occurrenceCap &&
        schedule.duration === undefined && schedule.durationMax === undefined && schedule.durationUnit === undefined) {
      schedule.count = 1;
      clause.evidence.push({ rule: "hpsg.regimen.delayed-administration-point", spans: [],
        scheduleFields: ["count"],
        note: "The relative interval locates one administration unless a recurrence is independently stated." });
    }
    if (schedule?.durationUnit === FhirPeriodUnit.Day && schedule.durationMax === undefined &&
        clause.dose && schedule.evidence?.some(item => item.rule === TREATMENT_DAY_RULE)) applyNamedTreatmentDay(clause, schedule);
  }
  // Materializing a standalone delayed dose or calendar window above
  // never requires a predecessor. Only actual edges inherit phase facts.
  return graph.sequences.length
    ? inheritSequentialPhases(states, segments, graph, source, derivedEnds, options, pending)
    : [];
}

function expandsPredecessor(state: ParserState): boolean {
  const adjustment = state.primaryClause.regimenAdjustment;
  return adjustment === "add" || adjustment === "replace-target";
}

/** A resolved adjustment can distribute a daily clock set across
 * concurrent administrations. A stated daily count must describe all of
 * its own row's clocks. No clock may count twice across the rows. */
function concurrentClockPositions(schedules: CanonicalSigClause["schedule"][]): string[] | undefined {
  if (schedules.length < 2) return;
  const clocks: string[] = [];
  for (const schedule of schedules) {
    if (!schedule?.timeOfDay?.length || schedule.when?.length || schedule.eventAlternatives?.length ||
        schedule.clockWindow || schedule.eventWindow || schedule.activityTiming?.length ||
        schedule.calendarEvents?.length || schedule.timingReference ||
        schedule.periodMax !== undefined || schedule.frequencyMax !== undefined ||
        schedule.frequencyWithinDay || schedule.period !== undefined && schedule.period !== 1 ||
        schedule.periodUnit !== undefined && schedule.periodUnit !== FhirPeriodUnit.Day ||
        schedule.frequency !== undefined && schedule.frequency !== schedule.timeOfDay.length) return;
    for (const clock of schedule.timeOfDay) {
      if (clocks.indexOf(clock) >= 0) return;
      clocks.push(clock);
    }
  }
  return clocks.sort();
}

function inheritSequentialPhases(
  states: readonly ParserState[], segments: readonly HpsgSigSegment[],
  graph: RegimenGraph, source: string,
  derivedEnds: ReadonlyMap<NonNullable<CanonicalSigClause["schedule"]>, string> | undefined,
  options?: ParseOptions,
  pending?: PendingPhaseReferences
): InheritanceEvidence[] {
  const applications: InheritanceEvidence[] = [];
  const relativePhaseStarts = new Map<number, { offset: number; civil: boolean } | null>();
  for (const edge of graph.sequences) {
    const prior = graph.phases[edge.from].members;
    const next = graph.phases[edge.to].members;
    const schedules = prior.map(index => states[index]?.primaryClause.schedule);
    if (edge.relation.semanticLicense === 'dose-continuation' && prior.length === 1 && next.length === 1) {
      const precedingClock = singleClockWithoutRecurrence(schedules[0]);
      const followingSchedule = states[next[0]]?.primaryClause.schedule;
      const followingEarlierClock = precedingClock &&
        followingSchedule?.timeOfDay?.some(clock => precedingClock > clock);
      const followingEvent = !followingSchedule?.timeOfDay?.length &&
        (followingSchedule?.when?.some(event => event !== SequenceEventTiming.Immediate) ||
          followingSchedule?.eventAlternatives?.some(alternative =>
            alternative.when?.some(event => event !== SequenceEventTiming.Immediate)));
      if (precedingClock && states[prior[0]].primaryClause.prn?.enabled !== true &&
          (followingEvent || followingEarlierClock || hasIndependentRecurrence(followingSchedule, false))) {
        // The selected sequential construction kept this bare point before
        // an independent recurrence, earlier clock, or event.
        // Complete its initial point; native phase completion owns the next
        // eligible clock or caller-resolved event without adding an event clock.
        schedules[0]!.count = 1;
        states[prior[0]].primaryClause.evidence.push({
          rule: "hpsg.regimen.single-clock-before-clock-transition", spans: [], scheduleFields: ["count"],
          note: "The sequential clock or event continuation follows this initial administration."
        });
      }
    }
    const endpoints = schedules.map(phaseEndExclusive);
    // All coordinated daughters must be finite. An unbounded sibling prevents
    // the sequence construction from inventing a phase boundary.
    const start = endpoints.length && endpoints.every((value): value is string => !!value)
      ? endpoints.reduce((latest, value) => value > latest ? value : latest, '')
      : undefined;
    const recordedStart = relativePhaseStarts.get(edge.from);
    const inheritedStart = recordedStart === null ? null : recordedStart?.offset ?? 0;
    const firstSchedule = schedules[0];
    const priorCivil = firstSchedule?.phaseStartReference === "treatment-day-start" ||
      firstSchedule?.phaseStartReference === undefined && firstSchedule?.treatmentStartOffsetDays === undefined &&
        recordedStart?.civil === true;
    // A NEXT displacement belongs to the preceding phase, not the order.
    // Keep that dependency until execution resolves its actual origin.
    let priorStart: number | null = prior.some(member => states[member]?.relativePhaseStart) ||
        isPreviousPhaseAnchor(firstSchedule?.phaseStartReference)
      ? null : firstSchedule?.treatmentStartOffsetDays ?? inheritedStart;
    // An omitted member onset inherits the phase origin, not a sibling's
    // independently authored onset. Distinct origins keep their dependency
    // for the native phase resolver, which already owns member completion.
    let phasePauseDays = 0;
    let terminalPauses = 0;
    for (let index = 0; index < schedules.length; index++) {
      const schedule = schedules[index];
      if (index > 0 && ((schedule?.treatmentStartOffsetDays ?? inheritedStart) !== priorStart ||
          schedule?.phaseStartReference !== firstSchedule?.phaseStartReference ||
          schedule?.boundsStart !== firstSchedule?.boundsStart)) priorStart = null;
      const clause = states[prior[index]]?.primaryClause;
      if (clause?.clinicalAdjuncts?.treatmentPause) {
        const days = terminalTreatmentPauseDays(clause);
        if (days !== undefined) {
          phasePauseDays = days;
          terminalPauses++;
        }
      }
    }
    // Only one typed terminal action can supply a shared pause. Conflicting
    // pauses remain counseling instead of becoming an executable guess.
    if (terminalPauses !== 1) phasePauseDays = 0;
    let nextDayRelation = false, finiteNextDay = false;
    let contextualNextDay = false;
    let localNextDay = false;
    let datedNextDay: string | undefined;
    let contextualPredecessor: boolean | undefined;
    let singleClockPredecessor: number | undefined;
    let relativeNextDay: number | null | undefined;
    for (const member of next) {
      const clause = states[member]?.primaryClause;
      const schedule = clause?.schedule;
      if (!clause || !schedule?.evidence?.some(item => isNextDayScheduleRule(item.rule))) continue;
      if (contextualPredecessor === undefined) {
        const preceding = prior.length === 1 ? schedules[0] : undefined;
        // A sequential next-morning construction closes one explicitly
        // clocked administration. Its actual occurrence, which can move to
        // tomorrow after a late order, owns the following local day.
        const onceDaily = preceding?.frequency === 1 && preceding.period === 1 &&
          preceding.periodUnit === FhirPeriodUnit.Day;
        if (preceding?.timeOfDay?.length === 1 && states[prior[0]].primaryClause.prn?.enabled !== true &&
            preceding.count === undefined &&
            preceding.countMax === undefined && !preceding.sharedCount && preceding.duration === undefined &&
            preceding.durationMax === undefined && preceding.durationUnit === undefined &&
            (onceDaily || preceding.frequency === undefined && preceding.period === undefined) &&
            preceding.frequencyMax === undefined && preceding.periodMax === undefined &&
            !hasCalendarSelection(preceding) && !preceding.repeatCycle &&
            !preceding.boundsStart && !preceding.boundsEnd && !preceding.calendarEvents?.length) {
          // A named daypart can qualify this same clock. A separate event
          // position, including a meal, cannot be closed by a one-dose cap.
          const hour = preceding.when?.length ? Number(preceding.timeOfDay[0].slice(0, 2)) : 0;
          if (!preceding.when?.length || preceding.when.every(event => {
            const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
            return range && clockHourInRange(hour, range);
          })) singleClockPredecessor = prior[0];
        }
        // Every finite duration can end within a local day. The execution
        // owner knows its actual endpoint, order clock and timezone; grammar
        // must preserve NEXT instead of reducing it to an elapsed offset.
        // A displaced dated endpoint still belongs to execution, which knows
        // the actual occupied day rather than just the nominal calendar end.
        const displaced = schedules.some(value => Boolean(value?.administrationOffsetMinutes));
        // An authored calendar end is a ceiling, not the completion of an
        // earlier count or duration. Native execution owns that completion.
        const finiteCompletion = schedules.some(value => value?.count !== undefined ||
          value?.countMax !== undefined || value?.sharedCount ||
          value?.duration !== undefined || value?.durationUnit !== undefined);
        contextualPredecessor = (!start || displaced || finiteCompletion) &&
          (singleClockPredecessor !== undefined || priorStart === null || finiteCompletion ||
          schedules.some(value => isPreviousPhaseAnchor(value?.phaseStartReference) ||
            // An unfiltered open phase keeps its shared civil origin. A day
            // selection leaves that date as a floor, not a known completion.
            (!firstSchedule?.boundsStart || hasCalendarSelection(value)) && hasIndependentRecurrence(value, false)));
      }
      const authoredOffset = schedule.evidence.some(item => !isNextDayScheduleRule(item.rule) &&
        (item.scheduleFields?.indexOf('treatmentStartOffsetDays') ?? -1) >= 0 &&
        item.spans.some(span => span.start >= 0 && span.end <= clause.rawText.length));
      // A standalone NEXT starts at the next civil day. In a sequence this
      // provisional anchor is replaced by the predecessor's own boundary.
      if (!authoredOffset && schedule.phaseStartReference === "treatment-day-start")
        delete schedule.phaseStartReference;
      // An independent source onset remains its own owner. Remove only the
      // provisional relative-day offset when an authored calendar start owns it.
      if (authoredOffset || contextualPredecessor && (schedule.boundsStart || schedule.calendarEvents?.length)) {
        if (!authoredOffset) delete schedule.treatmentStartOffsetDays;
        continue;
      }
      nextDayRelation = true;
      if (schedule.duration === 1 && schedule.durationUnit === FhirPeriodUnit.Day &&
          schedule.evidence.some(item => item.rule === NEXT_DAY_SCHEDULE_RULE) &&
          !schedule.evidence.some(item => (item.scheduleFields?.indexOf("duration") ?? -1) >= 0)) finiteNextDay = true;
      if (singleClockPredecessor !== undefined) {
        const predecessor = states[singleClockPredecessor].primaryClause;
        predecessor.schedule!.count = 1;
        predecessor.evidence.push({ rule: "hpsg.regimen.single-clock-before-next-day", spans: [],
          scheduleFields: ["count"],
          note: "The next-morning continuation follows this one explicitly clocked administration." });
        singleClockPredecessor = undefined;
      }
      if (contextualPredecessor) {
        contextualNextDay = true;
        if (phasePauseDays) schedule.treatmentStartOffsetDays = phasePauseDays;
        else delete schedule.treatmentStartOffsetDays;
        schedule.phaseStartReference = 'previous-phase-next-day';
      } else if (start) {
        // A dated predecessor supplies an actual next calendar day. It must
        // not also claim the unrelated second day of treatment.
        datedNextDay = phasePauseDays ? advanceDate(start, phasePauseDays) : start;
        schedule.boundsStart ??= datedNextDay;
        delete schedule.treatmentStartOffsetDays;
      } else if (firstSchedule?.boundsStart && priorStart !== null) {
        // An open dated phase supplies a civil origin, not a completion.
        // NEXT follows that shared date; keep the predecessor's authored end
        // absent, rather than replacing its calendar origin with treatment day 2.
        datedNextDay = advanceDate(firstSchedule.boundsStart, 1 + phasePauseDays);
        schedule.boundsStart ??= datedNextDay;
        delete schedule.treatmentStartOffsetDays;
      } else {
        if (relativeNextDay === undefined) {
          // Finite and dependent predecessors were handled above. An
          // otherwise unbounded NEXT uses the established local-day origin.
          relativeNextDay = priorStart === null ? null : priorStart + 1;
          localNextDay = relativeNextDay !== null;
        }
        if (relativeNextDay === null) delete schedule.treatmentStartOffsetDays;
        else {
          schedule.treatmentStartOffsetDays = relativeNextDay;
          if (localNextDay) schedule.phaseStartReference = "treatment-day-start";
        }
      }
      clause.evidence.push({ rule: 'hpsg.regimen.next-day-onset', spans: [],
        scheduleFields: schedule.phaseStartReference && schedule.treatmentStartOffsetDays !== undefined
          ? ["phaseStartReference", "treatmentStartOffsetDays"]
          : schedule.phaseStartReference ? ['phaseStartReference'] :
            datedNextDay ? ['boundsStart'] : relativeNextDay === null ? [] : ['treatmentStartOffsetDays'],
        note: 'The next-day daughter follows the complete preceding phase, retaining its authored endpoint or origin.' });
    }
    if (contextualNextDay || localNextDay || datedNextDay) {
      // Coordination already established one successor phase. Its onset scopes
      // over daughters that omit an onset, while independently authored dates
      // and treatment offsets remain local to their own administrations.
      for (const member of next) {
        const clause = states[member]?.primaryClause;
        if (!clause) continue;
        const schedule = clause.schedule;
        if (states[member]?.relativePhaseStart || schedule?.phaseStartReference || schedule?.treatmentStartOffsetDays !== undefined ||
            schedule?.boundsStart || schedule?.calendarEvents?.length) continue;
        clause.schedule ??= {};
        if (finiteNextDay && schedule && !schedule.sharedCount && !schedule.openEndedStart &&
            (schedule.timeOfDay?.length || schedule.when?.length || schedule.eventAlternatives?.length))
          boundNextDayPositions(states[member], schedule, clause.clinicalQuantity?.dividedDoseCount);
        if (datedNextDay) clause.schedule.boundsStart = datedNextDay;
        else {
          clause.schedule.phaseStartReference = contextualNextDay ? 'previous-phase-next-day' : "treatment-day-start";
          if (contextualNextDay && phasePauseDays)
            clause.schedule.treatmentStartOffsetDays = phasePauseDays;
          else if (localNextDay && relativeNextDay !== null && relativeNextDay !== undefined)
            clause.schedule.treatmentStartOffsetDays = relativeNextDay;
        }
        clause.evidence.push({ rule: 'hpsg.regimen.shared-next-day-onset', spans: [],
          scheduleFields: datedNextDay ? ['boundsStart'] : clause.schedule.treatmentStartOffsetDays !== undefined
            ? ["phaseStartReference", "treatmentStartOffsetDays"] : ['phaseStartReference'],
          note: 'The coordinated successor shares the phase onset while retaining its local dose and clock.' });
      }
    }
    const explicitStarts = next.map(index => states[index]?.primaryClause.schedule?.treatmentStartOffsetDays)
      .filter((value): value is number => value !== undefined);
    const typedChange = next.some(index => Boolean(states[index]?.primaryClause.regimenAdjustment));
    const explicitStart = !contextualNextDay && (typedChange || nextDayRelation) && explicitStarts.length &&
      explicitStarts.every(value => value === explicitStarts[0]) ? explicitStarts[0] : undefined;
    if (explicitStart !== undefined && priorStart !== null && explicitStart > priorStart) {
      // An explicit source-relative ADD/REPLACE onset closes the preceding
      // phase. Civil NEXT already supplies the successor boundary to execution;
      // an elapsed length here would incorrectly keep the predecessor past midnight.
      // Never derive an elapsed length from unrelated lowered parallel members.
      for (const member of prior) {
        const clause = states[member]?.primaryClause;
        const schedule = clause?.schedule;
        if (!clause || !schedule || localNextDay || schedule.duration !== undefined ||
            schedule.boundsStart || schedule.boundsEnd || schedule.calendarEvents?.length) continue;
        schedule.duration = explicitStart - priorStart;
        schedule.durationUnit = FhirPeriodUnit.Day;
        clause.evidence.push({ rule: 'hpsg.regimen.relative-adjustment-onset',
          spans: [], scheduleFields: ['duration', 'durationUnit'],
          note: 'The next source-typed phase starts at its explicit treatment-relative offset.' });
      }
      relativePhaseStarts.set(edge.to, { offset: explicitStart, civil: next.some(index =>
        states[index]?.primaryClause.schedule?.phaseStartReference === "treatment-day-start") });
      // The same source onset also belongs to the succeeding step's start.
      // Do not erase it after bounding the predecessor: R6/R5 lowering must
      // still emit the exact treatment-relative date on the next phase.
    } else if (start && phasePauseDays && !schedules.some(schedule => schedule?.administrationOffsetMinutes)) {
      // An undisplaced dated completion owns its pause independently of the order.
      // A delayed endpoint stays with the shared execution completion below.
      // Preserve a successor's explicit onset instead of replacing that owner.
      relativePhaseStarts.set(edge.to, null);
      for (const member of next) {
        const clause = states[member]?.primaryClause;
        const schedule = clause?.schedule;
        if (!clause || states[member]?.relativePhaseStart || schedule?.treatmentStartOffsetDays !== undefined ||
            schedule?.phaseStartReference || schedule?.boundsStart ||
            schedule?.calendarEvents?.length) continue;
        (clause.schedule ??= {}).boundsStart = advanceDate(start, phasePauseDays);
        clause.evidence.push({
          rule: "hpsg.regimen.terminal-treatment-pause",
          spans: [], scheduleFields: ["boundsStart"],
          note: "The next administration starts after the dated completion and its finite no-medication interval."
        });
      }
    } else if (!contextualNextDay) {
      const lengths = schedules.map(exactPhaseDurationDays);
      if (priorStart !== null && lengths.length &&
          lengths.every((value): value is number => value !== undefined)) {
        const phaseStart = priorStart + Math.max(...lengths) + phasePauseDays;
        relativePhaseStarts.set(edge.to, { offset: phaseStart, civil: priorCivil });
        if (phasePauseDays) {
          for (const member of next) {
            const clause = states[member]?.primaryClause;
            const schedule = clause?.schedule;
            if (!clause || !schedule || states[member]?.relativePhaseStart || schedule.treatmentStartOffsetDays !== undefined ||
                schedule.phaseStartReference || schedule.boundsStart || schedule.boundsEnd) continue;
            schedule.treatmentStartOffsetDays = phaseStart;
            if (priorCivil) schedule.phaseStartReference = "treatment-day-start";
            clause.evidence.push({
              rule: "hpsg.regimen.terminal-treatment-pause",
              spans: [], scheduleFields: schedule.phaseStartReference
                ? ["treatmentStartOffsetDays", "phaseStartReference"] : ["treatmentStartOffsetDays"],
              note: "The next administration starts after an explicit finite no-medication interval."
            });
          }
        }
      } else {
        relativePhaseStarts.set(edge.to, null);
        // A counted or elapsed/calendar-unit phase keeps its actual completion
        // in execution. The terminal pause displaces that same shared boundary.
        if (phasePauseDays && schedules.length && schedules.every(schedule =>
          hasExactScheduleDuration(schedule) || hasExactScheduleCount(schedule) || phaseEndExclusive(schedule))) {
          for (const member of next) {
            const clause = states[member]?.primaryClause;
            const schedule = clause?.schedule;
            if (!clause || !schedule || states[member]?.relativePhaseStart || schedule.treatmentStartOffsetDays !== undefined ||
                schedule.phaseStartReference || schedule.boundsStart || schedule.boundsEnd ||
                schedule.calendarEvents?.length) continue;
            schedule.phaseStartReference = "previous-phase-end";
            schedule.treatmentStartOffsetDays = phasePauseDays;
            clause.evidence.push({
              rule: "hpsg.regimen.terminal-treatment-pause",
              spans: [], scheduleFields: ["phaseStartReference", "treatmentStartOffsetDays"],
              note: "The typed pause starts at the preceding phase's actual exclusive end."
            });
          }
        }
      }
    } else relativePhaseStarts.set(edge.to, null);
    // A replacement names the changed positions, not all the positions of its
    // phase. Defer an explicit reference (and chains of those references)
    // until the unchanged positions and their branch identities are present.
    if (graph.phases[edge.from].hasAlternatives && next.some(i => expandsPredecessor(states[i])))
      graph.phases[edge.to].hasAlternatives = true;
    if (pending && next.some(i => states[i].primaryClause.schedule?.timingReference === "previous") &&
        prior.some(i => expandsPredecessor(states[i]) || pending.has(states[i]))) {
      for (const target of next) {
        if (states[target].primaryClause.schedule?.timingReference === "previous") {
          pending.set(states[target], (expanded, ranges, previous, index) =>
            inheritMembers(expanded, ranges, edge, previous, [index],
              previous.map(i => expanded[i].primaryClause.schedule), start, true));
        } else inheritMembers(states, segments, edge, prior, [target], schedules, start);
      }
    } else inheritMembers(states, segments, edge, prior, next, schedules, start);
  }
  return applications;

  function inheritMembers(
    states: readonly ParserState[], segments: readonly HpsgSigSegment[], edge: PhaseEdge,
    prior: number[], next: number[], schedules: CanonicalSigClause["schedule"][], start: string | undefined,
    canProject = false
  ): number[] | undefined {
    let separateOffsets = false;
    let projectedPositions: number[] | undefined;
    const shared = schedules[0];
    // A selected hold can project one authored choice into sibling states.
    // Reassemble only a complete original set, using each daughter's current
    // timing rather than restoring the source option's earlier offsets.
    const projectedSource = states[prior[0]]?.eventAlternativeProjection;
    let projectedAlternativeCount = 0;
    const completeProjectedChoice = Boolean(projectedSource &&
      prior.every((index, position) => {
        const projection = states[index]?.eventAlternativeProjection, schedule = schedules[position];
        const first = prior.findIndex(member =>
          states[member]?.eventAlternativeProjection?.alternativeIndex === projection?.alternativeIndex);
        if (projection?.alternativeIndex !== undefined && first === position) projectedAlternativeCount++;
        const sibling = schedules[first];
        // The offset belongs to an event position, not to its branch as a whole.
        // Keep differing positions only where the recipient can project daughters.
        if (schedule && (schedule.offset !== sibling?.offset || schedule.offsetMin !== sibling?.offsetMin ||
            schedule.offsetMax !== sibling?.offsetMax)) {
          if (!canProject) return false;
          separateOffsets = true;
        }
        return projection !== undefined && projection.source === projectedSource.source &&
          projection.alternativeCount === projectedSource.alternativeCount &&
          (projection.alternativeIndex === undefined ||
            projection.alternativeIndex >= 0 && projection.alternativeIndex < projectedSource.alternativeCount) &&
          schedule !== undefined && !schedule.eventAlternatives?.length &&
          (projection.alternativeIndex === undefined || !schedule.timeOfDay?.length);
      }) && projectedAlternativeCount === projectedSource.alternativeCount);
    // The unindexed daughters are concurrent positions, not another choice.
    // Keep only their current anchors; the source identity never restores old timing.
    const independentIndex = completeProjectedChoice ? prior.findIndex(member =>
      states[member]?.eventAlternativeProjection?.alternativeIndex === undefined) : -1;
    const independent = independentIndex < 0 ? undefined : schedules[independentIndex];
    let independentWhen = independent?.when, independentTimes = independent?.timeOfDay;
    if (independent) for (let position = independentIndex + 1; position < prior.length; position++) {
      if (states[prior[position]]?.eventAlternativeProjection?.alternativeIndex !== undefined) continue;
      const schedule = schedules[position]!;
      if (schedule.when?.length) {
        if (independentWhen === independent.when) independentWhen = independent.when ? [...independent.when] : [];
        for (const event of schedule.when) if (independentWhen!.indexOf(event) < 0) independentWhen!.push(event);
      }
      if (schedule.timeOfDay?.length) {
        if (independentTimes === independent.timeOfDay) independentTimes = independent.timeOfDay ? [...independent.timeOfDay] : [];
        for (const clock of schedule.timeOfDay) if (independentTimes!.indexOf(clock) < 0) independentTimes!.push(clock);
      }
    }
    // A recurring event and its offset form one donated anchor in both
    // explicit timing references and ordinary sequential ellipsis.
    const recurringAnchors = (completeProjectedChoice ? independentWhen : shared?.when)
      ?.filter(event => event !== SequenceEventTiming.Immediate);
    const concurrent = canProject && !graph.phases[edge.from].hasAlternatives &&
        prior.every(index => !states[index].eventAlternativeProjection)
      ? concurrentClockPositions(schedules) : undefined;
    const donorTimes = completeProjectedChoice ? independentTimes : concurrent ?? shared?.timeOfDay;
    const eventDonor = completeProjectedChoice ? independent : shared;
    const eventTiming = recurringAnchors?.length ? { when: recurringAnchors,
      offset: eventDonor?.offset, offsetMin: eventDonor?.offsetMin, offsetMax: eventDonor?.offsetMax } : undefined;
    let disjointPositions = true;
    const eventAlternatives = completeProjectedChoice
      ? Array.from({ length: projectedSource!.alternativeCount }, (_, alternativeIndex) => {
        const index = prior.find(member =>
          states[member]?.eventAlternativeProjection?.alternativeIndex === alternativeIndex)!;
        const schedule = states[index].primaryClause.schedule!;
        let when = schedule.when;
        if (separateOffsets && (!when?.length || when.indexOf(SequenceEventTiming.Immediate) >= 0))
          disjointPositions = false;
        for (const member of prior) {
          if (member === index ||
              states[member]?.eventAlternativeProjection?.alternativeIndex !== alternativeIndex) continue;
          // Allocate a union only for actual concurrent daughters of one option.
          // A single daughter keeps its current anchor reference unchanged.
          if (when === schedule.when) when = schedule.when ? [...schedule.when] : [];
          const anchors = states[member].primaryClause.schedule?.when;
          if (separateOffsets && !anchors?.length) disjointPositions = false;
          for (const event of anchors ?? []) {
            if (separateOffsets && (event === SequenceEventTiming.Immediate || when!.indexOf(event) >= 0))
              disjointPositions = false;
            if (when!.indexOf(event) < 0) when!.push(event);
          }
        }
        if (separateOffsets) return { when };
        return { when, offset: schedule.offset,
          offsetMin: schedule.offsetMin, offsetMax: schedule.offsetMax };
      }) : shared?.eventAlternatives;
    const eventChoiceSource = completeProjectedChoice ? projectedSource!.source
      : states[prior[0]]?.eventAlternativeSource ?? eventAlternatives?.[0];
    const optionAnchorCount = choiceAnchorCount(eventAlternatives);
    const alternativeAnchorCount = optionAnchorCount ?? 0;
    const sameAlternativeAnchorCount = optionAnchorCount !== undefined;
    const sharedAnchors = schedules.every((schedule, position) =>
      // An unallocated exception cannot donate the unmodified positions.
      !states[prior[position]].primaryClause.clinicalAdjuncts?.conditionTarget?.localException &&
      // Equal wording in independently authored choices is not one antecedent.
      (completeProjectedChoice || (schedule?.eventAlternatives?.length ?? 0) === (eventAlternatives?.length ?? 0)) &&
      (completeProjectedChoice || (schedule?.eventAlternatives?.every((alternative, index) => alternative === eventAlternatives?.[index] ||
        eventChoiceSource !== undefined &&
        (states[prior[position]]?.eventAlternativeSource ?? schedule.eventAlternatives?.[0]) === eventChoiceSource &&
        sameSet(alternative.when, eventAlternatives?.[index].when) &&
        alternative.offset === eventAlternatives?.[index].offset &&
        alternative.offsetMin === eventAlternatives?.[index].offsetMin &&
        alternative.offsetMax === eventAlternatives?.[index].offsetMax) ?? true)) &&
      (completeProjectedChoice || sameSet(schedule?.when, shared?.when)) &&
      (completeProjectedChoice || concurrent !== undefined || sameSet(schedule?.timeOfDay, shared?.timeOfDay)) &&
      equalStructuredValues(schedule?.clockWindow, shared?.clockWindow) &&
      equalStructuredValues(schedule?.eventWindow, shared?.eventWindow) &&
      equalStructuredValues(schedule?.activityTiming, shared?.activityTiming) &&
      (completeProjectedChoice || schedule?.offset === shared?.offset) &&
      (completeProjectedChoice || schedule?.offsetMin === shared?.offsetMin) &&
      (completeProjectedChoice || schedule?.offsetMax === shared?.offsetMax)
    );
    // The complete recurrence needs one unambiguous antecedent, independently
    // of whether the predecessor members happen to share their clock anchors.
    const cadence = {
      frequency: shared?.frequency, frequencyMax: shared?.frequencyMax,
      ...(shared?.frequencyWithinDay ? { frequencyWithinDay: true as const } : undefined),
      period: shared?.period, periodMax: shared?.periodMax, periodUnit: shared?.periodUnit,
      timingCode: shared?.timingCode,
      dayOfWeek: completeProjectedChoice ? projectedSource!.sourceDays : shared?.dayOfWeek,
      dayOfMonth: shared?.dayOfMonth, weekdayOrdinal: shared?.weekdayOrdinal
    };
    // A selective hold can split only one alternative. Each resulting
    // frequency is its local daily share. Count one complete alternative
    // plus the independent positions, never both sides of the choice.
    const projectedDaily = completeProjectedChoice && sameAlternativeAnchorCount && alternativeAnchorCount > 0 &&
      schedules.every(schedule => schedule?.period === 1 && schedule.periodUnit === "d" &&
        schedule.periodMax === undefined && schedule.frequencyMax === undefined &&
        schedule.frequencyWithinDay === undefined && schedule.timingCode === undefined &&
        schedule.frequency === (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0) &&
        schedule.frequency > 0);
    if (projectedDaily) {
      const independentCount = (recurringAnchors?.length ?? 0) + (donorTimes?.length ?? 0);
      // Keep a shared local cadence when it already covers each whole option
      // and the independent positions. Repartitioning it would add a timing
      // code mask. Equal daughter frequencies alone do not prove this after a split.
      if ((independentCount > 0 && independentCount !== alternativeAnchorCount) ||
          schedules.some(schedule => schedule?.frequency !== alternativeAnchorCount))
        cadence.frequency = alternativeAnchorCount + independentCount;
    }
    if (concurrent && schedules.some(schedule => schedule?.frequency !== undefined)) {
      cadence.frequency = concurrent.length;
      cadence.period = 1;
      cadence.periodUnit = FhirPeriodUnit.Day;
      delete cadence.timingCode;
    }
    const cadenceKeys = Object.keys(cadence) as (keyof typeof cadence)[];
    // A branch-local hold can subtract weekdays from the projected schedule.
    // The original cadence owns the new phase, while its chosen anchors keep
    // their current offsets. Independently authored schedules must still agree.
    const sharedCadence = schedules.every((schedule, position) => cadenceKeys.every(key =>
      concurrent && (key === "frequency" || key === "period" || key === "periodUnit" || key === "timingCode") ? true :
      key === "frequency" && projectedDaily ? true :
      key === "dayOfWeek" && completeProjectedChoice
        ? sameSet(states[prior[position]].eventAlternativeProjection!.sourceDays, cadence.dayOfWeek) :
      key === "dayOfWeek" && schedule?.dayOfWeek !== undefined && cadence.dayOfWeek !== undefined
        ? sameSet(schedule.dayOfWeek, cadence.dayOfWeek)
        : equalStructuredValues(schedule?.[key], cadence[key])));
    // The target-transition construction may carry an omitted administration
    // method only when the entire predecessor phase agrees on the typed head.
    const sourceMethods = prior.map(index => states[index]?.primaryClause.method);
    const priorHasRate = prior.every(index => isAdministrationRate(states[index]?.primaryClause.clinicalQuantity));
    const sharedMethod = (edge.relation.semanticLicense === 'target-transition' ||
      edge.relation.semanticLicense === 'dose-continuation') &&
      sourceMethods[0] &&
      sourceMethods.every(method => equalStructuredValues(method, sourceMethods[0]))
      ? sourceMethods[0] : undefined;

    for (const index of next) {
      const clause = states[index]?.primaryClause;
      const schedule = clause?.schedule;
      if (!clause) continue;

      const fields: string[] = [];
      const donorStart = segments[prior[0]]?.start ?? 0;
      const recipientStart = segments[index]?.start ?? 0;
      if (edge.relation.semanticLicense === 'dose-continuation' &&
          (clause.prn?.enabled || edge.relation.repeatsAdministration) &&
          !clause.clinicalQuantity && !clause.evidence.some(item => item.lexicalCategory === 'dose' &&
            item.spans.some(span => span.start >= 0 && span.end <= clause.rawText.length))) {
        // A PRN or Repeat successor can omit the repeated administration, but only
        // features shared by the whole predecessor phase have an antecedent.
        // In particular, never pick the last of several different doses.
        const antecedents = prior.map(member => states[member]?.primaryClause);
        const first = antecedents[0];
        if (first?.dose && antecedents.every(value => equalStructuredValues(value?.dose, first.dose))) {
          clause.dose = cloneInheritedValue(first.dose, donorStart, recipientStart);
          fields.push('dose');
        } else {
          // Earlier local ellipsis may have a nearest-neighbor quantity;
          // it is not authoritative across a multi-component predecessor.
          delete clause.dose;
          clause.patientInstruction = clause.patientInstruction ?? clause.rawText;
        }
        if (!clause.route && first?.route && antecedents.every(value => equalStructuredValues(value?.route, first.route))) {
          clause.route = cloneInheritedValue(first.route, donorStart, recipientStart);
          fields.push('route');
        }
        if (!clause.site && first?.site && antecedents.every(value => equalStructuredValues(value?.site, first.site))) {
          clause.site = cloneInheritedSite(first.site, donorStart, recipientStart);
          fields.push('site');
        }
      }
      const recipientHasRate = isAdministrationRate(clause.clinicalQuantity);
      const recipientRoute = clause.route;
      const routeCompatible = !recipientRoute || prior.every(index => {
        const priorRoute = states[index]?.primaryClause.route;
        // A continued administration rate can refine an omitted route. Other
        // explicit routes need a shared antecedent; evidence rebasing does not
        // change that route's clinical identity.
        return priorRoute ? (priorRoute.code && recipientRoute.code
          ? priorRoute.code === recipientRoute.code
          : priorRoute.text === recipientRoute.text) : priorHasRate && recipientHasRate;
      });
      if (sharedMethod && !clause.method && routeCompatible && (!recipientHasRate || priorHasRate)) {
        clause.method = cloneInheritedValue(sharedMethod, donorStart, recipientStart);
        applyAdministrationDurationSemantics(states[index], options, true);
        // Only an end materialized from this provisional course duration can
        // disappear when the inherited head claims administration run time.
        // Independently authored or subsequently changed bounds stay intact.
        const derivedEnd = schedule && derivedEnds?.get(schedule);
        if (derivedEnd && schedule?.boundsEnd === derivedEnd && schedule.duration === undefined)
          delete schedule.boundsEnd;
        fields.push('method');
      }
      // A named omission may select a reference from unlike concurrent
      // anchors. The same exception/count decision below owns both that domain
      // and an already shared anchor set; no selected carrier is a count proof.
      const mixedReference = !sharedAnchors && sharedCadence && schedule?.timingReference === "previous" &&
        clause.clinicalAdjuncts?.conditionTarget?.localException &&
        !graph.phases[edge.from].hasAlternatives &&
        prior.every(member => !states[member].eventAlternativeProjection &&
          !states[member].primaryClause.clinicalAdjuncts?.conditionTarget?.localException) &&
        schedules.every(value => value && !value.eventAlternatives?.length &&
          !value.clockWindow && !value.eventWindow && !value.activityTiming?.length &&
          !value.calendarEvents?.length && !value.timingReference &&
          !value.when?.some(event => event === SequenceEventTiming.Immediate) &&
          ((value.timeOfDay?.length ?? 0) + (value.when?.length ?? 0)) > 0);
      const reference = shared;
      const referenceAnchors = sharedAnchors || mixedReference;
      const referenceTimes = donorTimes;
      const referenceEvents = eventTiming;
      const referenceAlternatives = eventAlternatives;
      let retained: CanonicalScheduleExpr | undefined;
      // A local cadence owns compatibility of the complete recurring anchor set.
      // Both the timing anaphor and ordinary ellipsis use the same decision
      // before copying clocks or events and their offsets.
      const donorAnchorCount = mixedReference
        ? schedules.reduce((count, value) => count + (value?.timeOfDay?.length ?? 0) + (value?.when?.length ?? 0), 0)
        : (referenceTimes?.length ?? 0) + (referenceEvents?.when.length ?? 0) + alternativeAnchorCount;
      const calendarPeriod = schedule?.period ?? 1;
      const singleCalendarAnchor = donorAnchorCount === 1 &&
        Number.isInteger(calendarPeriod) && calendarPeriod > 0 &&
        (schedule?.periodUnit === "d" || schedule?.periodUnit === "wk" ||
         schedule?.periodUnit === "mo" || schedule?.periodUnit === "a");
      const successorFrequency = schedule?.frequency ??
        (schedule?.period !== undefined || schedule?.periodUnit !== undefined ? 1 : undefined);
      const selectedWeekdays = schedule?.frequency !== undefined && schedule.periodUnit === "wk" && calendarPeriod === 1
        ? schedule.dayOfWeek?.length || 1 : 1;
      // A weekly frequency counts the selected days; donor clocks count slots
      // within one such day. Leave every existing period/anchor guard intact.
      // A selected weekday on a multiweek interval constrains the eligible
      // weeks. It does not assert that the referenced day has only one dose.
      const selectedWeeks = schedule?.timingReference === "previous" && schedule.periodUnit === "wk" &&
        Number.isInteger(calendarPeriod) && calendarPeriod >= 1 && schedule.periodMax === undefined &&
        !!schedule.dayOfWeek?.length && schedule.frequency === undefined && schedule.frequencyMax === undefined;
      const matchesSuccessorCadence = successorFrequency === undefined || selectedWeeks || sameAlternativeAnchorCount && (
        successorFrequency / selectedWeekdays === donorAnchorCount &&
        (singleCalendarAnchor || (schedule?.period === undefined || schedule.period === 1) &&
          (schedule?.periodUnit === undefined || schedule.periodUnit === 'd')) &&
        (schedule?.frequencyMax === undefined || schedule.frequencyMax / selectedWeekdays === donorAnchorCount)
      );
      const hadRecurrence = Boolean(schedule && hasPhaseRecurrence(schedule));
      const onsetOnlyContinuation = edge.relation.semanticLicense === "dose-continuation" &&
        (schedule?.treatmentStartOffsetDays !== undefined || Boolean(schedule?.phaseStartReference)) &&
        !clause.prn?.enabled && prior.length === 1 && schedule && !hadRecurrence &&
        (shared?.count !== 1 || cadenceKeys.some(key => cadence[key] !== undefined)) &&
        (hasPhaseRecurrence(shared) || Boolean(shared?.activityTiming?.length));
      const replacedDays = completeProjectedChoice && prior.some(member => {
        const projection = states[member].eventAlternativeProjection!;
        return projection.replacementDays !== undefined && !sameSet(projection.replacementDays, projection.sourceDays);
      });
      const split = completeProjectedChoice && (separateOffsets || replacedDays);
      // A named omission can reduce inherited positions, never a count
      // explicitly supplied by the successor, including split options.
      const countedSuccessor = schedule?.frequency !== undefined || schedule?.frequencyMax !== undefined;
      // Only an explicit, resolved reference licenses splitting this successor.
      // A repeated event in the same option cannot be assigned two offsets.
      if (split && (!canProject || schedule?.timingReference !== "previous" || !referenceAnchors || !sharedCadence ||
          !matchesSuccessorCadence || !sameAlternativeAnchorCount || !disjointPositions ||
          countedSuccessor && clause.clinicalAdjuncts?.conditionTarget?.localException ||
          !projectedDaily && successorFrequency === undefined && cadence.frequency !== undefined)) continue;
      const inheritsReference = Boolean(schedule &&
        (schedule.timingReference === "previous" || onsetOnlyContinuation) && referenceAnchors && sharedCadence && reference);
      if (schedule && (inheritsReference ||
          !schedule.calendarEvents?.length && hadRecurrence && referenceAnchors)) {
        // A local event, activity or clock owns the entire anchor group. The
        // same eligible donor anchors serve explicit reference and ellipsis.
        const hasLocalAnchor = Boolean(schedule.clockWindow || schedule.eventWindow || schedule.activityTiming?.length ||
          schedule.when?.length || schedule.timeOfDay?.length || schedule.eventAlternatives?.length);
        // An explicit reference supplies the positions to which a local
        // exception applies. Resolve on a copy before checking the cadence
        // of the surviving positions. Split alternatives have their own
        // per-branch allocation during phase expansion.
        const inheritedCadence = inheritsReference && !cadenceKeys.some(key => schedule[key] !== undefined)
          ? cadence : undefined;
        if (inheritsReference && !hasLocalAnchor && schedule.timingReference === "previous" &&
            clause.clinicalAdjuncts?.conditionTarget?.localException && !countedSuccessor && !split &&
            !reference?.clockWindow && !reference?.eventWindow && !reference?.activityTiming?.length &&
            (referenceEvents || referenceTimes?.length || referenceAlternatives?.length)) {
          const proposed = { ...clause, clinicalAdjuncts: { ...clause.clinicalAdjuncts },
            schedule: { ...schedule, ...referenceEvents, timeOfDay: referenceTimes, eventAlternatives: referenceAlternatives } };
          // A named exception removes exactly one position per option. A
          // daily count can follow it only if it covered every original
          // position. Never rewrite a count authored on the successor.
          const countedDaily = inheritedCadence?.period === 1 && inheritedCadence.periodUnit === FhirPeriodUnit.Day &&
            (inheritedCadence.frequency !== undefined || inheritedCadence.frequencyMax !== undefined);
          const complete = !countedDaily || sameAlternativeAnchorCount && inheritedCadence.frequency === donorAnchorCount &&
            inheritedCadence.frequencyMax === undefined && inheritedCadence.periodMax === undefined &&
            inheritedCadence.frequencyWithinDay === undefined;
          const selected = complete && remainingDosePositions(proposed,
            mixedReference ? prior.map(member => states[member]) : [{ primaryClause: proposed }]);
          const surviving = selected ? selected.filter((value): value is CanonicalScheduleExpr => value !== undefined) : undefined;
          let remaining = surviving?.length === 1 ? surviving[0] : undefined;
          if (surviving && surviving.length > 1 && surviving.every(value =>
              value.offset === surviving[0].offset && value.offsetMin === surviving[0].offsetMin &&
              value.offsetMax === surviving[0].offsetMax)) {
            // The complete shared count was checked against the original
            // domain above. It is not a separate count on each retained row.
            const clocks = concurrentClockPositions(countedDaily
              ? surviving.map(value => ({ ...value, frequency: undefined })) : surviving);
            if (clocks) remaining = { ...surviving[0], timeOfDay: clocks };
          }
          if (remaining && (matchesSuccessorCadence ||
              !remaining.eventAlternatives?.length &&
              (remaining.timeOfDay?.length ?? 0) + (remaining.when?.length ?? 0) === 1)) {
            retained = { ...schedule, when: remaining.when, timeOfDay: remaining.timeOfDay,
              offset: remaining.offset, offsetMin: remaining.offsetMin, offsetMax: remaining.offsetMax,
              eventAlternatives: remaining.eventAlternatives };
            if (countedDaily) {
              retained.frequency = donorAnchorCount - 1;
              retained.timingCode = undefined;
            }
            delete clause.clinicalAdjuncts.conditionTarget;
          }
        }
        // A mixed domain has no reference until its named exception and
        // inherited count have both been resolved by the decision above.
        if (mixedReference && !retained) continue;
        const anchors = retained || (!hasLocalAnchor && matchesSuccessorCadence &&
          (referenceEvents || referenceTimes?.length || referenceAlternatives?.length)
          ? { ...referenceEvents, timeOfDay: referenceTimes, eventAlternatives: referenceAlternatives } : undefined);
        // Only an explicit reference or licensed onset-only continuation
        // inherits cadence/windows. Ordinary ellipsis retains its local cadence.
        const recurrence: Partial<CanonicalScheduleExpr> | undefined = inheritsReference ? {
          ...inheritedCadence,
          ...anchors,
          clockWindow: hasLocalAnchor ? undefined : reference?.clockWindow,
          eventWindow: hasLocalAnchor ? undefined : reference?.eventWindow,
          activityTiming: hasLocalAnchor ? undefined : reference?.activityTiming
        } : anchors;
        let inheritedRecurrence = false;
        if (recurrence) for (const key of Object.keys(recurrence) as (keyof typeof recurrence)[]) {
          const inherited = recurrence[key];
          if (schedule[key] === undefined && inherited !== undefined) {
            if (key === "eventAlternatives") {
              // Timing is inherited; the donor's finite allowance belongs to
              // its own phase. Keep the authored choice identity separately.
              schedule.eventAlternatives = recurrence.eventAlternatives!.map(alternative =>
                alternative.count === undefined ? alternative : {
                  when: alternative.when, offset: alternative.offset,
                  offsetMin: alternative.offsetMin, offsetMax: alternative.offsetMax
                });
              states[index].eventAlternativeSource = eventChoiceSource;
            } else {
              (schedule as Record<string, unknown>)[key] = key === "timeOfDay"
                ? [...recurrence.timeOfDay!] : cloneStructuredValue(inherited);
            }
            inheritedRecurrence = true;
            if (!inheritsReference) fields.push(key);
          }
        }
        // A weekly count copied with the donor's cadence counted the donor's
        // positions. This phase counts the positions it actually retains.
        const borrowedWeeklyCount = inheritedCadence?.periodUnit === FhirPeriodUnit.Week &&
          inheritedCadence.frequencyMax === undefined &&
          inheritedCadence.frequency === (inheritedCadence.dayOfWeek?.length ?? 0) * donorAnchorCount;
        if (inheritsReference && inheritedRecurrence && (borrowedWeeklyCount || selectedWeeks && !hasLocalAnchor)) {
          // Split positions have separate allowances. A unified choice needs
          // enough slots for all positions in one branch, never both branches.
          const choicePositions = !split && schedule.eventAlternatives?.length && sameAlternativeAnchorCount
            ? alternativeAnchorCount : 0;
          const positions = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0) + choicePositions;
          if (positions) schedule.frequency = schedule.dayOfWeek!.length * positions;
        }
        if (inheritsReference) {
          if (retained && inheritedRecurrence && clause.clinicalAdjuncts?.conditionTarget?.localException)
            delete clause.clinicalAdjuncts.conditionTarget;
          // A selected recurrence supersedes the unowned single-dose default.
          // A count with its own source daughter remains an independent bound.
          if (inheritedRecurrence && hasImplicitSingleCount(clause)) delete schedule.count;
          if (!hasLocalAnchor && schedule.timingReference === "previous" &&
              (schedule.when?.length || schedule.timeOfDay?.length || schedule.clockWindow || schedule.eventWindow ||
               schedule.activityTiming?.length || schedule.eventAlternatives?.length)) {
            if (split) projectedPositions = prior;
            delete schedule.timingReference;
            // Only remove the exact typed reference advice after it is resolved.
            // Without a predecessor the source preference stays readable/editable.
            if (clause.additionalInstructions?.length) {
              clause.additionalInstructions = clause.additionalInstructions.filter(instruction =>
                !instruction.evidence?.some(item =>
                  (item.scheduleFields?.indexOf('timingReference') ?? -1) >= 0));
              if (!clause.additionalInstructions.length) delete clause.additionalInstructions;
            }
            fields.push('timingReference');
          } else fields.push('recurrence');
        }
      }
      if (!schedule || schedule.calendarEvents?.length ||
          !(hadRecurrence || inheritsReference && hasPhaseRecurrence(schedule))) {
        if (fields.length) {
          clause.evidence.push({
            rule: 'hpsg.cx.regimen.shared-administration-method',
            spans: [{ start: edge.relation.range.start - (segments[index]?.start ?? 0),
              end: edge.relation.range.end - (segments[index]?.start ?? 0),
              text: source.slice(edge.relation.range.start, edge.relation.range.end) }]
          });
          applications.push({
            rule: 'regimen.sequence.whole-predecessor-phase',
            phase: edge.to, sources: [...prior], target: index, fields
          });
        }
        continue;
      }
      if (!states[index]?.relativePhaseStart && !schedule.boundsStart && !schedule.phaseStartReference &&
          schedule.treatmentStartOffsetDays === undefined && start) {
        schedule.boundsStart = start;
        fields.push('boundsStart');
        materializeAnchoredScheduleWindow(schedule);
      }
      if (!fields.length) continue;

      const scheduleEvidence = [...(schedule.evidence ?? [])];
      for (const donor of prior) {
        const donorClause = states[donor]?.primaryClause;
        const donorSegment = segments[donor];
        const recipientSegment = segments[index];
        if (!donorClause || !donorSegment || !recipientSegment) continue;
        appendPredecessorScheduleEvidence(
          scheduleEvidence,
          donorClause,
          donorSegment.start,
          recipientSegment.start
        );
      }
      appendEvidence(scheduleEvidence, {
        rule: 'regimen.sequence.whole-predecessor-phase',
        spans: [{
          start: edge.relation.range.start - recipientStart,
          end: edge.relation.range.end - recipientStart,
          text: source.slice(edge.relation.range.start, edge.relation.range.end)
        }],
        note: `Licensed by ${edge.relation.rule}; inherited ${fields.join(', ')} from the complete predecessor phase.`
      });
      schedule.evidence = scheduleEvidence;
      applications.push({
        rule: 'regimen.sequence.whole-predecessor-phase',
        phase: edge.to,
        sources: [...prior],
        target: index,
        fields
      });
    }
    return projectedPositions;
  }
}

/** Sequence belongs to the typed graph, before FHIR projection. */
export function regimenMemberSequences(graph: RegimenGraph): number[] {
  if (!graph.sequences.length) return [];
  const phaseSequence = graph.phases.map(() => 1);
  for (const edge of graph.sequences) {
    phaseSequence[edge.to] = Math.max(phaseSequence[edge.to], phaseSequence[edge.from] + 1);
  }
  const members: number[] = [];
  for (const phase of graph.phases) {
    for (const member of phase.members) members[member] = phaseSequence[phase.id];
  }
  return members;
}


/** Materialize an explicit ADD phase over its preceding typed regimen.
 * Source-only operation resolution runs before FHIR; ordinary parses return
 * their original arrays and unrelated parallel tracks are never inspected.
 * @param states Interpreted source clause states.
 * @param segments Source ranges corresponding to those states.
 * @param graph Source-licensed phase relations before wire projection.
 */
export function expandRegimenAdjustmentPhases(
  states: ParserState[], segments: HpsgSigSegment[], graph: RegimenGraph,
  graphOrigins?: Map<ParserState, number>, pending?: PendingPhaseReferences
): { states: ParserState[]; segments: HpsgSigSegment[]; graph: RegimenGraph } {
  const result = states.some(expandsPredecessor)
    ? expandSelectedAdjustments(states, segments, graph, graphOrigins, pending)
    : { states, segments, graph };
  // A local nominal with no distinct selected position cannot be discharged
  // by the clinic's ordinary default clock. Retain its evidence for review.
  for (const state of result.states) {
    const clause = state.primaryClause, target = clause.clinicalAdjuncts?.conditionTarget;
    if (!target?.localException) continue;
    delete target.localException;
    target.allocationUnresolved = true;
    // An unresolved timing constituent may already own the provisional cadence.
    if (clause.schedule) {
      clause.provisionalSchedule = clause.schedule;
      delete clause.schedule;
    }
    clause.patientInstruction ??= state.input;
    state.warnings.push('Unresolved medication-condition target: confirm which administration the instruction refers to.');
  }
  return result;
}

function expandSelectedAdjustments(
  states: ParserState[], segments: HpsgSigSegment[], graph: RegimenGraph,
  graphOrigins?: Map<ParserState, number>, pending?: PendingPhaseReferences
): { states: ParserState[]; segments: HpsgSigSegment[]; graph: RegimenGraph } {
  // The selected option carries the event, while its treatment weekdays
  // live on the schedule. A new calendar belongs to the replacement.
  const retainTreatmentDays = (target: CanonicalScheduleExpr, donor: ParserState): void => {
    const source = donor.primaryClause.schedule;
    const days = source?.dayOfWeek;
    if (days?.length && !hasCalendarSelection(target)) {
      target.dayOfWeek = [...days];
      if (source?.periodUnit === FhirPeriodUnit.Week && source.period !== undefined &&
          target.period === undefined && target.periodUnit === undefined && target.frequency === undefined) {
        target.period = source.period;
        target.periodUnit = source.periodUnit;
        const countPositions = (schedule: CanonicalScheduleExpr): number =>
          (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0) +
          (choiceAnchorCount(schedule.eventAlternatives) ?? (schedule.eventAlternatives?.length ? 1 : 0));
        const singlePosition = countPositions(target) === 1;
        const donorPositions = countPositions(source) || 1;
        target.frequency = singlePosition && donorPositions > 1 && source.frequency === days.length * donorPositions
          ? days.length : source.frequency ?? days.length;
      }
    }
  };

  // Reuse the existing selected-replacement copy owner. The caller supplies
  // the original choice identity and branch index; no branch is renumbered.
  const cloneProjectedReplacement = (
    current: ParserState, projection: NonNullable<ParserState["eventAlternativeProjection"]>
  ): ParserState => {
    const replacement = new ParserState(current.input, current.tokens, current.customSiteHints);
    Object.assign(replacement.primaryClause, cloneStructuredValue(current.primaryClause));
    replacement.clauses.push(...cloneStructuredValue(current.clauses.slice(1)));
    replacement.consumed = new Set(current.consumed);
    replacement.warnings = [...current.warnings];
    replacement.siteTokenIndices = new Set(current.siteTokenIndices);
    replacement.siteLookupRequest = cloneStructuredValue(current.siteLookupRequest);
    replacement.siteLookups = cloneStructuredValue(current.siteLookups);
    replacement.prnReasonLookupRequest = cloneStructuredValue(current.prnReasonLookupRequest);
    replacement.prnReasonLookupRequests = cloneStructuredValue(current.prnReasonLookupRequests);
    replacement.prnReasonLookups = cloneStructuredValue(current.prnReasonLookups);
    replacement.methodVerb = current.methodVerb;
    replacement.productFormKey = current.productFormKey;
    replacement.relativeAdministrationInterval = current.relativeAdministrationInterval;
    replacement.relativePhaseStart = current.relativePhaseStart;
    replacement.regimenChoiceSource = current.regimenChoiceSource;
    const days = current.primaryClause.regimenAdjustment === "replace-target"
      ? current.primaryClause.schedule?.dayOfWeek : undefined;
    replacement.eventAlternativeProjection = days?.length
      ? { ...projection, replacementDays: [...days] } : projection;
    replacement.primaryClause.sourceProjectionVerified = false;
    const origin = graphOrigins?.get(current);
    if (origin !== undefined) graphOrigins!.set(replacement, origin);
    return replacement;
  };
  const outputStates: ParserState[] = [];
  const outputSegments: HpsgSigSegment[] = [];
  const phases: RegimenPhase[] = [];
  for (const phase of graph.phases) {
    const members: number[] = [];
    let projectedReplacements: ParserState[] | undefined;
    const adjustments = phase.members.filter(index => states[index] && expandsPredecessor(states[index]));
    const preceding = graph.sequences.find(edge => edge.to === phase.id);
    const prior = preceding ? phases[preceding.from] : undefined;
    const target = adjustments.length ? states[adjustments[0]]?.primaryClause : undefined;
    if (target && prior) {
      const previous = prior.members.map(index => outputStates[index]);
      const sharedDose = previous[0]?.primaryClause.dose;
      const explicitDose = target.evidence.some(item => item.lexicalCategory === "dose" &&
        item.spans.some(span => span.start >= 0 && span.end <= target.rawText.length));
      if (!explicitDose && !target.clinicalQuantity) {
        const agreedDose = sharedDose && previous.every(state =>
          equalStructuredValues(state.primaryClause.dose, sharedDose));
        if (agreedDose) {
          target.dose = cloneInheritedValue(
            sharedDose,
            outputSegments[prior.members[0]]?.start ?? 0,
            segments[adjustments[0]]?.start ?? 0
          );
        } else {
          // An omitted amount has no unique antecedent. Keep the clinician's
          // source instruction editable rather than choose the last dose.
          delete target.dose;
          target.patientInstruction = target.patientInstruction ?? target.rawText;
        }
      }
      // A restricted clock or event nominal names an existing administration.
      // Dinner can select a before-dinner dose without changing its meal relation;
      // a unique typed antecedent, never a guessed clock-to-event mapping, is required.
      const replacedClock = target.regimenAdjustment === "replace-target" &&
        target.schedule?.timeOfDay?.length === 1
        ? target.schedule.timeOfDay[0] : undefined;
      const replacedClockValue = replacedClock ? normalizeClock(replacedClock) : undefined;
      const eventTarget = target.regimenAdjustment === "replace-target" &&
        target.schedule?.when?.length === 1 && !replacedClock ? target.schedule.when[0] : undefined;
      let replacedEvent: SequenceEventTiming | undefined;
      let replacedAlternativeDonor: ParserState | undefined;
      let replacedAlternativeEvents: Array<SequenceEventTiming | undefined> | undefined;
      let replacedProjectedEvents: Array<{ state: ParserState; event: SequenceEventTiming }> | undefined;
      const hasTargetOffset = target.schedule?.offset !== undefined ||
        target.schedule?.offsetMin !== undefined || target.schedule?.offsetMax !== undefined;
      const sameTargetOffset = (schedule: Pick<CanonicalScheduleExpr, "offset" | "offsetMin" | "offsetMax"> | undefined): boolean =>
        schedule !== undefined && schedule.offset === target.schedule?.offset &&
        schedule.offsetMin === target.schedule?.offsetMin && schedule.offsetMax === target.schedule?.offsetMax;
      let selectExistingOffset = false;
      const matchesReplacementOffset = (schedule: Pick<CanonicalScheduleExpr, "offset" | "offsetMin" | "offsetMax"> | undefined): boolean =>
        !selectExistingOffset || sameTargetOffset(schedule);
      if (eventTarget && target.schedule) {
        const eventFamily = DOSE_TARGET_EVENT_MEMBERS.get(eventTarget) ??
          [...DOSE_TARGET_EVENT_MEMBERS.values()].find(members => members.indexOf(eventTarget) >= 0) ?? [eventTarget];
        if (hasTargetOffset) {
          // An offset already present on the named event selects that existing
          // option. Otherwise it supplies the replacement's new timing; it must
          // not discard the predecessor doses that the instruction changes.
          const hasExactTargetEvent = previous.some(state => {
            const schedule = state.primaryClause.schedule;
            return (schedule?.when?.indexOf(eventTarget) ?? -1) >= 0 ||
              schedule?.eventAlternatives?.some(option => (option.when?.indexOf(eventTarget) ?? -1) >= 0) === true;
          });
          const existingTargetOffset = (schedule: Pick<CanonicalScheduleExpr, "when" | "offset" | "offsetMin" | "offsetMax"> | undefined): boolean =>
            sameTargetOffset(schedule) && schedule?.when?.some(event =>
              hasExactTargetEvent ? event === eventTarget : eventFamily.indexOf(event) >= 0) === true;
          selectExistingOffset = previous.some(state => {
            const schedule = state.primaryClause.schedule;
            return existingTargetOffset(schedule) || schedule?.eventAlternatives?.some(existingTargetOffset) === true;
          });
        }
        const matches: SequenceEventTiming[] = [];
        for (const state of previous) {
          const schedule = state.primaryClause.schedule;
          if (!matchesReplacementOffset(schedule)) continue;
          for (const event of schedule?.when ?? [])
            if (eventFamily.indexOf(event) >= 0) matches.push(event);
        }
        const exact = matches.indexOf(eventTarget) >= 0 ? eventTarget :
          matches.length === 1 ? matches[0] : undefined;
        if (exact) {
          replacedEvent = exact;
          target.schedule.when = [exact];
          const exactDonors = previous.filter(state => matchesReplacementOffset(state.primaryClause.schedule) &&
            (state.primaryClause.schedule?.when?.indexOf(exact) ?? -1) >= 0);
          const source = exactDonors[0]?.eventAlternativeProjection?.source;
          if (source && exactDonors.every((state, index) =>
              state.eventAlternativeProjection?.source === source &&
              state.eventAlternativeProjection.alternativeIndex !== undefined &&
              exactDonors.findIndex(other => other.eventAlternativeProjection?.alternativeIndex ===
                state.eventAlternativeProjection!.alternativeIndex) === index)) {
            // A second exact adjustment still selects the already projected
            // daughters of one authored choice, with their original indices.
            replacedProjectedEvents = exactDonors.map(state => ({ state, event: exact }));
          } else {
            const donor = exactDonors[0]?.primaryClause.schedule;
            if (donor && target.schedule.offset === undefined &&
                target.schedule.offsetMin === undefined && target.schedule.offsetMax === undefined)
              for (const field of ["offset", "offsetMin", "offsetMax"] as const)
                if (donor[field] !== undefined) target.schedule[field] = donor[field];
          }
        } else {
          // A restricted nominal can identify one member in every option of
          // the same authored choice. Preserve each option's relation/offset
          // and its source identity rather than choosing one branch.
          const candidates: Array<{ state: ParserState; events: Array<SequenceEventTiming | undefined> }> = [];
          for (const state of previous) {
            const alternatives = state.primaryClause.schedule?.eventAlternatives;
            if (!alternatives?.length) continue;
            const hasExact = alternatives.some(option => matchesReplacementOffset(option) &&
              (option.when ?? []).indexOf(eventTarget) >= 0);
            const selected = alternatives.map(option => matchesReplacementOffset(option)
              ? (option.when ?? []).filter(event =>
                hasExact ? event === eventTarget : eventFamily.indexOf(event) >= 0)
              : []);
            if (selected.some(events => events.length === 1) && selected.every(events => events.length <= 1))
              candidates.push({ state, events: selected.map(events => events[0]) });
          }
          if (candidates.length === 1) {
            const selected = candidates[0];
            retainTreatmentDays(target.schedule, selected.state);
            replacedAlternativeDonor = selected.state;
            replacedAlternativeEvents = selected.events;
            const alternatives = selected.state.primaryClause.schedule!.eventAlternatives!;
            const source = selected.state.eventAlternativeSource ?? alternatives[0];
            // Keep the same branch indices as an independently projected clock
            // so a subsequent timing reference can reassemble the whole day.
            if (!selected.state.primaryClause.schedule!.timeOfDay?.length &&
                selected.events.every(event => event !== undefined)) {
              target.schedule.eventAlternatives = alternatives.map((option, index) => {
                // An old finite option count belongs to the preceding phase.
                const { count: _count, ...continued } = option;
                const replacement = { ...continued, when: [selected.events[index]!] };
                if (hasTargetOffset) {
                  delete replacement.offset;
                  delete replacement.offsetMin;
                  delete replacement.offsetMax;
                }
                for (const field of ["offset", "offsetMin", "offsetMax"] as const)
                  if (target.schedule![field] !== undefined) replacement[field] = target.schedule![field];
                return replacement;
              });
              delete target.schedule.when;
              states[adjustments[0]].eventAlternativeSource = source;
            } else {
              // A named relation may select only some branches of the authored
              // choice. Copy only those replacements, keeping their original
              // branch indices while the continuation retains every other event.
              projectedReplacements = [];
              for (let alternativeIndex = 0; alternativeIndex < alternatives.length; alternativeIndex++) {
                const event = selected.events[alternativeIndex];
                if (event === undefined) continue;
                const replacement = cloneProjectedReplacement(states[adjustments[0]], {
                  source, alternativeIndex, alternativeCount: alternatives.length,
                  sourceDays: selected.state.primaryClause.schedule!.dayOfWeek
                });
                const schedule = replacement.primaryClause.schedule!;
                const { count: _count, ...continued } = alternatives[alternativeIndex];
                Object.assign(schedule, continued, { when: [event] });
                if (hasTargetOffset) {
                  delete schedule.offset;
                  delete schedule.offsetMin;
                  delete schedule.offsetMax;
                  for (const field of ["offset", "offsetMin", "offsetMax"] as const)
                    if (target.schedule[field] !== undefined) schedule[field] = target.schedule[field];
                }
                // The nested event choice stays inside the donor's own branch.
                replacement.regimenChoiceSource = selected.state.regimenChoiceSource ??
                  outputSegments[prior.members[previous.indexOf(selected.state)]].start;
                projectedReplacements.push(replacement);
              }
            }
          } else if (!candidates.length && !previous.some(state =>
              state.primaryClause.schedule?.eventAlternatives?.some(option => matchesReplacementOffset(option) &&
                option.when?.some(event => eventFamily.indexOf(event) >= 0)))) {
            // An earlier restricted adjustment may already have projected this
            // choice. Its selected source and branch indices still identify the
            // named positions; equal event labels alone do not establish a group.
            const projected: Array<{ state: ParserState; event: SequenceEventTiming }> = [];
            for (const state of previous) {
              if (state.eventAlternativeProjection?.alternativeIndex === undefined ||
                  !matchesReplacementOffset(state.primaryClause.schedule)) continue;
              const events = (state.primaryClause.schedule?.when ?? []).filter(event => eventFamily.indexOf(event) >= 0);
              if (events.length === 1) projected.push({ state, event: events[0] });
            }
            const source = projected[0]?.state.eventAlternativeProjection?.source;
            if (source && projected.length === matches.length && projected.every((selected, index) =>
                selected.state.eventAlternativeProjection!.source === source &&
                projected.findIndex(other => other.state.eventAlternativeProjection!.alternativeIndex ===
                  selected.state.eventAlternativeProjection!.alternativeIndex) === index)) {
              replacedProjectedEvents = projected;
            }
          }
        }
        if (replacedProjectedEvents) {
          const current = states[adjustments[0]];
          projectedReplacements = replacedProjectedEvents.map(selected => {
            const replacement = cloneProjectedReplacement(current, selected.state.eventAlternativeProjection!);
            const schedule = replacement.primaryClause.schedule!;
            retainTreatmentDays(schedule, selected.state);
            schedule.when = [selected.event];
            const donor = selected.state.primaryClause.schedule!;
            replacement.regimenChoiceSource = selected.state.regimenChoiceSource ??
              outputSegments[prior.members[previous.indexOf(selected.state)]].start;
            if (schedule.frequency === undefined && schedule.frequencyMax === undefined && schedule.period === undefined &&
                schedule.periodMax === undefined && schedule.periodUnit === undefined && donor.period === 1 && donor.periodUnit === "d" &&
                donor.frequency === donor.when?.length && donor.frequency && !donor.frequencyMax && !donor.periodMax)
              Object.assign(schedule, { frequency: 1, period: 1, periodUnit: donor.periodUnit });
            if (schedule.offset === undefined && schedule.offsetMin === undefined && schedule.offsetMax === undefined)
              for (const field of ["offset", "offsetMin", "offsetMax"] as const)
                if (selected.state.primaryClause.schedule?.[field] !== undefined)
                  schedule[field] = selected.state.primaryClause.schedule[field];
            return replacement;
          });
        }
      }
      // ADD continues every predecessor administration even when its new dose
      // has no unique antecedent. REPLACE may partition only a matched target.
      const continuesPredecessor = target.regimenAdjustment === "add" ||
        Boolean(replacedEvent) || Boolean(replacedAlternativeDonor) || Boolean(replacedProjectedEvents) ||
        Boolean(replacedClockValue && previous.some(state =>
          state.primaryClause.schedule?.timeOfDay?.some(clock => normalizeClock(clock) === replacedClockValue)));
      if (continuesPredecessor) {
        if (replacedClockValue || replacedEvent) {
          const donors = previous.filter(state => replacedClockValue
            ? state.primaryClause.schedule?.timeOfDay?.some(clock => normalizeClock(clock) === replacedClockValue)
            : matchesReplacementOffset(state.primaryClause.schedule) &&
              (state.primaryClause.schedule?.when?.indexOf(replacedEvent!) ?? -1) >= 0);
          if (donors.length === 1) {
            const donor = donors[0], alternatives = donor.primaryClause.schedule?.eventAlternatives;
            if (target.schedule) retainTreatmentDays(target.schedule, donor);
            // A replacement keeps the selected donor's authored branch. Its new
            // source segment cannot itself establish membership in that choice.
            states[adjustments[0]].regimenChoiceSource = donor.regimenChoiceSource ??
              outputSegments[prior.members[previous.indexOf(donor)]].start;
            // The uniquely named clock or event is concurrent with this
            // actual choice. Its replacement keeps the unindexed role.
            const projection = alternatives?.length ? {
              source: donor.eventAlternativeSource ?? alternatives[0], alternativeCount: alternatives.length,
              sourceDays: donor.primaryClause.schedule?.dayOfWeek
            } : donor.eventAlternativeProjection?.alternativeIndex === undefined
              ? donor.eventAlternativeProjection : undefined;
            if (projection) states[adjustments[0]].eventAlternativeProjection = target.schedule?.dayOfWeek?.length
              ? { ...projection, replacementDays: [...target.schedule.dayOfWeek] } : projection;
          }
        }
        for (const donorIndex of prior.members) {
          const donor = outputStates[donorIndex];
          const removedEvent = (matchesReplacementOffset(donor.primaryClause.schedule) ? replacedEvent : undefined) ??
            replacedProjectedEvents?.find(selected => selected.state === donor)?.event;
          const alternatives = donor.primaryClause.schedule?.eventAlternatives;
          const alternativeSource = donor.eventAlternativeSource ?? alternatives?.[0];
          const events = donor === replacedAlternativeDonor ? replacedAlternativeEvents : undefined;
          // Partition the complete daily positions before removing an
          // independent event, just as for a clock or a selected meal.
          const continuedOptions = alternatives && target.schedule &&
              (events || removedEvent && donor.primaryClause.schedule?.when?.some(event => event === removedEvent) ||
                replacedClockValue && donor.primaryClause.schedule?.timeOfDay?.some(
                clock => normalizeClock(clock) === replacedClockValue))
            ? eventAlternativeScheduleProjections(donor.primaryClause.schedule!,
                `event-count:${donorIndex + 1}`, selectedAdministrationTargetIndex(donor.primaryClause),
                { target: target.schedule, events, projected: projectedReplacements },
                donor.primaryClause.prn?.enabled === true)
            : undefined;
          for (const projection of continuedOptions ?? [undefined]) {
            // Empty options contribute no unaffected administration; surviving
            // daughters retain the original alternative index, including gaps.
            if (projection && !projection.schedule.when?.length && !projection.schedule.timeOfDay?.length) continue;
            const clone = new ParserState(donor.input, donor.tokens, donor.customSiteHints);
            Object.assign(clone.primaryClause, cloneStructuredValue(projection
              ? { ...donor.primaryClause, schedule: projection.schedule }
              : donor.primaryClause));
            clone.consumed = new Set(donor.consumed);
            clone.methodVerb = donor.methodVerb;
            clone.productFormKey = donor.productFormKey;
            clone.eventAlternativeSource = donor.eventAlternativeSource;
            clone.regimenChoiceSource = donor.regimenChoiceSource;
            clone.eventAlternativeProjection = donor.eventAlternativeProjection;
            // The new phase owns its allowance, while the original source
            // daughter still identifies the same choice across both phases.
            if (!projection && alternatives && clone.primaryClause.schedule) {
              clone.primaryClause.schedule.eventAlternatives = alternatives.map(({ count: _count, ...option }) => option);
              clone.eventAlternativeSource = alternativeSource;
            }
            if (projection) {
              clone.primaryClause.sourceProjectionVerified = false;
              clone.eventAlternativeProjection = { source: alternativeSource!,
                alternativeIndex: projection.alternativeIndex, alternativeCount: alternatives!.length,
                sourceDays: donor.primaryClause.schedule!.dayOfWeek };
            }
            clone.relativePhaseStart = states[adjustments[0]]?.relativePhaseStart;
            clone.warnings = [...donor.warnings];
            delete clone.primaryClause.regimenAdjustment;
            setContinuationBoundaries(clone.primaryClause, target, segments[adjustments[0]]?.start ?? 0,
              outputSegments[donorIndex]?.start ?? 0);
            const schedule = clone.primaryClause.schedule;
            if (schedule && replacedClock && target.regimenAdjustment === "replace-target") {
              const oldClocks = schedule.timeOfDay ?? [];
              const remaining = oldClocks.filter(clock => normalizeClock(clock) !== replacedClockValue);
              if (remaining.length !== oldClocks.length) {
                if (!remaining.length && !schedule.when?.length && !schedule.eventAlternatives?.length) continue;
                schedule.timeOfDay = remaining;
                const events = schedule.when?.length ?? 0;
                if (!schedule.eventAlternatives?.length && schedule.frequency === oldClocks.length + events &&
                    schedule.frequencyMax === undefined && schedule.periodMax === undefined &&
                    (schedule.periodUnit === 'd' && schedule.period === 1 ||
                      schedule.periodUnit === 'wk' && schedule.dayOfWeek?.length === 1)) {
                  schedule.frequency = remaining.length + events;
                  // The surviving partition has its own cadence; the donor's
                  // coded frequency no longer describes this administration.
                  delete schedule.timingCode;
                }
              }
            }
            if (schedule && removedEvent && target.regimenAdjustment === "replace-target") {
              const oldEvents = schedule.when ?? [];
              if (oldEvents.indexOf(removedEvent) >= 0) {
                const remaining = oldEvents.filter(event => event !== removedEvent);
                if (!remaining.length && !schedule.timeOfDay?.length && !schedule.eventAlternatives?.length) continue;
                schedule.when = remaining;
                if (!remaining.length && !schedule.eventAlternatives?.length) {
                  // With no event left, the offset has nothing to measure from.
                  delete schedule.offset;
                  delete schedule.offsetMin;
                  delete schedule.offsetMax;
                }
                const clocks = schedule.timeOfDay?.length ?? 0;
                if (!schedule.eventAlternatives?.length && schedule.frequency === oldEvents.length + clocks &&
                    schedule.frequencyMax === undefined && schedule.periodMax === undefined &&
                    schedule.period === 1 && schedule.periodUnit === 'd') {
                  schedule.frequency = remaining.length + clocks;
                  // The surviving partition has its own cadence; the donor's
                  // coded frequency no longer describes this administration.
                  delete schedule.timingCode;
                }
              }
            }
            if (schedule) {
              // A continuation keeps recurrence, not the preceding phase's
              // finite count. Shared administration identity remains unchanged.
              delete schedule.count;
              delete schedule.countMax;
              if (schedule.sharedCount) {
                delete schedule.sharedCount.count;
                delete schedule.sharedCount.countMax;
              }
              // The new phase keeps prior recurrence but owns its complete
              // course window, including open ranges and endpoint qualifiers.
              Object.assign(schedule, {
                duration: target.schedule?.duration,
                durationMax: target.schedule?.durationMax,
                durationUnit: target.schedule?.durationUnit,
                durationMaxUnit: target.schedule?.durationMaxUnit,
                durationComparator: target.schedule?.durationComparator,
                durationMaxComparator: target.schedule?.durationMaxComparator,
                durationIsRange: target.schedule?.durationIsRange,
              });
              delete schedule.boundsStart; delete schedule.boundsEnd; delete schedule.calendarEvents;
              // Cloned continuation daughters take the explicit onset of THIS
              // phase, not the donor's old onset. Step.start is executable
              // only when all new phase members agree on that source feature.
              delete schedule.treatmentStartOffsetDays;
              delete schedule.phaseStartReference;
              if (target.schedule?.treatmentStartOffsetDays !== undefined) {
                schedule.treatmentStartOffsetDays = target.schedule.treatmentStartOffsetDays;
              }
              if (target.schedule?.phaseStartReference)
                schedule.phaseStartReference = target.schedule.phaseStartReference;
              if (target.schedule?.boundsStart) schedule.boundsStart = target.schedule.boundsStart;
              if (target.schedule?.boundsEnd) schedule.boundsEnd = target.schedule.boundsEnd;
            }
            clone.primaryClause.evidence.push({
              rule: target.regimenAdjustment === "replace-target"
                ? "hpsg.regimen.targeted-replacement-continuation"
                : "hpsg.regimen.explicit-addition-continuation",
              spans: [],
              note: target.regimenAdjustment === "replace-target"
                ? "The typed restricted adjustment retains this unaffected predecessor administration."
                : "The typed ADD operation continues this preceding administration in the new phase."
            });
            members.push(outputStates.length);
            // The diagnostic graph can come from an earlier coordinated
            // preparation even though the clock belongs to this donor.
            const origin = graphOrigins?.get(donor);
            if (origin !== undefined) graphOrigins!.set(clone, origin);
            outputStates.push(clone); outputSegments.push(outputSegments[donorIndex]);
          }
        }
      }
    }
    for (const index of phase.members) {
      for (const member of index === adjustments[0] && projectedReplacements ? projectedReplacements : [states[index]]) {
        members.push(outputStates.length);
        outputStates.push(member); outputSegments.push(segments[index]);
      }
    }
    if (pending?.size && prior) for (const index of members.slice()) {
      const current = outputStates[index];
      const localCalendar = hasCalendarSelection(current.primaryClause.schedule);
      const positions = pending.get(current)?.(outputStates, outputSegments, prior.members, index);
      if (!positions) continue;
      // Reuse the branch identity and current event anchors only. Dose, duration,
      // weekdays, finite allowance and all other instructions belong to this phase.
      const schedule = current.primaryClause.schedule!;
      const retained = current.primaryClause.clinicalAdjuncts?.conditionTarget?.localException
        ? remainingDosePositions(current.primaryClause, positions.map(member => outputStates[member])) : undefined;
      let first: CanonicalScheduleExpr | undefined;
      for (const [ordinal, member] of positions.entries()) {
        const donor = outputStates[member], anchor = retained ? retained[ordinal] : donor.primaryClause.schedule;
        if (!anchor) continue;
        const daughter = cloneProjectedReplacement(current, {
          ...donor.eventAlternativeProjection!, sourceDays: schedule.dayOfWeek,
          ...(localCalendar ? { replacementDays: undefined } : {})
        });
        const local = daughter.primaryClause.schedule!;
        delete local.eventAlternatives;
        local.when = anchor.when && [...anchor.when];
        local.timeOfDay = anchor.timeOfDay && [...anchor.timeOfDay];
        local.offset = anchor.offset;
        local.offsetMin = anchor.offsetMin;
        local.offsetMax = anchor.offsetMax;
        if (!localCalendar) {
          const projection = donor.eventAlternativeProjection!;
          const days = projection.replacementDays ?? projection.sourceDays;
          local.dayOfWeek = days && [...days];
        }
        if (!current.primaryClause.prn?.enabled && local.frequency !== undefined &&
            local.period === 1 && local.periodUnit === FhirPeriodUnit.Day) {
          local.frequency = (local.when?.length ?? 0) + (local.timeOfDay?.length ?? 0);
          if (local.frequencyMax !== undefined) local.frequencyMax = local.frequency;
          if (local.frequency !== schedule.frequency) delete local.timingCode;
        }
        if (local.periodUnit === FhirPeriodUnit.Week && local.dayOfWeek?.length &&
            local.frequencyMax === undefined && !current.primaryClause.prn?.enabled &&
            (local.frequency !== undefined || local.period! > 1)) {
          const slots = (local.when?.length ?? 0) + (local.timeOfDay?.length ?? 0);
          if (local.frequency !== undefined || slots * local.dayOfWeek.length > 1) {
            local.frequency = slots * local.dayOfWeek.length;
            delete local.timingCode;
          }
        }
        if (!first) {
          outputStates[index] = daughter;
          first = local;
        } else {
          sharePartitionedAdministrationAllowance(first, local,
            "event-count:" + (index + 1), selectedAdministrationTargetIndex(current.primaryClause),
            current.primaryClause.prn?.enabled === true);
          members.push(outputStates.length);
          outputStates.push(daughter);
          outputSegments.push(outputSegments[index]);
        }
      }
    }
    phases.push({ ...phase, members });
  }
  return { states: outputStates, segments: outputSegments, graph: { ...graph, phases } };
}
