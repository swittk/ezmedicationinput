import { equalStructuredValues, cloneStructuredValue } from '../stable-structure';
import { primaryRoundLimits } from '../canonical/course';
import { normalizeClock } from '../execution/calendar';
import { bilateralBodySiteTargets, bodySiteSelectionIncludes } from '../body-site-target';
import { convertQuantityValue, sameConvertedQuantityValue } from '../utils/units';
import { getDoseUnitKind } from '../unit-lexicon';
import { withMedicationSourceI18n } from '../locale-detection';
import { medicationConditionLexicalFeatures } from '../medication-condition';
import {
  selectHpsgCoordinationScopeConstruction,
  selectHpsgCalendarClockEllipsisConstruction,
  selectHpsgTimingAnchorCoordinationConstruction
} from '../hpsg/constructions';
import { grammaticalTrailingInstructionScope, hasAdministrationAdjunct } from './grammar';
import { findUnparsedTokenGroups } from '../parser';
import { buildInstructionCoverage, instructionSourceRange, isMedicationAdministrationAdvice } from '../instruction-graph';
import { argumentEventTiming } from '../instruction-graph-ownership';
import { relationHasGrammarFeature } from '../relation-terminology';
import { ParserState } from '../parser-state';
import { hasEventScheduleAnchor, hasRecurringSchedule, administrationTargetProjections, unexpandedAdministrationTargets, projectAdministrationTargetClauses, selectedAdministrationTargetIndex } from '../hpsg/projection';
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, FhirDayOfWeek, FhirPeriodUnit } from '../types';
import { inferDailyOccurrenceCount, isSingleDailyClockAnchor, isSpecificMealTimingEvent } from '../timing-summary';
import { ACTION_DISCOURSE_CONNECTORS, clockHourInRange, MEAL_TIMING_BY_RELATION, positionQualifiesClock } from '../hpsg/lexical-classes';
import { resolveEventTimingExpression } from '../event-timing-expression';
import { EVENT_TIMING_TOKENS } from '../maps';
import { ordinalWeekStageHeaderAt } from '../hpsg/rules/timing-rules';
import { cloneExtensions, cloneI18nRecord, clonePrimitiveElement } from '../fhir-translations';
import type {
  AdviceArgument,
  AdviceFrame,
  CanonicalAdditionalInstructionExpr,
  CanonicalEvidence,
  CanonicalInstructionCondition,
  CanonicalInstructionGraph,
  CanonicalLexicalCategory,
  CanonicalMethodExpr,
  CanonicalPrnExpr,
  CanonicalScheduleExpr,
  CanonicalScheduleSemanticField,
  CanonicalSigClause,
  CanonicalSourceSpan,
  MedicationCondition,
  ParseOptions
} from '../types';
import type { HpsgSigSegment } from '../hpsg/segmenter';
import { shiftCanonicalSigClauses } from '../ir';
import type { BoundaryPlan, BoundaryRelation, CoordinationScopeFacts } from '../hpsg/signature';

/**
 * A bare event complement of a LICENSED event-timing-ellipsis construction
 * inherits the omitted preposition/offset from its governing left event.
 *
 * This unifies typed event features, not surface words. A right constituent
 * with its own relation or offset is already complete and must remain intact:
 * "15 minutes BEFORE breakfast OR immediately AFTER dinner" must not acquire
 * the left offset or BEFORE relation.
 */
function inheritEllipticEventAnchor(
  donor: CanonicalScheduleExpr | undefined,
  recipient: CanonicalScheduleExpr | undefined,
  donorTokens: ParserState["tokens"],
  recipientTokens: ParserState["tokens"]
): ScheduleSemanticField[] {
  if (!donor || !recipient || donor.when?.length !== 1 || recipient.when?.length !== 1) {
    return [];
  }
  // Direct eventTiming is the open-class noun daughter; eventPhrase, relative
  // offset, and event preposition signs are explicitly bound and never inherit.
  const directlyNamedEventRules = new Set([
    'hpsg.lex.schedule.eventTiming',
    'hpsg.lex.schedule.eventPhrase.fixed'
  ]);
  const bareEvent = recipient.evidence?.some(item =>
    directlyNamedEventRules.has(item.rule) &&
    item.scheduleFields?.indexOf('when') !== -1
  ) && !recipient.evidence?.some(item =>
    !directlyNamedEventRules.has(item.rule) &&
    item.scheduleFields?.indexOf('when') !== -1
  );
  if (!bareEvent) return [];
  const left = donor.when[0];
  const bare = recipient.when[0];
  for (const [relation, eventMap] of MEAL_TIMING_BY_RELATION) {
    if (relation === 'with') continue;
    let donorBase: typeof bare | undefined;
    for (const [sourceEvent, targetEvent] of eventMap) {
      if (targetEvent === left) {
        donorBase = sourceEvent;
        break;
      }
    }
    if (donorBase === undefined) continue;
    let mapped = eventMap.get(bare);
    if (!mapped) {
      // The right daughter may be a bare daypart in an omitted shared
      // nominal head, e.g. Thai meal-[morning OR evening]. Reuse the exact
      // open-class EVENT EXPRESSION lexicon already used by HPSG, not a
      // language/surface-specific evening-to-dinner conversion.
      const donorWords = donorTokens.map(token => token.canonical ?? token.lower);
      for (let index = 0; index < donorWords.length; index += 1) {
        const governingEvent = resolveEventTimingExpression(donorWords, index);
        if (!governingEvent || governingEvent.length < 2 ||
            governingEvent.timing !== donorBase) continue;
        const sharedHead = donorWords.slice(index, index + governingEvent.length - 1);
        for (const token of recipientTokens) {
          const word = token.canonical ?? token.lower;
          if (EVENT_TIMING_TOKENS[word] !== bare) continue;
          const composite = resolveEventTimingExpression([...sharedHead, word]);
          if (composite?.length !== sharedHead.length + 1) continue;
          const candidate = eventMap.get(composite.timing);
          if (!candidate) continue;
          mapped = candidate;
          break;
        }
        if (mapped) break;
      }
    }
    if (!mapped || mapped === bare) continue;
    recipient.when = [mapped];
    const inherited: ScheduleSemanticField[] = ['when'];
    if (recipient.offset === undefined &&
        recipient.offsetMin === undefined && recipient.offsetMax === undefined) {
      for (const field of ['offset', 'offsetMin', 'offsetMax'] as const) {
        const value = donor[field];
        if (value === undefined) continue;
        recipient[field] = value;
        inherited.push(field);
      }
    }
    return inherited;
  }
  return [];
}

/** The target already matched exactly one position. A dose change can
 * inherit that share only if it did not state its own recurrence. */
function inheritReplacementShare(
  target: CanonicalScheduleExpr, clock: boolean, remainingShare?: number, donor?: CanonicalScheduleExpr
): void {
  if (SCHEDULE_FEATURE_GROUPS.recurrence.some(field =>
        !(clock && field === 'timeOfDay') && hasSemanticValue(target[field])) ||
      target.calendarEvents?.length || target.cycleDayConstraint || target.repeatCycle ||
      target.timingReference || target.activityTiming?.length) return;
  const weeklyDays = donor?.periodUnit === FhirPeriodUnit.Week ? dailyShareDays(donor) : undefined;
  target.frequency = weeklyDays ?? 1;
  target.period = weeklyDays ? donor!.period! : 1;
  target.periodUnit = weeklyDays ? donor!.periodUnit! : FhirPeriodUnit.Day;
  // A whole vacated option transfers its timing-code mask to the replacement.
  if (remainingShare === 0) target.timingCode = undefined;
}

/** Lower the selected event options without transferring their offsets to
 * independently authored clocks or events. The source alternatives stay immutable.
 * Only a restricted adjustment supplies fresh replacement targets. */
export function eventAlternativeScheduleProjections(
  schedule: CanonicalScheduleExpr, allowanceSourceId: string, targetIndex?: number,
  replacement?: {
    target: CanonicalScheduleExpr;
    events?: readonly (NonNullable<CanonicalScheduleExpr['when']>[number] | undefined)[];
    projected?: readonly ParserState[];
  }, asNeeded = false
): Array<{ schedule: CanonicalScheduleExpr; alternativeIndex?: number }> | undefined {
  const alternatives = schedule.eventAlternatives;
  if (!alternatives?.length) return undefined;
  const base = { ...schedule, eventAlternatives: undefined };
  const projections: Array<{ schedule: CanonicalScheduleExpr; alternativeIndex?: number }> = [];
  const independent = Boolean(base.when?.length || base.timeOfDay?.length);
  if (independent) projections.push({ schedule: base });
  for (let alternativeIndex = 0; alternativeIndex < alternatives.length; alternativeIndex++) {
    const selected = { ...base, when: undefined, timeOfDay: undefined,
      offset: undefined, offsetMin: undefined, offsetMax: undefined,
      sharedCount: alternatives[alternativeIndex].count === undefined ? base.sharedCount : undefined,
      ...alternatives[alternativeIndex] };
    // Concurrent positions and a selected option partition one administration;
    // they do not each acquire its complete finite allowance or ceiling.
    // A selected option may already own its finite NEXT-position count.
    // Independently located positions keep their own counts in that case.
    if (independent && alternatives[alternativeIndex].count === undefined)
      sharePartitionedAdministrationAllowance(base, selected, allowanceSourceId, targetIndex, asNeeded);
    projections.push({ schedule: selected, alternativeIndex });
  }
  // Prove the daily partition while all original positions are still present.
  // Empty or shortened continuations alone cannot establish the old total.
  const alternativeStart = independent ? 1 : 0;
  const shares = !asNeeded && (independent || replacement?.events)
    ? partitionCoordinatedDailyMealCadence(schedule, projections.map(item => item.schedule), alternativeStart)
    : undefined;
  if (replacement) {
    if (replacement.events) {
      for (const { schedule: selected, alternativeIndex } of projections) {
        if (alternativeIndex === undefined) continue;
        const event = replacement.events[alternativeIndex];
        if (event === undefined) continue;
        selected.when = selected.when?.filter(value => value !== event);
        if (shares) shares[alternativeIndex + alternativeStart] = selected.when?.length ?? 0;
      }
    } else if (!shares) {
      // Independent positions retain the unprojected schedule when no
      // fixed daily partition exists, including count-only alternatives.
      return undefined;
    }
    if (shares) {
      if (replacement.projected) {
        for (const state of replacement.projected) {
          const target = state.primaryClause.schedule;
          const index = state.eventAlternativeProjection?.alternativeIndex;
          if (target) inheritReplacementShare(target, false, index === undefined ? undefined : shares[index + alternativeStart], schedule);
        }
      } else inheritReplacementShare(replacement.target, !replacement.events && !!replacement.target.timeOfDay?.length, undefined, schedule);
    }
  }
  if (shares) for (let index = 0; index < projections.length; index++) {
    // Empty options retain their original index until the caller drops them.
    if (shares[index] === 0) continue;
    const selected = projections[index].schedule;
    // A weekly recurrence keeps its interval; only its position count divides.
    selected.frequency = shares[index] * (dailyShareDays(schedule) ?? 1);
    // An explicit undefined overrides the source code during clause lowering.
    selected.timingCode = undefined;
  }
  return projections;
}

export interface CoordinatedClauseState {
  state: ParserState;
  start: number;
  end: number;
}

export interface CoordinationScopeApplication {
  rule: string;
  from: number;
  to: number;
  fields: string[];
  /** Original BoundaryPlan members selected by the fronted-condition owner. */
  frontedCondition?: { origin: number; member: number };
}

function hasEvidence(clause: CanonicalSigClause, category: CanonicalLexicalCategory): boolean {
  return clause.evidence.some(item => item.lexicalCategory === category);
}

function hasCadence(schedule: CanonicalScheduleExpr | undefined): boolean {
  return Boolean(schedule && (
    schedule.timingCode ||
    schedule.frequency !== undefined ||
    schedule.frequencyMax !== undefined ||
    schedule.period !== undefined ||
    schedule.periodMax !== undefined ||
    schedule.dayOfWeek?.length ||
    hasEventScheduleAnchor(schedule)
  ));
}

type ScheduleSemanticField = CanonicalScheduleSemanticField;
type ScheduleFeatureGroup = keyof typeof SCHEDULE_FEATURE_GROUPS;

/**
 * Schedule semantics move through coordination in dependency-closed groups.
 * In particular, an event anchor never loses its offset and a recurrence
 * never loses its total/per-period occurrence limit. The compile-time
 * coverage assertion makes a newly added canonical field fail here instead
 * of being silently omitted by a hand-maintained cadence copier.
 */
const SCHEDULE_FEATURE_GROUPS = {
  recurrence: [
    'timingCode', 'timingText', 'count', 'countMax', 'sharedCount', 'frequency', 'frequencyWithinDay', 'frequencyMax',
    'period', 'periodMax', 'periodUnit', 'dayOfWeek', 'dayOfMonth', 'timeOfDay',
    'occurrenceCap', 'maxDosePerPeriod', 'maxDosePerAdministration', 'eventWindow', 'clockWindow', 'weekdayOrdinal'
  ],
  eventAnchor: ['when', 'offset', 'offsetMin', 'offsetMax', 'activityTiming', 'eventAlternatives'],
  courseBounds: ['duration', 'durationMax', 'durationIsRange', 'durationUnit', 'durationMaxUnit', 'durationUnitLabel', 'durationMaxUnitLabel', 'durationComparator', 'durationMaxComparator', 'boundsStart', 'boundsEnd'],
  administrationDuration: [
    'administrationDuration', 'administrationDurationMax', 'administrationDurationUnit', 'administrationDurationComparator', 'administrationDurationRange'
  ],
  calendarEvents: ['calendarEvents', 'cycleDayConstraint'],
  // A derived per-administration dependency is not a lexical trailing cadence.
  administrationDependency: ['administrationOffsetMinutes'],
  // A source anaphor is a typed request to the regimen donor, not an
  // executable inherited recurrence. Resolve before lowering to FHIR.
  sourceTimingReference: ['timingReference'],
  sourcePhaseStart: ['treatmentStartOffsetDays', 'phaseStartReference'],
  regimenCycle: ['repeatCycle', 'repeatCount']
} as const satisfies Record<string, readonly ScheduleSemanticField[]>;

// The feature inventory is static; don't allocate its keys for every scope probe.
const SCHEDULE_GROUP_NAMES = Object.keys(SCHEDULE_FEATURE_GROUPS) as ScheduleFeatureGroup[];
// An event partition owns its local position even when that position and a
// neighbor's anchor occupy different schedule feature groups.
const PARTITION_ANCHOR_FIELDS: readonly ScheduleSemanticField[] = [
  'timingCode', 'timingText', 'timeOfDay', 'clockWindow', 'eventWindow',
  'when', 'offset', 'offsetMin', 'offsetMax', 'activityTiming', 'eventAlternatives'
];
const ADMINISTRATION_ALLOWANCE_FIELDS: readonly ScheduleSemanticField[] = [
  'count', 'countMax', 'sharedCount', 'occurrenceCap', 'maxDosePerPeriod', 'maxDosePerAdministration'
];

type GroupedScheduleField = (typeof SCHEDULE_FEATURE_GROUPS)[ScheduleFeatureGroup][number];
const scheduleFeatureCoverage: Exclude<ScheduleSemanticField, GroupedScheduleField> extends never
  ? true : never = true;
void scheduleFeatureCoverage;

const COORDINATED_ANCHOR_FIELDS = ['when', 'timeOfDay'] as const;
const COORDINATED_ANCHOR_CONTEXT_FIELDS = [
  'duration', 'durationMax', 'durationIsRange', 'durationUnit', 'durationMaxUnit', 'durationUnitLabel', 'durationMaxUnitLabel', 'durationComparator', 'durationMaxComparator', 'boundsStart', 'boundsEnd',
  'administrationDuration', 'administrationDurationMax', 'administrationDurationUnit', 'administrationDurationComparator', 'administrationDurationRange',
  'dayOfWeek', 'dayOfMonth', 'weekdayOrdinal', 'calendarEvents', 'cycleDayConstraint'
] as const satisfies readonly ScheduleSemanticField[];
const NON_ANCHOR_SCHEDULE_FIELDS = [
  'timingCode', 'timingText', 'count', 'countMax', 'sharedCount', 'frequency', 'frequencyWithinDay', 'frequencyMax',
  'period', 'periodMax', 'periodUnit', 'offset', 'offsetMin', 'offsetMax',
  'activityTiming', 'eventAlternatives', 'eventWindow', 'clockWindow', 'occurrenceCap', 'maxDosePerPeriod', 'maxDosePerAdministration', 'administrationOffsetMinutes',
  'timingReference', 'treatmentStartOffsetDays', 'phaseStartReference', 'repeatCycle', 'repeatCount'
] as const satisfies readonly ScheduleSemanticField[];
type CoordinatedScheduleField =
  | (typeof COORDINATED_ANCHOR_FIELDS)[number]
  | (typeof COORDINATED_ANCHOR_CONTEXT_FIELDS)[number]
  | (typeof NON_ANCHOR_SCHEDULE_FIELDS)[number];
const coordinatedScheduleCoverage:
  Exclude<ScheduleSemanticField, CoordinatedScheduleField> extends never ? true : never = true;
void coordinatedScheduleCoverage;

function cloneScheduleField(
  schedule: CanonicalScheduleExpr,
  field: ScheduleSemanticField
): unknown {
  const value = schedule[field];
  if (!Array.isArray(value)) {
    return value && typeof value === 'object' ? { ...value } : value;
  }
  if (field === 'activityTiming') {
    return schedule.activityTiming?.map(item => ({
      ...item,
      activity: {
        ...item.activity,
        i18n: item.activity.i18n ? { ...item.activity.i18n } : undefined,
        coding: item.activity.coding ? { ...item.activity.coding } : undefined
      }
    }));
  }
  if (field === 'calendarEvents') {
    return schedule.calendarEvents?.map(item => ({ ...item }));
  }
  if (field === 'maxDosePerAdministration') return value;
  if (field === 'maxDosePerPeriod') {
    return schedule.maxDosePerPeriod?.map(item => ({ ...item }));
  }
  return [...value];
}

function scheduleFieldValue(
  schedule: CanonicalScheduleExpr | undefined,
  field: ScheduleSemanticField
): unknown {
  return schedule?.[field];
}

function hasSemanticValue(value: unknown): boolean {
  return value !== undefined && (!Array.isArray(value) || value.length > 0);
}

function scheduleHasSemantics(schedule: CanonicalScheduleExpr | undefined): boolean {
  return SCHEDULE_GROUP_NAMES.some(group =>
    SCHEDULE_FEATURE_GROUPS[group].some(field =>
      hasSemanticValue(scheduleFieldValue(schedule, field)))
  );
}

interface ScheduleMergeResult {
  schedule?: CanonicalScheduleExpr;
  fields: string[];
  groups: Set<ScheduleFeatureGroup>;
}

/** Merge whole typed feature groups while preserving explicit local groups. */
function mergeScheduleFeatureGroups(
  recipient: CanonicalScheduleExpr | undefined,
  donor: CanonicalScheduleExpr | undefined,
  eligibleGroups: readonly ScheduleFeatureGroup[] = SCHEDULE_GROUP_NAMES,
  excludedFields?: readonly ScheduleSemanticField[]
): ScheduleMergeResult {
  if (!scheduleHasSemantics(donor)) {
    return { schedule: recipient, fields: [], groups: new Set() };
  }
  const schedule: CanonicalScheduleExpr = { ...(recipient ?? {}) };
  const writable = schedule as unknown as Record<string, unknown>;
  const fields: string[] = [];
  const groups = new Set<ScheduleFeatureGroup>();

  for (const group of eligibleGroups) {
    const groupFields = SCHEDULE_FEATURE_GROUPS[group];
    const donorFields = groupFields.filter(field =>
      (!excludedFields || excludedFields.indexOf(field) < 0) && hasSemanticValue(scheduleFieldValue(donor, field))
    );
    if (!donorFields.length) continue;
    const recipientFields = groupFields.filter(field =>
      hasSemanticValue(scheduleFieldValue(recipient, field))
    );

    // A local bound, event anchor, administration duration or explicit-date
    // group owns that group. Recurrence is compositional: a local total cap
    // can safely combine with a donor cadence, but conflicting values cannot.
    if (group !== 'recurrence' && recipientFields.length) continue;
    if (group === 'recurrence' && donorFields.some(field => {
      const local = scheduleFieldValue(recipient, field);
      return hasSemanticValue(local) &&
        !equalStructuredValues(local, scheduleFieldValue(donor, field));
    })) continue;

    for (const field of donorFields) {
      if (hasSemanticValue(scheduleFieldValue(recipient, field))) continue;
      writable[field] = cloneScheduleField(donor!, field);
      fields.push(field);
    }
    if (fields.some(field => (groupFields as readonly string[]).indexOf(field) >= 0)) {
      groups.add(group);
    }
  }
  return { schedule, fields, groups };
}

function targetKey(clause: CanonicalSigClause): string | undefined {
  const coding = clause.site?.coding;
  if (coding?.code) return `${coding.system ?? ''}|${coding.code}`;
  const text = clause.site?.text?.trim().toLocaleLowerCase().replace(/\s+/gu, ' ');
  return text || undefined;
}

function shiftEvidenceToRecipient(
  evidence: CanonicalEvidence,
  donorStart: number,
  recipientStart: number
): CanonicalEvidence {
  const shifted: CanonicalEvidence = {
    ...evidence,
    spans: evidence.spans.map(span => ({
      start: span.start + donorStart - recipientStart,
      end: span.end + donorStart - recipientStart,
      text: span.text
    }))
  };
  if (evidence.scheduleFields) shifted.scheduleFields = [...evidence.scheduleFields];
  return shifted;
}

function sameSpan(left: CanonicalSourceSpan, right: CanonicalSourceSpan): boolean {
  return left.start === right.start && left.end === right.end && left.text === right.text;
}

function appendEvidence(target: CanonicalEvidence[], candidate: CanonicalEvidence): void {
  const duplicate = target.some(item =>
    item.rule === candidate.rule &&
    item.spans.length === candidate.spans.length &&
    item.spans.every((span, index) => sameSpan(span, candidate.spans[index]))
  );
  if (!duplicate) target.push(candidate);
}

function cloneEvidence(evidence: CanonicalEvidence): CanonicalEvidence {
  const clone: CanonicalEvidence = {
    ...evidence,
    spans: evidence.spans.map(span => ({
      ...span,
      tokenIndices: span.tokenIndices ? [...span.tokenIndices] : undefined
    }))
  };
  if (evidence.scheduleFields) clone.scheduleFields = [...evidence.scheduleFields];
  return clone;
}

function scheduleEvidenceGroups(evidence: CanonicalEvidence): readonly ScheduleFeatureGroup[] {
  if (!evidence.scheduleFields?.length) return [];
  const groups: ScheduleFeatureGroup[] = [];
  for (const group of SCHEDULE_GROUP_NAMES) {
    const groupFields = SCHEDULE_FEATURE_GROUPS[group] as readonly ScheduleSemanticField[];
    if (evidence.scheduleFields.some(field => groupFields.indexOf(field) >= 0)) {
      groups.push(group);
    }
  }
  return groups;
}

function sourceScheduleEvidence(
  clause: CanonicalSigClause,
  copiedGroups: ReadonlySet<ScheduleFeatureGroup>
): CanonicalEvidence[] {
  const evidence: CanonicalEvidence[] = [];
  for (const item of clause.schedule?.evidence ?? []) {
    if (scheduleEvidenceGroups(item).some(group => copiedGroups.has(group))) {
      appendEvidence(evidence, item);
    }
  }
  for (const item of clause.evidence) {
    if (item.scheduleFields?.length &&
        scheduleEvidenceGroups(item).some(group => copiedGroups.has(group))) {
      appendEvidence(evidence, item);
    }
  }
  return evidence;
}

function evidenceBounds(
  clause: CanonicalSigClause,
  category: CanonicalLexicalCategory | 'schedule' | 'condition'
): { start: number; end: number } | undefined {
  let start = Infinity;
  let end = -Infinity;
  for (const evidence of category === 'condition' ? clause.clinicalAdjuncts?.evidence ?? [] : clause.evidence) {
    const contributes = category === 'condition' ? evidence.clinicalKind === 'condition'
      : category === 'schedule' ? Boolean(evidence.scheduleFields?.length)
      : evidence.lexicalCategory === category;
    if (!contributes) continue;
    // The typed condition's first span is its antecedent, independently of OTHERWISE source ownership.
    for (const span of category === 'condition' ? evidence.spans.slice(0, 1) : evidence.spans) {
      if (span.start < start) start = span.start;
      if (span.end > end) end = span.end;
    }
  }
  return start === Infinity ? undefined : { start, end };
}

function isFrontedEvidence(clause: CanonicalSigClause, category: 'schedule' | 'prn' | 'condition'): boolean {
  const adjunct = evidenceBounds(clause, category);
  const head = evidenceBounds(clause, 'method') ??
    evidenceBounds(clause, 'dose');
  return Boolean(adjunct && head && adjunct.end <= head.start);
}

function isTrailingEvidence(clause: CanonicalSigClause, category: 'schedule' | 'prn' | 'condition'): boolean {
  const adjunct = evidenceBounds(clause, category);
  const dose = evidenceBounds(clause, 'dose') ??
    (category === 'condition' ? evidenceBounds(clause, 'schedule') : undefined);
  return Boolean(adjunct && dose && adjunct.start >= dose.end);
}

function scheduleGroupEvidenceBounds(
  clause: CanonicalSigClause,
  group: ScheduleFeatureGroup
): { start: number; end: number } | undefined {
  const groupFields = SCHEDULE_FEATURE_GROUPS[group] as readonly ScheduleSemanticField[];
  let start = Infinity;
  let end = -Infinity;
  for (const evidence of [...(clause.schedule?.evidence ?? []), ...clause.evidence]) {
    if (!evidence.scheduleFields?.some(field => groupFields.indexOf(field) >= 0)) continue;
    for (const span of evidence.spans) {
      if (span.start < start) start = span.start;
      if (span.end > end) end = span.end;
    }
  }
  return start === Infinity ? undefined : { start, end };
}

function hasCourseDuration(schedule: CanonicalScheduleExpr | undefined): boolean {
  return Boolean(schedule?.duration !== undefined && schedule.durationUnit);
}

/**
 * Materialize the one-week bound only after the planner has licensed a
 * consecutive ordinal-week treatment sequence. The lexical header remains
 * source-typed on its own, but a lone `Week N` never fabricates a course.
 */
function materializeOrdinalWeekStageDurations(
  states: readonly CoordinatedClauseState[],
  plan: BoundaryPlan
): void {
  if (!plan.relations.some(relation => relation.rule === 'regimen.ordinal-week-stage' &&
      relation.kind === 'sequence')) return;
  let scope: { state: CoordinatedClauseState; header: NonNullable<ReturnType<typeof ordinalWeekStageHeaderAt>> } | undefined;
  for (const clauseState of states) {
    const clause = clauseState.state.primaryClause;
    const header = ordinalWeekStageHeaderAt(clauseState.state.tokens, 0);
    if (header) scope = { state: clauseState, header };
    else if (scope) {
      const segmentIndex = plan.segments.findIndex(segment =>
        segment.start === clauseState.start && segment.end === clauseState.end);
      const incoming = plan.relations.find(relation => relation.to === segmentIndex);
      // An unlabelled sequential stage is outside the preceding header.
      // Only its parallel/coordinate daughters remain in that week's scope.
      if (incoming?.kind === 'sequence') scope = undefined;
    }
    // A week header scopes the entire following coordinated/parallel stage,
    // not just the last dose touching its outgoing sequence boundary.
    // Keep explicit local bounds and an open-ended final stage intact.
    const field = courseTimingField(clause);
    if (!scope || scope.header.openEnded || hasCourseDuration(clause[field])) continue;
    const offset = scope.state.start - clauseState.start;
    const evidence: CanonicalEvidence = {
      rule: 'hpsg.cx.regimen.ordinal-week-stage-duration',
      spans: [{
        start: scope.header.start + offset,
        end: scope.header.end + offset,
        text: scope.state.state.input.slice(scope.header.start, scope.header.end)
      }],
      scheduleFields: ['duration', 'durationUnit'],
      note: 'A bounded ordinal-week header scopes every administration in its source stage.'
    };
    const bounded = clause[field] = {
      ...(clause[field] ?? {}),
      duration: 1,
      durationUnit: FhirPeriodUnit.Week,
      evidence: [...(clause[field]?.evidence ?? [])]
    };
    appendEvidence(bounded.evidence, cloneEvidence(evidence));
    appendEvidence(clause.evidence, evidence);
  }
}

/** A course bound stays with the timing that holds the cadence. A separate
 * executable schedule holding only the bound would displace review-only timing. */
function courseTimingField(clause: CanonicalSigClause): "schedule" | "provisionalSchedule" {
  return !clause.schedule && clause.provisionalSchedule ? "provisionalSchedule" : "schedule";
}

function instructionDurationUnit(unit: string | undefined): FhirPeriodUnit | undefined {
  switch (unit) {
    case FhirPeriodUnit.Second:
    case FhirPeriodUnit.Minute:
    case FhirPeriodUnit.Hour:
    case FhirPeriodUnit.Day:
    case FhirPeriodUnit.Week:
    case FhirPeriodUnit.Month:
    case FhirPeriodUnit.Year:
      return unit;
    default:
      return undefined;
  }
}

/**
 * A positive CONTINUE-TREATMENT action with a typed Duration valence states
 * the course bound of its administration clause. Materialize that typed
 * contribution before coordination selection so the ordinary course-bound
 * construction can distribute it; no instruction wording is reparsed here.
 */
export function materializeTypedContinueCourseDuration(clause: CanonicalSigClause): void {
  const field = courseTimingField(clause);
  const existing = clause[field];
  if (hasCourseDuration(existing)) return;
  const actions = clause.instructionGraph?.actions;
  if (!actions?.length) return;
  const dose = evidenceBounds(clause, 'dose');
  for (let index = 0; index < actions.length; index++) {
    const action = actions[index];
    if (action.predicate.lemma !== 'continue-treatment' ||
        action.predicate.semanticClass !== 'course' ||
        action.polarity === AdvicePolarity.Negate || action.modality !== undefined ||
        action.relation && relationHasGrammarFeature(action.relation, 'conditionScope') ||
        clause.instructionGraph?.relations?.some(relation => relation.toActionIndex === index &&
          relationHasGrammarFeature(relation.kind, 'conditionScope')) ||
        dose && action.span.start < dose.end) continue;
    const duration = action.args.find(argument =>
      argument.role === AdviceArgumentRole.Duration && argument.span
    );
    const unit = instructionDurationUnit(duration?.quantity?.unit);
    const value = duration?.quantity?.value ?? duration?.quantity?.range?.low;
    const valueMax = duration?.quantity?.range?.high;
    if (!duration?.span || !unit || value === undefined ||
        !Number.isFinite(value) || value <= 0 ||
        valueMax !== undefined && (!Number.isFinite(valueMax) || valueMax < value)) continue;

    const evidence: CanonicalEvidence = {
      rule: 'hpsg.cx.instruction.continue-treatment-course-duration',
      spans: [{ ...duration.span, text: duration.text }],
      scheduleFields: valueMax === undefined
        ? ['duration', 'durationUnit']
        : ['duration', 'durationMax', 'durationUnit'],
      note: 'A typed positive continue-treatment action contributes its Duration valence as the regimen course bound.'
    };
    // A duration bounds the existing cadence without resolving provisional timing.
    const schedule = clause[field] = {
      ...existing, duration: value, durationMax: valueMax, durationUnit: unit,
      evidence: [...(existing?.evidence ?? [])]
    };
    appendEvidence(schedule.evidence, cloneEvidence(evidence));
    appendEvidence(clause.evidence, evidence);
    return;
  }
}

function hasTrailingCourseDurationEvidence(clause: CanonicalSigClause): boolean {
  const duration = scheduleGroupEvidenceBounds(clause, 'courseBounds');
  const head = evidenceBounds(clause, 'dose') ??
    scheduleGroupEvidenceBounds(clause, 'eventAnchor') ??
    scheduleGroupEvidenceBounds(clause, 'recurrence');
  // An elliptic timing daughter has no dose token, but its event or clock
  // constituent still establishes where a following course bound attaches.
  return Boolean(duration && head && duration.start >= head.end);
}

function clonePrn(prn: CanonicalPrnExpr): CanonicalPrnExpr {
  const cloneReason = (reason: NonNullable<CanonicalPrnExpr['reason']>) => ({
    ...reason,
    i18n: reason.i18n ? { ...reason.i18n } : undefined,
    spatialRelation: reason.spatialRelation ? { ...reason.spatialRelation } : undefined,
    coding: reason.coding ? {
      ...reason.coding,
      i18n: reason.coding.i18n ? { ...reason.coding.i18n } : undefined,
      extension: reason.coding.extension?.map(item => ({ ...item }))
    } : undefined
  });
  return {
    enabled: prn.enabled,
    reason: prn.reason ? cloneReason(prn.reason) : undefined,
    reasons: prn.reasons?.map(cloneReason),
    evidence: prn.evidence?.map(item => ({
      ...item,
      spans: item.spans.map(span => ({ ...span }))
    }))
  };
}

function sourcePrnEvidence(clause: CanonicalSigClause): CanonicalEvidence[] {
  const evidence: CanonicalEvidence[] = [];
  for (const item of clause.prn?.evidence ?? []) appendEvidence(evidence, item);
  for (const item of clause.evidence) {
    if (item.lexicalCategory === 'prn') appendEvidence(evidence, item);
  }
  return evidence;
}

function factsFor(
  relation: BoundaryRelation,
  left: CoordinatedClauseState,
  right: CoordinatedClauseState,
  inheritedAdministration: boolean
): CoordinationScopeFacts {
  const leftClause = left.state.primaryClause;
  const rightClause = right.state.primaryClause;
  const leftTarget = targetKey(leftClause);
  const rightTarget = targetKey(rightClause);
  return {
    relation,
    adjacent: relation.to === relation.from + 1,
    // Source retention alone cannot establish the scope of a shared adjunct.
    leftComplete: !leftClause.instructionGraph?.opaqueSpans?.length &&
      findUnparsedTokenGroups(left.state).length === 0,
    rightComplete: !rightClause.instructionGraph?.opaqueSpans?.length &&
      findUnparsedTokenGroups(right.state).length === 0,
    leftExplicitDose: Boolean(leftClause.dose && hasEvidence(leftClause, 'dose')),
    rightExplicitDose: Boolean(rightClause.dose && hasEvidence(rightClause, 'dose')),
    leftExplicitHead: hasEvidence(leftClause, 'method'),
    leftHasMethod: inheritedAdministration ||
      Boolean(leftClause.method?.coding?.code || leftClause.method?.text),
    // A typed dose and administration site constitute an elliptical
    // administration even without an explicit verb ("1 drop OD"). That
    // licenses a shared trailing cadence across coordinated site doses.
    leftAdministrationContext: hasEvidence(leftClause, 'method') ||
      inheritedAdministration || Boolean(leftClause.dose && leftClause.site),
    rightExplicitHead: hasEvidence(rightClause, 'method'),
    leftHasSite: Boolean(leftTarget),
    rightHasSite: Boolean(rightTarget),
    targetsDistinct: Boolean(leftTarget && rightTarget && leftTarget !== rightTarget),
    leftHasSchedule: scheduleHasSemantics(leftClause.schedule),
    rightHasSchedule: scheduleHasSemantics(rightClause.schedule),
    leftHasCadence: hasCadence(leftClause.schedule),
    rightHasCadence: hasCadence(rightClause.schedule),
    rightHasAdministrationAdjunct: hasAdministrationAdjunct(rightClause),
    leftHasCourseDuration: hasCourseDuration(leftClause.schedule),
    rightHasCourseDuration: hasCourseDuration(rightClause.schedule),
    leftHasPrn: leftClause.prn?.enabled === true,
    rightHasPrn: rightClause.prn?.enabled === true,
    leftHasFrontedSchedule: isFrontedEvidence(leftClause, 'schedule'),
    leftHasFrontedPrn: isFrontedEvidence(leftClause, 'prn'),
    rightHasTrailingSchedule: isTrailingEvidence(rightClause, 'schedule'),
    rightHasTrailingCourseDuration: hasTrailingCourseDurationEvidence(rightClause),
    rightHasTrailingPrn: isTrailingEvidence(rightClause, 'prn'),
    rightHasTrailingSafetyGuard: Boolean(
      (rightClause.clinicalAdjuncts?.condition &&
       rightClause.clinicalAdjuncts.condition.kind !== 'not') ||
      rightClause.clinicalAdjuncts?.excludedDates?.length ||
      rightClause.clinicalAdjuncts?.excludedWeekdays?.length ||
      rightClause.prn?.enabled === true ||
      ((rightClause.leftovers?.length ?? 0) > 0 &&
       ((rightClause.schedule?.dayOfWeek?.length ?? 0) > 0 ||
        (rightClause.schedule?.calendarEvents?.length ?? 0) > 0))
    )
  };
}

function exactClauseState(
  states: readonly CoordinatedClauseState[],
  start: number,
  end: number
): CoordinatedClauseState | undefined {
  let match: CoordinatedClauseState | undefined;
  for (const item of states) {
    if (item.start !== start || item.end !== end) continue;
    if (match) return undefined;
    match = item;
  }
  return match;
}

function normalizedInstructionText(value: string | undefined): string {
  return (value ?? '').toLowerCase().replace(/[\s,;:.()]+/gu, ' ').trim();
}

function sameRoute(
  left: CanonicalSigClause['route'],
  right: CanonicalSigClause['route']
): boolean {
  if (left?.code && right?.code) return left.code === right.code;
  return normalizedInstructionText(left?.text) === normalizedInstructionText(right?.text);
}

function compatibleMethod(
  left: CanonicalSigClause['method'],
  right: CanonicalSigClause['method']
): boolean {
  const leftPresent = Boolean(left?.coding?.code || left?.text);
  const rightPresent = Boolean(right?.coding?.code || right?.text);
  if (!leftPresent || !rightPresent) return true;
  if (left?.coding?.code && right?.coding?.code) {
    return left.coding.code === right.coding.code &&
      (left.coding.system ?? '') === (right.coding.system ?? '');
  }
  return normalizedInstructionText(left?.text) === normalizedInstructionText(right?.text);
}

function shiftedRange(range: { start: number; end: number }, offset: number) {
  return { start: range.start + offset, end: range.end + offset };
}

/** Clone a selected argument in the recipient's coordinates, retaining its typed facts. */
function cloneAdviceArgument<T extends AdviceArgument>(argument: T, offset: number): T {
  return {
    ...argument,
    coding: argument.coding ? { ...argument.coding } : undefined,
    codings: argument.codings?.map(coding => ({ ...coding })),
    i18n: argument.i18n ? { ...argument.i18n } : undefined,
    quantity: argument.quantity ? {
      ...argument.quantity,
      range: argument.quantity.range ? { ...argument.quantity.range } : undefined
    } : undefined,
    span: argument.span ? shiftedRange(argument.span, offset) : undefined
  };
}

function cloneInstructionCondition(condition: CanonicalInstructionCondition, offset: number): CanonicalInstructionCondition {
  if (!("operator" in condition)) return cloneAdviceArgument(condition, offset);
  const span = condition.span ? shiftedRange(condition.span, offset) : undefined;
  return condition.operator === "not"
    ? { ...condition, span, operands: [cloneInstructionCondition(condition.operands[0], offset)] }
    : { ...condition, span, operands: condition.operands.map(operand => cloneInstructionCondition(operand, offset)) };
}

function cloneAdviceFrame(frame: AdviceFrame, offset: number): AdviceFrame {
  // Clone the locale records without Object.entries/fromEntries (our output
  // target includes older mobile JavaScript engines).
  const sourceLocales = frame.predicate.realizerConfig?.locales;
  const locales = sourceLocales ? { ...sourceLocales } : undefined;
  if (locales) {
    for (const locale of Object.keys(locales)) {
      locales[locale] = { ...locales[locale] };
    }
  }
  return {
    ...frame,
    predicate: {
      ...frame.predicate,
      i18n: frame.predicate.i18n ? { ...frame.predicate.i18n } : undefined,
      realizerConfig: frame.predicate.realizerConfig
        ? {
          ...frame.predicate.realizerConfig,
          locales
        }
        : undefined,
      codings: frame.predicate.codings?.map(coding => ({ ...coding })),
      semanticComponents: frame.predicate.semanticComponents?.map(part => ({
        role: part.role, coding: { ...part.coding }
      }))
    },
    args: frame.args.map(argument => cloneAdviceArgument(argument, offset)),
    span: shiftedRange(frame.span, offset),
    coding: frame.coding ? { ...frame.coding } : undefined
  };
}

function cloneInstruction(
  instruction: CanonicalAdditionalInstructionExpr,
  offset: number
): CanonicalAdditionalInstructionExpr {
  return {
    ...instruction,
    i18n: instruction.i18n ? { ...instruction.i18n } : undefined,
    coding: instruction.coding ? { ...instruction.coding } : undefined,
    frames: instruction.frames?.map(frame => cloneAdviceFrame(frame, offset)),
    evidence: instruction.evidence?.map(item => shiftEvidenceToRecipient(item, offset, 0))
  };
}

function sameSourceAction(left: AdviceFrame, right: AdviceFrame, offset = 0): boolean {
  return left.predicate.lemma === right.predicate.lemma && left.polarity === right.polarity &&
    left.span.start + offset === right.span.start && left.span.end + offset === right.span.end;
}

/** Keep the selected action's existing scope when its instruction is inherited. */
function inheritInstructionRelations(
  target: CanonicalSigClause,
  donor: NonNullable<CanonicalSigClause["instructionGraph"]>,
  inherited: readonly CanonicalAdditionalInstructionExpr[],
  offset: number,
  sourceText: string,
  graphOffset = offset
): void {
  const selected = new Map<number, AdviceFrame>();
  for (const instruction of inherited) {
    for (const frame of instruction.frames ?? []) {
      const index = donor.actions.findIndex(action => sameSourceAction(action, frame, offset));
      if (index >= 0) selected.set(index, frame);
    }
  }
  // Inherited actions retain their source scope even without a temporal
  // edge. Plain coordination does not acquire an invented THEN relation.
  if (!selected.size) return;
  const relations = (donor.relations ?? []).filter(relation =>
    selected.has(relation.toActionIndex) &&
    (relation.fromActionIndex === undefined || selected.has(relation.fromActionIndex))
  );
  const graph = target.instructionGraph ?? (target.instructionGraph = {
    actions: [], sourceText, sourceLocale: donor.sourceLocale, primaryOwnership: {}
  });
  // The inherited spans share the recipient's source origin, but may extend
  // beyond its local dosage segment. Keep the complete authored source view.
  graph.sourceText = sourceText;
  // This source also contains the donor's administration, not just the
  // recipient's current dose/timing. Retain it without granting whole replay.
  target.sourceProjectionVerified = false;
  graph.sourceProjectionVerified = false;
  const indices = new Map<number, number>();
  for (const [donorIndex, frame] of selected) {
    let index = graph.actions.findIndex(action => sameSourceAction(frame, action, graphOffset - offset));
    if (index < 0) {
      index = graph.actions.length;
      const action = cloneAdviceFrame(donor.actions[donorIndex], graphOffset);
      action.sequenceIndex = index;
      graph.actions.push(action);
    }
    indices.set(donorIndex, index);
  }
  // An optional relation field is established only by selected relations.
  const targetRelations = graph.relations ?? [];
  if (relations.length) graph.relations = targetRelations;
  for (const relation of relations) {
    targetRelations.push({
      ...relation,
      toActionIndex: indices.get(relation.toActionIndex)!,
      ...(relation.fromActionIndex !== undefined
        ? { fromActionIndex: indices.get(relation.fromActionIndex)! } : {}),
      ...(relation.span ? { span: shiftedRange(relation.span, graphOffset) } : {}),
      ...(relation.condition ? { condition: cloneInstructionCondition(relation.condition, graphOffset) } : {}),
      ...(relation.conditionTiming ? { conditionTiming: cloneAdviceArgument(relation.conditionTiming, graphOffset) } : {})
    });
  }
  graph.coverage = {
    ...graph.coverage,
    ...buildInstructionCoverage(graph.actions, targetRelations, graph.opaqueSpans ?? [])
  };
}

function terminalSemicolon(clause: CanonicalSigClause): CanonicalSourceSpan | undefined {
  let selected: CanonicalSourceSpan | undefined;
  for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== 'connector') continue;
    for (const span of evidence.spans) {
      if (span.text.trim() !== ';') continue;
      if (!selected || span.start > selected.start) selected = span;
    }
  }
  return selected;
}

function trimmedTailSpan(state: ParserState, start: number): CanonicalSourceSpan | undefined {
  let tailStart = start;
  let tailEnd = state.input.length;
  while (tailStart < tailEnd && /\s/u.test(state.input[tailStart])) tailStart++;
  while (tailEnd > tailStart && /\s/u.test(state.input[tailEnd - 1])) tailEnd--;
  if (tailStart >= tailEnd) return undefined;
  return {
    start: tailStart,
    end: tailEnd,
    text: state.input.slice(tailStart, tailEnd)
  };
}

function planSegmentIndex(
  plan: BoundaryPlan,
  segment: { start: number; end: number }
): number | undefined {
  const exact = plan.segments.findIndex(candidate =>
    candidate.start === segment.start && candidate.end === segment.end
  );
  if (exact >= 0) return exact;
  for (let index = plan.segments.length - 1; index >= 0; index -= 1) {
    const candidate = plan.segments[index];
    if (segment.start >= candidate.start && segment.end <= candidate.end) return index;
  }
  return undefined;
}

function sameStringValueSet(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  if ((left?.length ?? 0) !== (right?.length ?? 0)) return false;
  return (left ?? []).every(value => right?.indexOf(value) !== -1);
}

function sameDose(
  left: CanonicalSigClause['dose'],
  right: CanonicalSigClause['dose']
): boolean {
  if (!left || !right) return left === right;
  return left.value === right.value && left.unit === right.unit &&
    left.comparator === right.comparator && equalStructuredValues(left.range, right.range);
}

function sameSite(
  left: CanonicalSigClause['site'],
  right: CanonicalSigClause['site']
): boolean {
  if (!left || !right) return left === right;
  const sameIdentity = left.coding?.code && right.coding?.code
    ? left.coding.code === right.coding.code &&
      (left.coding.system ?? '') === (right.coding.system ?? '')
    : normalizedInstructionText(left.text) === normalizedInstructionText(right.text);
  return Boolean(sameIdentity) &&
    left.administrationTargetCount === right.administrationTargetCount &&
    equalStructuredValues(left.spatialRelation, right.spatialRelation);
}

function hasOnlyTimingAnchorSemantics(clause: CanonicalSigClause, retainAdvice = false): boolean {
  return !clause.provisionalSchedule && !clause.prn?.enabled &&
    !clause.clinicalAdjuncts && !clause.clinicalQuantity &&
    !clause.patientInstruction && !clause.instructionGraph &&
    (retainAdvice || !clause.additionalInstructions?.length) && !clause.leftovers.length;
}

function isAnchorOnlySchedule(schedule: CanonicalScheduleExpr | undefined): boolean {
  if (!schedule || (!schedule.when?.length && !schedule.timeOfDay?.length)) return false;
  return !NON_ANCHOR_SCHEDULE_FIELDS.some(field =>
    hasSemanticValue(scheduleFieldValue(schedule, field))
  );
}

function sameAnchorScheduleContext(
  left: CanonicalScheduleExpr,
  right: CanonicalScheduleExpr
): boolean {
  for (const field of COORDINATED_ANCHOR_CONTEXT_FIELDS) {
    if (field === 'dayOfWeek') {
      if (!sameStringValueSet(left.dayOfWeek, right.dayOfWeek)) return false;
      continue;
    }
    if (!equalStructuredValues(scheduleFieldValue(left, field), scheduleFieldValue(right, field))) {
      return false;
    }
  }
  return true;
}

function uniqueStringValues<T extends string>(values: readonly T[]): T[] {
  const result: T[] = [];
  for (const value of values) {
    if (result.indexOf(value) < 0) result.push(value);
  }
  return result;
}

function addsTimingAnchor(
  left: CanonicalScheduleExpr,
  right: CanonicalScheduleExpr
): boolean {
  return (right.when ?? []).some(value => (left.when?.indexOf(value) ?? -1) < 0) ||
    (right.timeOfDay ?? []).some(value => (left.timeOfDay?.indexOf(value) ?? -1) < 0);
}

function cloneMethodForRecipient(
  method: CanonicalMethodExpr,
  donorStart: number,
  recipientStart: number
): CanonicalMethodExpr {
  return {
    ...method,
    _text: clonePrimitiveElement(method._text),
    coding: method.coding ? {
      ...method.coding,
      _display: clonePrimitiveElement(method.coding._display),
      i18n: cloneI18nRecord(method.coding.i18n),
      extension: cloneExtensions(method.coding.extension)
    } : undefined,
    evidence: method.evidence?.map(item =>
      shiftEvidenceToRecipient(item, donorStart, recipientStart)
    )
  };
}

function appendShiftedEvidence(
  recipient: { evidence?: CanonicalEvidence[] } | undefined,
  donor: { evidence?: CanonicalEvidence[] } | undefined,
  donorStart: number,
  recipientStart: number
): void {
  if (!recipient || !donor?.evidence?.length) return;
  recipient.evidence = [...(recipient.evidence ?? [])];
  for (const item of donor.evidence) {
    appendEvidence(recipient.evidence, shiftEvidenceToRecipient(item, donorStart, recipientStart));
  }
}

function appendDonorTokens(
  recipient: ParserState,
  donor: ParserState,
  offset: number
): void {
  for (const token of donor.tokens) {
    const index = recipient.tokens.length;
    recipient.tokens.push({
      ...token,
      index,
      sourceStart: token.sourceStart + offset,
      sourceEnd: token.sourceEnd + offset,
      surfaceIndices: [...token.surfaceIndices]
    });
    if (donor.consumed.has(token.index)) recipient.consumed.add(index);
  }
}

function relationBetweenSegments(
  plan: BoundaryPlan,
  left: HpsgSigSegment,
  right: HpsgSigSegment
): { relation?: BoundaryRelation; sameSourceExpansion: boolean } {
  const leftIndex = planSegmentIndex(plan, left);
  const rightIndex = planSegmentIndex(plan, right);
  const sameSourceExpansion = leftIndex !== undefined && leftIndex === rightIndex &&
    left.start === right.start && left.end === right.end;
  if (sameSourceExpansion || leftIndex === undefined || rightIndex === undefined) {
    return { sameSourceExpansion };
  }
  return {
    relation: plan.relations.find(candidate =>
      candidate.from === leftIndex && candidate.to === rightIndex
    ),
    sameSourceExpansion: false
  };
}

export interface TimingAnchorCompositionApplication {
  rule: 'hpsg.cx.regimen.coordinated-timing-anchors' | 'hpsg.cx.regimen.interval-origin';
  recipient: number;
  donor: number;
  fields: Array<ScheduleSemanticField | 'method'>;
}

export interface TimingAnchorCompositionResult {
  absorbed: Set<number>;
  applications: TimingAnchorCompositionApplication[];
}

/**
 * Compose equivalent typed administration daughters before FHIR lowering.
 * Only clock/event anchors may differ; every other schedule and administration
 * feature must already unify, so independent routes, sites and phases survive.
 */
export function composeCoordinatedTimingAnchors(
  states: readonly ParserState[],
  plan: BoundaryPlan,
  segments: readonly HpsgSigSegment[],
  source: string
): TimingAnchorCompositionResult {
  const absorbed = new Set<number>();
  const applications: TimingAnchorCompositionApplication[] = [];
  let recipientIndex = 0;

  for (let donorIndex = 1; donorIndex < states.length; donorIndex += 1) {
    const recipient = states[recipientIndex];
    const donor = states[donorIndex];
    const recipientSegment = segments[recipientIndex];
    const priorSegment = segments[donorIndex - 1];
    const donorSegment = segments[donorIndex];
    if (!recipient || !donor || !recipientSegment || !priorSegment || !donorSegment) {
      recipientIndex = donorIndex;
      continue;
    }
    const recipientClause = recipient.primaryClause;
    const donorClause = donor.primaryClause;
    const recipientSchedule = recipientClause.schedule;
    const donorSchedule = donorClause.schedule;
    const relation = relationBetweenSegments(plan, priorSegment, donorSegment);
    const originOfRightInterval = Boolean(
      relation.relation?.semanticLicense === 'interval-origin' &&
      recipientSchedule?.when?.length === 1 && donorSchedule?.eventWindow &&
      recipientSchedule.when[0] === donorSchedule.eventWindow.start &&
      !donorSchedule.when?.length && !donorSchedule.timeOfDay?.length &&
      donorSchedule.period && donorSchedule.period > 0 &&
      (donorSchedule.periodUnit === 'h' || donorSchedule.periodUnit === 'min' ||
       donorSchedule.periodUnit === 's')
    );
    const selected = selectHpsgTimingAnchorCoordinationConstruction({
      relation: relation.relation,
      sameSourceExpansion: relation.sameSourceExpansion,
      adjacent: true,
      leftComplete: findUnparsedTokenGroups(recipient).length === 0,
      rightComplete: findUnparsedTokenGroups(donor).length === 0,
      sameAdministration: !recipient.siteLookups.length && !donor.siteLookups.length &&
        !recipient.prnReasonLookups.length && !donor.prnReasonLookups.length &&
        hasOnlyTimingAnchorSemantics(recipientClause) &&
        hasOnlyTimingAnchorSemantics(donorClause, originOfRightInterval) &&
        sameDose(recipientClause.dose, donorClause.dose) &&
        sameRoute(recipientClause.route, donorClause.route) &&
        sameSite(recipientClause.site, donorClause.site),
      compatibleMethod: compatibleMethod(recipientClause.method, donorClause.method),
      leftHasMethod: Boolean(recipientClause.method?.coding?.code || recipientClause.method?.text),
      rightHasMethod: Boolean(donorClause.method?.coding?.code || donorClause.method?.text),
      leftAnchorOnly: isAnchorOnlySchedule(recipientSchedule),
      rightAnchorOnly: isAnchorOnlySchedule(donorSchedule),
      sameScheduleContext: Boolean(recipientSchedule && donorSchedule &&
        sameAnchorScheduleContext(recipientSchedule, donorSchedule)),
      addsAnchor: Boolean(recipientSchedule && donorSchedule &&
        addsTimingAnchor(recipientSchedule, donorSchedule)),
      originOfRightInterval
    });
    if (!selected || !recipientSchedule || !donorSchedule) {
      recipientIndex = donorIndex;
      continue;
    }

    const donorOffset = donorSegment.start - recipientSegment.start;
    const fields: TimingAnchorCompositionApplication['fields'] = [];
    if (selected.scheduleComposition === 'right-interval') {
      // The first event is already an occurrence of this exact interval.
      // Compose source semantics once; do not deduplicate unrelated doses
      // in the executor or fabricate a second waking administration.
      recipientClause.schedule = cloneStructuredValue(donorSchedule);
      recipientClause.schedule.evidence = [...(recipientSchedule.evidence ?? [])];
      recipientClause.additionalInstructions = donorClause.additionalInstructions
        ? cloneStructuredValue(donorClause.additionalInstructions) : undefined;
      fields.push('period', 'periodUnit', 'eventWindow');
    } else {
      const when = uniqueStringValues([
        ...(recipientSchedule.when ?? []),
        ...(donorSchedule.when ?? [])
      ]);
      const timeOfDay = uniqueStringValues([
        ...(recipientSchedule.timeOfDay ?? []),
        ...(donorSchedule.timeOfDay ?? [])
      ]).sort();
      if (when.length) fields.push('when');
      if (timeOfDay.length) fields.push('timeOfDay');
      recipientClause.schedule = {
        ...recipientSchedule,
        ...(when.length ? { when } : {}),
        ...(timeOfDay.length ? { timeOfDay } : {}),
        evidence: [...(recipientSchedule.evidence ?? [])]
      };
    }
    appendShiftedEvidence(
      recipientClause.schedule,
      donorSchedule,
      donorSegment.start,
      recipientSegment.start
    );

    if (!recipientClause.method && donorClause.method) {
      recipientClause.method = cloneMethodForRecipient(
        donorClause.method,
        donorSegment.start,
        recipientSegment.start
      );
      fields.push('method');
    } else {
      appendShiftedEvidence(
        recipientClause.method,
        donorClause.method,
        donorSegment.start,
        recipientSegment.start
      );
    }
    appendShiftedEvidence(recipientClause.dose, donorClause.dose,
      donorSegment.start, recipientSegment.start);
    appendShiftedEvidence(recipientClause.route, donorClause.route,
      donorSegment.start, recipientSegment.start);
    appendShiftedEvidence(recipientClause.site, donorClause.site,
      donorSegment.start, recipientSegment.start);

    for (const item of donorClause.evidence) {
      appendEvidence(recipientClause.evidence,
        shiftEvidenceToRecipient(item, donorSegment.start, recipientSegment.start));
    }
    const constructionEvidence: CanonicalEvidence = {
      rule: selected.id,
      spans: [
        ...(relation.relation && relation.relation.range.end > relation.relation.range.start
          ? [{
            start: relation.relation.range.start - recipientSegment.start,
            end: relation.relation.range.end - recipientSegment.start,
            text: source.slice(relation.relation.range.start, relation.relation.range.end)
          }]
          : []),
        {
          start: donorSegment.start - recipientSegment.start,
          end: donorSegment.end - recipientSegment.start,
          text: source.slice(donorSegment.start, donorSegment.end)
        }
      ],
      note: 'Equivalent administration daughters contribute coordinated timing anchors.'
    };
    appendEvidence(recipientClause.schedule.evidence!, cloneEvidence(constructionEvidence));
    appendEvidence(recipientClause.evidence, cloneEvidence(constructionEvidence));

    const combinedText = source.slice(recipientSegment.start, donorSegment.end);
    recipient.input = combinedText;
    recipientClause.rawText = combinedText;
    recipientClause.raw = { start: 0, end: combinedText.length, text: combinedText };
    recipientClause.span = { start: 0, end: combinedText.length };
    shiftCanonicalSigClauses(donor.clauses, donorOffset);
    recipient.clauses.push(...donor.clauses);
    appendDonorTokens(recipient, donor, donorOffset);
    for (const warning of donor.warnings) {
      if (recipient.warnings.indexOf(warning) < 0) recipient.warnings.push(warning);
    }

    absorbed.add(donorIndex);
    applications.push({ rule: selected.id, recipient: recipientIndex, donor: donorIndex, fields });
  }

  return { absorbed, applications };
}

function relationPathsTo(
  plan: BoundaryPlan,
  terminal: number
): Map<number, BoundaryRelation[]> {
  const paths = new Map<number, BoundaryRelation[]>([[terminal, []]]);
  for (let pass = 0; pass < plan.segments.length; pass += 1) {
    let changed = false;
    for (let index = plan.relations.length - 1; index >= 0; index -= 1) {
      const relation = plan.relations[index];
      const suffix = paths.get(relation.to);
      if (!suffix || paths.has(relation.from)) continue;
      paths.set(relation.from, [relation, ...suffix]);
      changed = true;
    }
    if (!changed) break;
  }
  return paths;
}

/** Both the readable instruction and its executable guard stop at a phase
 * boundary or an independent treatment. Same-day ordered doses have already
 * been classified as coordination by the boundary grammar. */
function withinDoseGroup(path: BoundaryRelation[] | undefined): boolean {
  return !!path && path.every(edge => edge.kind === 'coordination' || edge.kind === 'alternative');
}

/** A partial reference, bounded advice or an explicit fallback stays with the
 * dose that carries it, for both its readable warning and its predicate. */
function staysOnOwnDose(
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>
): boolean {
  return Boolean(target.hasUnconsumedSource || target.durationBounded || target.condition ||
    target.members?.some(staysOnOwnDose));
}

/** A time-only reference is local to its dose track. Explicit anatomical,
 * dose or collective targets can still select their named administrations. */
function conditionTargetAcceptsPath(
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>,
  path: BoundaryRelation[] | undefined
): boolean {
  return Boolean(path && (target.site || target.dose || target.quantifier ||
    target.members?.some(member => member.site || member.dose || member.quantifier) ||
    path.every((relation, index) => relation.kind !== 'independent' ||
      // Only the withholding constituent's own boundary licenses reaching back
      // to its named dose; an earlier independent track still blocks the path.
      index === path.length - 1 && relation.semanticLicense === 'withholding-target')));
}

function composeMedicationCondition(
  clinical: NonNullable<CanonicalSigClause["clinicalAdjuncts"]>,
  condition: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["condition"]>,
  dayConstant: boolean
): void {
  const prior = clinical.condition;
  const alreadyBound = prior && equalStructuredValues(prior, condition);
  const retainsDayDomain = dayConstant && (!prior || alreadyBound ||
    equalStructuredValues(clinical.calendarDayCondition, prior));
  clinical.condition = prior && !alreadyBound ? { kind: 'all', conditions: [prior, condition] } : condition;
  if (retainsDayDomain) clinical.calendarDayCondition = clinical.condition;
  else delete clinical.calendarDayCondition;
}

function hasExplicitConditionTarget(
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>
): boolean {
  return Boolean(target.dose || target.site || target.when?.length || target.timeOfDay?.length ||
    target.clockRanges?.length || target.quantifier || target.members?.some(hasExplicitConditionTarget));
}

/** An unqualified nominal amount names the standing dose without replacing
 * its authored operator. Explicit target operators and sites still constrain it. */
function matchesConditionTarget(
  clause: CanonicalSigClause,
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>
): boolean {
  if (!target.members?.length && target.offsetUnresolved) return false;
  const dose = target.dose && target.dose.comparator === undefined && clause.dose?.comparator !== undefined
    ? { ...clause.dose, comparator: undefined } : clause.dose;
  const matchingDose = !target.dose || sameDose(dose, target.dose) ||
    dose?.value !== undefined && target.dose.value !== undefined && !dose.range && !target.dose.range &&
      dose.comparator === target.dose.comparator &&
      sameConvertedQuantityValue(convertQuantityValue(dose.value, dose, target.dose),
        target.dose.value, dose, target.dose);
  return matchingDose && (!target.site || sameSite(clause.site, target.site) ||
    !!clause.site && equalStructuredValues(clause.site.spatialRelation, target.site.spatialRelation) &&
      bodySiteSelectionIncludes(target.site, clause.site)) &&
    (!target.members?.length || target.members.some(member => matchesConditionTarget(clause, member)));
}

/**
 * Scope a semicolon-terminal negative instruction over compatible dosage
 * daughters before FHIR lowering. The HPSG action licenses the adjunct, and
 * the boundary graph supplies its regimen path; no surface text is reparsed.
 */
export function scopeTrailingSharedNegativeInstructions(
  states: readonly ParserState[],
  plan: BoundaryPlan,
  segments: readonly { start: number; end: number }[],
  source: string,
  graphOrigins?: ReadonlyMap<ParserState, number>
): void {
  if (states.length < 2) return;
  const donorIndex = states.length - 1;
  const donor = states[donorIndex];
  const donorClause = donor.primaryClause;
  const separator = terminalSemicolon(donorClause);
  if (!separator) return;
  const tail = trimmedTailSpan(donor, separator.end);
  if (!tail) return;
  const negativeActions = (donorClause.instructionGraph?.actions ?? []).filter(action =>
    action.polarity === AdvicePolarity.Negate && tail.start <= action.span.start && action.span.end <= tail.end
  );
  if (!negativeActions.length) return;
  const shared = (donorClause.additionalInstructions ?? []).filter(instruction =>
    instruction.frames?.some(frame => negativeActions.some(action => sameSourceAction(action, frame)))
  );
  if (!shared.length) return;
  // Share the predicate only when it is source-owned by this same untargeted
  // prohibition. A selected clock/daypart is handled by nominal target scope,
  // never widened merely because its readable instruction is also retained.
  const donorClinical = donorClause.clinicalAdjuncts;
  const target = donorClinical?.conditionTarget;
  const selectedTarget = target && hasExplicitConditionTarget(target);
  const sharedGuard = donorClinical?.condition?.kind === 'not' &&
    !selectedTarget && donorClinical.localRanges?.length &&
    donorClinical.localRanges.every(range => tail.start <= range.start && range.end <= tail.end)
    ? donorClinical : undefined;
  const sharedGuardSpans: CanonicalSourceSpan[] = [];
  for (const evidence of sharedGuard?.evidence ?? []) {
    if (evidence.clinicalKind === 'condition') sharedGuardSpans.push(...evidence.spans);
  }

  for (const instruction of shared) {
    // Each shared instruction owns its matched actions and attached typed
    // guard. Separately retained text keeps its own existing evidence.
    const localEvidence: CanonicalEvidence = {
      rule: 'hpsg.cx.instruction.semicolon-trailing-negative-adjunct',
      spans: [
        ...negativeActions.filter(action =>
          instruction.frames?.some(frame => sameSourceAction(action, frame))
        ).map(action => action.span),
        ...sharedGuardSpans
      ].map(range => ({ ...range, text: donor.input.slice(range.start, range.end) }))
    };
    instruction.evidence = [...(instruction.evidence ?? [])];
    appendEvidence(instruction.evidence, cloneEvidence(localEvidence));
  }

  const terminalPlanIndex = planSegmentIndex(plan, segments[donorIndex]);
  if (terminalPlanIndex === undefined) return;
  const paths = relationPathsTo(plan, terminalPlanIndex);
  // Only the withholding warning follows its target's scope. Separate advice
  // in the same tail is still shared with every related dose.
  const holdRanges = selectedTarget ? undefined : target?.sourceActionRanges;
  const otherAdvice = holdRanges?.length ? shared.filter(instruction => !negativeActions.some(action =>
    holdRanges.some(range => range.start === action.span.start && range.end === action.span.end) &&
    instruction.frames?.some(frame => sameSourceAction(action, frame)))) : shared;
  const localHold = Boolean(holdRanges?.length && staysOnOwnDose(target!));
  for (let recipientIndex = 0; recipientIndex < donorIndex; recipientIndex += 1) {
    const recipientPlanIndex = planSegmentIndex(plan, segments[recipientIndex]);
    const path = recipientPlanIndex === undefined ? undefined : paths.get(recipientPlanIndex);
    const advice = localHold || !withinDoseGroup(path) ? otherAdvice : shared;
    if (!advice.length) continue;
    const recipient = states[recipientIndex];
    const targetClause = recipient.primaryClause;
    const selected = grammaticalTrailingInstructionScope({
      localNegativeAction: true,
      semicolonDelimited: true,
      related: Boolean(path),
      sameRoute: sameRoute(targetClause.route, donorClause.route),
      compatibleMethod: compatibleMethod(targetClause.method, donorClause.method),
      relationPath: path ?? []
    });
    if (!selected) continue;

    const donorOffset = segments[donorIndex].start - segments[recipientIndex].start;
    const additions = advice.filter(instruction =>
      !targetClause.additionalInstructions?.some(existing => instruction.frames!.every(frame =>
        existing.frames?.some(retained => sameSourceAction(frame, retained, donorOffset))
      ))
    );
    if (!additions.length && (target || !sharedGuard)) continue;
    const scopeEvidence: CanonicalEvidence = {
      rule: selected.construction.id,
      spans: [
        ...(path ?? []).filter(relation => relation.range.end > relation.range.start).map(relation => ({
          start: relation.range.start - segments[recipientIndex].start,
          end: relation.range.end - segments[recipientIndex].start,
          text: source.slice(relation.range.start, relation.range.end)
        })),
        {
          start: tail.start + donorOffset,
          end: tail.end + donorOffset,
          text: tail.text
        }
      ],
      note: 'The terminal negative instruction scopes over this related compatible dosage clause.'
    };
    const inherited = additions.map(instruction => {
      const clone = cloneInstruction(instruction, donorOffset);
      if (clone.text) clone.i18n = withMedicationSourceI18n(clone.text, clone.i18n);
      clone.evidence = [...(clone.evidence ?? [])];
      appendEvidence(clone.evidence, cloneEvidence(scopeEvidence));
      return clone;
    });
    targetClause.additionalInstructions = [
      ...(targetClause.additionalInstructions ?? []),
      ...inherited
    ];
    const graphOrigin = graphOrigins?.get(states[recipientIndex]) ?? segments[recipientIndex].start;
    const graphDonorOffset = segments[donorIndex].start - graphOrigin;
    inheritInstructionRelations(targetClause, donorClause.instructionGraph!, inherited,
      donorOffset, source.slice(graphOrigin), graphDonorOffset);
    // bindConditionTargets owns action predicates, including unqualified
    // holds. Composing them here too would duplicate an existing conjunction.
    if (sharedGuard?.condition && !target) {
      const clinical = targetClause.clinicalAdjuncts ?? (targetClause.clinicalAdjuncts = {});
      composeMedicationCondition(clinical, sharedGuard.condition!, Boolean(sharedGuard.calendarDayCondition &&
        equalStructuredValues(sharedGuard.calendarDayCondition, sharedGuard.condition)));
      // These are inherited source spans, not local text in the recipient.
      const guardEvidence: CanonicalEvidence = {
        rule: selected.construction.id,
        spans: sharedGuard.localRanges!.map(range => ({
          start: range.start + donorOffset, end: range.end + donorOffset,
          text: donor.input.slice(range.start, range.end)
        })),
        note: 'The source-shared negative instruction carries its already typed administration predicate.'
      };
      clinical.evidence = [...(clinical.evidence ?? [])];
      appendEvidence(clinical.evidence, guardEvidence);
      appendEvidence(targetClause.evidence, cloneEvidence(guardEvidence));
    }
    for (const instruction of inherited) {
      for (const evidence of instruction.evidence ?? []) {
        appendEvidence(targetClause.evidence, cloneEvidence(evidence));
      }
    }
  }
}

/**
 * Bind a typed medication-dose nominal reference to its related administration
 * daughters. The HPSG conditional has already supplied predicate, polarity,
 * quantifier and event membership; this construction never reads source words,
 * production-rule names, FHIR rows, or rendered text to decide clinical scope.
 * An unspecified object stays local; an explicit daypart selects matching
 * daughters; a universal/both quantifier scopes only over the connected regimen.
 */
/** Match a typed nominal selector to already supplied administration anchors.
 * @param clause Source-owned site, dose, explicit times and events.
 * @param target Typed nominal reference; no missing clock is fabricated.
 */
function selectedConditionAnchors(
  clause: CanonicalSigClause,
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>
): { times: string[]; events: NonNullable<CanonicalScheduleExpr["when"]> } {
  if (!matchesConditionTarget(clause, target)) return { times: [], events: [] };
  const schedule = clause.schedule;
  if (target.members?.length) {
    const times: string[] = [], events: NonNullable<CanonicalScheduleExpr["when"]> = [];
    for (const member of target.members) {
      const selected = selectedConditionAnchors(clause, member);
      for (const time of selected.times) if (times.indexOf(time) < 0) times.push(time);
      for (const event of selected.events) if (events.indexOf(event) < 0) events.push(event);
    }
    return { times, events };
  }
  const times = (schedule?.timeOfDay ?? []).filter(clock => target.timeOfDay?.some(targetClock => normalizeClock(targetClock) === normalizeClock(clock)));
  // A clock within one dose nominal narrows its event/daypart qualifier;
  // that qualifier cannot independently select another occurrence.
  const measured = target.offset !== undefined || target.offsetMin !== undefined || target.offsetMax !== undefined;
  if (target.timeOfDay?.length && !measured) return { times, events: [] };
  if (target.clockRanges) for (const range of target.clockRanges) {
    const within = (schedule?.timeOfDay ?? []).filter(clock => {
      const hour = Number(clock.slice(0, 2));
      return clockHourInRange(hour, range);
    });
    // A singular daypart dose must have a unique existing clock antecedent.
    // An exception needs every candidate to detect ambiguity across a
    // shared clock list and the events of the selected option.
    if (target.localException || within.length === 1)
      for (const clock of within) if (times.indexOf(clock) < 0) times.push(clock);
  }
  const concreteOffset = schedule?.offset;
  const sameOffset = !measured || target.offset === concreteOffset &&
    target.offsetMin === schedule?.offsetMin && target.offsetMax === schedule?.offsetMax &&
    !target.offsetMinExclusive && !target.offsetMaxExclusive ||
    target.offset === undefined && concreteOffset !== undefined &&
    schedule?.offsetMin === undefined && schedule?.offsetMax === undefined &&
    (target.offsetMin === undefined || (target.offsetMinExclusive ? concreteOffset > target.offsetMin : concreteOffset >= target.offsetMin)) &&
    (target.offsetMax === undefined || (target.offsetMaxExclusive ? concreteOffset < target.offsetMax : concreteOffset <= target.offsetMax)) ||
    target.offset === undefined && target.offsetMax === undefined && target.offsetMin !== undefined &&
    concreteOffset === undefined && schedule?.offsetMin !== undefined &&
    (target.offsetMinExclusive ? schedule.offsetMin > target.offsetMin : schedule.offsetMin >= target.offsetMin) ||
    target.offset === undefined && target.offsetMin === undefined && target.offsetMax !== undefined &&
    concreteOffset === undefined && schedule?.offsetMax !== undefined &&
    (target.offsetMaxExclusive ? schedule.offsetMax < target.offsetMax : schedule.offsetMax <= target.offsetMax);
  const events = sameOffset
    ? (schedule?.when ?? []).filter(event => (target.when?.indexOf(event) ?? -1) >= 0) : [];
  // Both modifiers of a clock-qualified measured event must match
  // this administration. Neither fact independently selects a dose.
  if (target.timeOfDay?.length) return { times: events.length ? times : [], events: [] };
  return { times, events };
}

/** Partition an already typed multi-anchor administration before applying a
 * selective adjunct. Source segments and phase identity remain identical.
 * @param states Canonical source states, never FHIR or rendered instructions.
 * @param segments Matching source provenance for each administration.
 * @param target Existing dose-nominal selection supplied by the HPSG frame.
 * @param donorIndex Source state carrying the selective instruction.
 */
function cloneConditionTargetState(state: ParserState, graphOrigins?: Map<ParserState, number>,
  schedule?: CanonicalScheduleExpr): ParserState {
  const selected = new ParserState(state.input, state.tokens, state.customSiteHints);
  const origin = graphOrigins?.get(state);
  if (origin !== undefined) graphOrigins!.set(selected, origin);
  const selectedSchedule = schedule ?? state.primaryClause.schedule;
  const alternatives = selectedSchedule?.eventAlternatives;
  Object.assign(selected.primaryClause, cloneStructuredValue(alternatives
    ? { ...state.primaryClause, schedule: { ...selectedSchedule, eventAlternatives: undefined } }
    : schedule ? { ...state.primaryClause, schedule } : state.primaryClause));
  // Immutable alternative daughters identify one authored choice even when
  // its administration is partitioned by site. Only the array shell is local.
  if (alternatives) selected.primaryClause.schedule!.eventAlternatives = [...alternatives];
  selected.consumed = new Set(state.consumed);
  selected.siteLookups = cloneStructuredValue(state.siteLookups);
  selected.prnReasonLookups = cloneStructuredValue(state.prnReasonLookups);
  selected.methodVerb = state.methodVerb;
  selected.productFormKey = state.productFormKey;
  selected.relativeAdministrationInterval = state.relativeAdministrationInterval;
  selected.relativePhaseStart = state.relativePhaseStart;
  selected.eventAlternativeSource = state.eventAlternativeSource;
  selected.eventAlternativeProjection = state.eventAlternativeProjection;
  selected.warnings = [...state.warnings];
  return selected;
}

function clearPartitionedConditionTarget(
  state: ParserState,
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>
): void {
  const clinical = state.primaryClause.clinicalAdjuncts;
  if (!clinical) return;
  if (!target.condition && !target.excludedWeekdays?.length && !target.excludedDates?.length) {
    delete clinical.condition;
    delete clinical.calendarDayCondition;
  }
  delete clinical.conditionTarget;
}

/** Remove a completely bound withholding action only from its nonowning
 * daughters. Independent actions and shared antecedents retain their owners. */
function retainDirectionsOutsideWithholding(
  clause: CanonicalSigClause,
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>,
  preserveFollowingDirections: boolean,
  options?: ParseOptions
): void {
  const graph = clause.instructionGraph, sources = target.sourceActionRanges;
  if (!sources?.length || !graph?.primaryAdministrationSpan || !graph.relations) return;
  const removed = new Set<number>();
  // A negated administration remains a complete authored warning when an
  // individual timing daughter is viewed on its own.
  for (const [index, action] of graph.actions.entries()) {
    if (sources.some(source => action.span.start === source.start && action.span.end === source.end) &&
        action.predicate.semanticClass === 'withhold-administration')
      removed.add(index);
  }
  if (!removed.size || sources.some(source => source.start < graph.primaryAdministrationSpan!.end)) return;
  const primary = graph.primaryOwnership;
  if (primary?.administrationActionIndex !== undefined && removed.has(primary.administrationActionIndex) ||
      primary?.dose && removed.has(primary.dose.actionIndex)) return;

  // Concurrent timing daughters share administration counsel, not additional
  // occurrences of the same authored warning or independent procedure.
  // Exclusive alternatives still retain their complete following directions.
  let followingStart = Infinity;
  if (!preserveFollowingDirections) {
    for (const index of removed) followingStart = Math.min(followingStart, graph.actions[index].span.start);
    for (const [index, action] of graph.actions.entries()) {
      if (action.span.start >= followingStart && !removed.has(index) &&
          !isMedicationAdministrationAdvice(action, options)) removed.add(index);
    }
  }
  if (!preserveFollowingDirections && graph.connectorSpans?.length) {
    const sequels = new Map<number, number[]>();
    for (const edge of graph.relations) {
      if (edge.kind !== AdviceRelation.Then || edge.fromActionIndex === undefined || !edge.span ||
          !graph.connectorSpans.some(span => edge.span!.start <= span.start && span.end <= edge.span!.end)) continue;
      const following = sequels.get(edge.fromActionIndex);
      if (following) following.push(edge.toActionIndex);
      else sequels.set(edge.fromActionIndex, [edge.toActionIndex]);
    }
    const pending = [...removed];
    for (let index = 0; index < pending.length; index++) for (const sequel of sequels.get(pending[index]) ?? []) {
      if (removed.has(sequel)) continue;
      removed.add(sequel);
      pending.push(sequel);
    }
  }

  const retainedRelations = graph.relations.filter(relation => !removed.has(relation.toActionIndex) &&
    (relation.fromActionIndex === undefined || !removed.has(relation.fromActionIndex)));
  // A selected sequence connector keeps its sequel dependent on the removed
  // hold's antecedent. Punctuation-only following directions stay independent.
  if (preserveFollowingDirections && graph.connectorSpans?.length) for (const edge of graph.relations) {
    if (edge.kind !== AdviceRelation.Then || edge.fromActionIndex === undefined ||
        !removed.has(edge.fromActionIndex) || removed.has(edge.toActionIndex) || !edge.span ||
        !graph.connectorSpans.some(span => edge.span!.start <= span.start && span.end <= edge.span!.end)) continue;
    for (const guard of graph.relations) {
      if (guard.fromActionIndex !== undefined || guard.toActionIndex !== edge.fromActionIndex ||
          !relationHasGrammarFeature(guard.kind, 'conditionScope') || !guard.condition ||
          retainedRelations.some(other => other.toActionIndex === edge.toActionIndex &&
            other.kind === guard.kind && other.span?.start === guard.span?.start &&
            other.span?.end === guard.span?.end)) continue;
      const { targetBindingComplete: _boundHold, ...condition } = guard;
      retainedRelations.push({ ...condition, toActionIndex: edge.toActionIndex });
    }
  }
  const excluded: Array<Pick<CanonicalSourceSpan, "start" | "end">> =
    graph.actions.filter((_, index) => removed.has(index)).map(action => action.span);
  if (!preserveFollowingDirections) for (const span of graph.opaqueSpans ?? []) {
    if (span.start >= followingStart) excluded.push(span);
  }
  for (const relation of graph.relations) {
    if (!relation.span || !removed.has(relation.toActionIndex) ||
        !relationHasGrammarFeature(relation.kind, 'conditionScope')) continue;
    // Another selected action can share this exact antecedent.
    if (!retainedRelations.some(other => other.span?.start === relation.span!.start &&
        other.span.end === relation.span!.end)) excluded.push(relation.span);
  }
  for (const connector of graph.connectorSpans ?? []) {
    let before: number | undefined, after: number | undefined;
    for (const [index, action] of graph.actions.entries()) {
      if (action.span.end <= connector.start &&
          (before === undefined || graph.actions[before].span.end < action.span.end)) before = index;
      if (action.span.start >= connector.end &&
          (after === undefined || graph.actions[after].span.start > action.span.start)) after = index;
    }
    if (before !== undefined && removed.has(before) || after !== undefined && removed.has(after))
      excluded.push(connector);
  }
  const outside = (span: Pick<CanonicalSourceSpan, "start" | "end">) =>
    excluded.every(range => span.end <= range.start || span.start >= range.end);
  for (const range of excluded)
    clause.patientInstruction = directionsOutsideSourceRange(graph, clause.patientInstruction, range);
  const instructions = clause.additionalInstructions?.filter(row => row.unresolvedMaximum ||
    (row.frames?.length ? row.frames.every(frame => outside(frame.span))
      : row.evidence?.some(item => item.lexicalCategory === 'instruction' && item.spans.length &&
        item.spans.every(outside)) ||
        (() => { const range = instructionSourceRange(graph, row.text); return range && outside(range); })()));
  clause.additionalInstructions = instructions?.length ? instructions : undefined;
  const scopes = clause.instructionScopes?.filter(scope => !scope.target || outside(scope.target));
  clause.instructionScopes = scopes?.length ? scopes : undefined;

  const remapped = new Map<number, number>(), actions: AdviceFrame[] = [];
  for (const [index, action] of graph.actions.entries()) if (!removed.has(index)) {
    const sequenceIndex = actions.length;
    remapped.set(index, sequenceIndex);
    actions.push(action.sequenceIndex === sequenceIndex ? action : { ...action, sequenceIndex });
  }
  const relations = retainedRelations.map(relation => ({ ...relation,
    toActionIndex: remapped.get(relation.toActionIndex)!,
    ...(relation.fromActionIndex === undefined ? undefined :
      { fromActionIndex: remapped.get(relation.fromActionIndex)! }) }));
  const opaqueSpans = graph.opaqueSpans?.filter(outside);
  if (!actions.length && !opaqueSpans?.length) {
    delete clause.instructionGraph;
    return;
  }
  if (primary?.administrationActionIndex !== undefined)
    primary.administrationActionIndex = remapped.get(primary.administrationActionIndex);
  if (primary?.dose) primary.dose.actionIndex = remapped.get(primary.dose.actionIndex)!;
  graph.actions = actions;
  graph.relations = relations.length ? relations : undefined;
  graph.opaqueSpans = opaqueSpans?.length ? opaqueSpans : undefined;
  graph.connectorSpans = graph.connectorSpans?.filter(outside);
  graph.coverage = buildInstructionCoverage(actions, relations, opaqueSpans ?? []);
  graph.sourceProjectionVerified = false;
}

function directionsOutsideSourceRange(
  graph: CanonicalInstructionGraph, text: string | undefined,
  excluded: Pick<CanonicalSourceSpan, "start" | "end">
): string | undefined {
  if (!text) return undefined;
  const retained: string[] = [];
  for (const fragment of instructionSourceRange(graph, text) ? [text] : text.split('; ')) {
    const source = instructionSourceRange(graph, fragment);
    if (!source) continue;
    if (source.end <= excluded.start || source.start >= excluded.end) {
      retained.push(fragment);
      continue;
    }
    const before = graph.sourceText.slice(source.start, Math.max(source.start, excluded.start));
    const after = graph.sourceText.slice(Math.min(source.end, excluded.end), source.end);
    for (const part of [before, after]) {
      const trimmed = part.replace(/^[\s,;.!?]+|[\s,;.!?]+$/gu, '');
      if (trimmed) retained.push(trimmed);
    }
  }
  return retained.length ? retained.join('; ') : undefined;
}

function hasAdministrationAllowance(schedule: CanonicalScheduleExpr): boolean {
  return ADMINISTRATION_ALLOWANCE_FIELDS.some(field => hasSemanticValue(schedule[field]));
}

/** Timing daughters retain one original administration's finite allowance and
 * ceilings. Anatomical administrations still own separate allowance identities. */
export function sharePartitionedAdministrationAllowance(
  owner: CanonicalScheduleExpr, daughter: CanonicalScheduleExpr,
  sourceId: string, targetIndex?: number, asNeeded = false
): void {
  // PRN frequency is an allowance of the actual administration, even without
  // a finite course count. Every selected timing daughter retains that owner.
  if (!asNeeded && !hasAdministrationAllowance(owner)) return;
  let shared = owner.sharedCount ?? {
    groupId: targetIndex === undefined ? sourceId : `${sourceId}:target:${targetIndex}`,
    count: owner.count, countMax: owner.countMax
  };
  if (!shared.sameAdministration) shared = { ...shared, sameAdministration: true };
  owner.sharedCount = daughter.sharedCount = shared;
  delete owner.count; delete owner.countMax;
  delete daughter.count; delete daughter.countMax;
}

/** A copied target retains the donor's source coordinates inside the
 * recipient segment until the ordinary final projection rebases that segment. */
function conditionTargetInSegment(
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>,
  delta: number
): typeof target {
  return {
    ...target,
    ...(target.sourceActionRanges ? { sourceActionRanges: target.sourceActionRanges.map(range => ({
      ...range, start: range.start + delta, end: range.end + delta
    })) } : {}),
    ...(target.members ? { members: target.members.map(member => conditionTargetInSegment(member, delta)) } : {})
  };
}

function partitionConditionTargetStates(
  states: ParserState[], segments: HpsgSigSegment[], plan: BoundaryPlan,
  target: NonNullable<NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]>,
  donorIndex: number,
  owner = target,
  partitioned?: Set<ParserState>, graphOrigins?: Map<ParserState, number>
): number {
  if (target.members?.some(member => member.site)) {
    for (const member of target.members)
      donorIndex = partitionConditionTargetStates(states, segments, plan, member, donorIndex, owner, partitioned, graphOrigins);
    return donorIndex;
  }
  const targetsAnchors = Boolean(target.when?.length || target.timeOfDay?.length || target.clockRanges?.length);
  if (!target.site && !targetsAnchors) return donorIndex;
  const terminal = planSegmentIndex(plan, segments[donorIndex]);
  const paths = terminal === undefined ? undefined : relationPathsTo(plan, terminal);
  for (let index = 0; index <= donorIndex; index++) {
    if (index !== donorIndex) {
      const member = planSegmentIndex(plan, segments[index]);
      if (member === undefined || !conditionTargetAcceptsPath(target, paths?.get(member))) continue;
    }
    if (target.site) {
      const state = states[index];
      let sites = administrationTargetProjections(state.clauses);
      const whole = state.primaryClause.site;
      if (sites.length === 1 && whole && !matchesConditionTarget(state.primaryClause, target) &&
          equalStructuredValues(whole.spatialRelation, target.site.spatialRelation) &&
          bodySiteSelectionIncludes(whole, target.site)) {
        const members = bilateralBodySiteTargets(whole);
        if (members?.some(site => matchesConditionTarget({ ...state.primaryClause, site }, target))) {
          const dose = state.primaryClause.dose;
          const unitKind = getDoseUnitKind(dose?.unitIdentity ?? dose?.unit);
          if (unitKind === "metric" || unitKind === "biologic_unit") {
            // The paired site owns one measured total. A selected side has no
            // authored share; keep the total and its typed unresolved selector.
            const donorClinical = states[donorIndex].primaryClause.clinicalAdjuncts;
            const sourceTarget = donorClinical?.conditionTarget ?? owner;
            const clinical = state.primaryClause.clinicalAdjuncts ??
              (state.primaryClause.clinicalAdjuncts = {});
            clinical.conditionTarget = {
              ...conditionTargetInSegment(sourceTarget, segments[donorIndex].start - segments[index].start),
              condition: sourceTarget.condition ?? donorClinical?.condition,
              allocationUnresolved: true
            };
            continue;
          }
          state.primaryClause.administrationTargetGroup = {
            coordination: "conjunction", sourceText: whole.text ?? state.input,
            range: whole.range, targets: members
          };
          sites = members;
        }
      }
      if (sites.length > 1 && sites.some(site =>
        matchesConditionTarget({ ...state.primaryClause, site }, target))) {
        const daughters: ParserState[] = [];
        for (const site of sites) {
          const daughter = cloneConditionTargetState(state, graphOrigins);
          Object.assign(daughter.primaryClause,
            projectAdministrationTargetClauses(daughter.clauses, site)[0]);
          daughter.primaryClause.sourceProjectionVerified = false;
          if (index === donorIndex && daughters.length < sites.length - 1) {
            clearPartitionedConditionTarget(daughter, owner);
          }
          // Splitting anatomy creates concurrent daughters just as splitting
          // anchors does. A bound omission belongs to its selected site.
          partitioned?.add(daughter);
          daughters.push(daughter);
        }
        states.splice(index, 1, ...daughters);
        segments.splice(index, 1, ...daughters.map(() => segments[index]));
        donorIndex += daughters.length - 1;
      }
    }
    if (!targetsAnchors) continue;
    const original = states[index], originalSchedule = original.primaryClause.schedule;
    const sourceAlternative = originalSchedule?.eventAlternatives?.length
      ? original.eventAlternativeSource ?? originalSchedule.eventAlternatives[0] : undefined;
    const projections = sourceAlternative && eventAlternativeScheduleProjections(originalSchedule!,
      `partition-count:${segments[index].start}:${segments[index].end}`,
      selectedAdministrationTargetIndex(original.primaryClause), undefined, original.primaryClause.prn?.enabled === true);
    if (sourceAlternative && projections) {
      const matches = projections.map(projection => {
        const anchors = selectedConditionAnchors({ ...original.primaryClause, schedule: projection.schedule }, target);
        return anchors.times.length > 0 || anchors.events.length > 0;
      });
      if (matches.some(Boolean)) {
        const daughters = projections.map((projection, projectionIndex) => {
          const daughter = cloneConditionTargetState(original, graphOrigins, projection.schedule);
          daughter.primaryClause.sourceProjectionVerified = false;
          daughter.eventAlternativeProjection = {
            source: sourceAlternative, alternativeIndex: projection.alternativeIndex,
            alternativeCount: originalSchedule!.eventAlternatives!.length, sourceDays: originalSchedule!.dayOfWeek
          };
          partitioned?.add(daughter);
          if (index === donorIndex) {
            // The final daughter remains the source carrier while binding runs;
            // selected siblings keep their original alternative index and order.
            if (projectionIndex < projections.length - 1) clearPartitionedConditionTarget(daughter, owner);
          }
          return daughter;
        });
        states.splice(index, 1, ...daughters);
        segments.splice(index, 1, ...daughters.map(() => segments[index]));
        donorIndex += daughters.length - 1;
      }
    }
    const state = states[index], schedule = state.primaryClause.schedule;
    if (!schedule || !matchesConditionTarget(state.primaryClause, target)) continue;
    const selected = selectedConditionAnchors(state.primaryClause, target);
    const total = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0);
    const count = selected.times.length + selected.events.length;
    if (!count || count === total) continue;
    const selectedState = cloneConditionTargetState(state, graphOrigins);
    partitioned?.add(state);
    partitioned?.add(selectedState);
    const selectedSchedule = selectedState.primaryClause.schedule!;
    // Retained source describes the unpartitioned anchor set. Neither daughter
    // independently owns replay of that complete source as its current directions.
    state.primaryClause.sourceProjectionVerified = false;
    selectedState.primaryClause.sourceProjectionVerified = false;
    sharePartitionedAdministrationAllowance(schedule, selectedSchedule,
      `partition-count:${segments[index].start}:${segments[index].end}`,
      selectedAdministrationTargetIndex(state.primaryClause), state.primaryClause.prn?.enabled === true);
    selectedSchedule.timeOfDay = selected.times.length ? selected.times : undefined;
    selectedSchedule.when = selected.events.length ? selected.events : undefined;
    const remainingTimes = (schedule.timeOfDay ?? []).filter(clock => selected.times.indexOf(clock) < 0);
    const remainingEvents = (schedule.when ?? []).filter(event => selected.events.indexOf(event) < 0);
    schedule.timeOfDay = remainingTimes.length ? remainingTimes : undefined;
    schedule.when = remainingEvents.length ? remainingEvents : undefined;
    const shareDays = dailyShareDays(schedule) ?? 1;
    if (!state.primaryClause.prn?.enabled && schedule.frequency === total * shareDays) {
      schedule.frequency = (total - count) * shareDays;
      selectedSchedule.frequency = count * shareDays;
      // The daughters own their selected cadence, not the complete source code.
      delete schedule.timingCode;
      delete selectedSchedule.timingCode;
    }
    if (index === donorIndex) clearPartitionedConditionTarget(state, owner);
    states.splice(index + 1, 0, selectedState);
    segments.splice(index + 1, 0, segments[index]);
    if (index <= donorIndex) donorIndex++;
    index++;
  }
  return donorIndex;
}

/** A complete binding may own a selected event daughter cloned from the
 * same source carrier. Other graph occurrences retain their independent wording. */
function markCompleteConditionTargetBinding(clause: CanonicalSigClause): void {
  const clinical = clause.clinicalAdjuncts;
  if (!clinical) return;
  const graph = clause.instructionGraph;
  // Bind the proof to the selected condition/action relation, not every
  // action sharing its graph. Partial nominal matches never gain this proof.
  for (const relation of graph?.relations ?? []) {
    const span = relation.span;
    if (!span || !relationHasGrammarFeature(relation.kind, 'conditionScope') ||
        !clinical.localRanges?.some(range => range.start <= span.start && span.end <= range.end)) continue;
    const frame = graph!.actions[relation.toActionIndex];
    if (frame?.predicate.semanticClass === 'withhold-administration' ||
        frame?.predicate.semanticClass === 'avoidance' && frame.args[0]?.conceptId === 'medication-dose')
      relation.targetBindingComplete = true;
    // A completely bound negative administration may realize its selected
    // reference. Keep the authored uncoded identity; no global product alias
    // or unmatched/partially matched target acquires medication wording.
    if (frame?.polarity !== AdvicePolarity.Negate || frame.predicate.semanticClass !== 'administration') continue;
    relation.targetBindingComplete = true;
    const reference = frame.args.find(argument =>
      argument.role === AdviceArgumentRole.Object && !argument.conceptId && !argument.coding &&
      !argument.relation && !argument.i18n);
    if (!reference || !frame.args.every(argument => argument === reference ||
        argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Duration ||
        argument.role === AdviceArgumentRole.Site && Boolean(argument.coding?.code)) ||
        !frame.args.some(argument => argumentEventTiming(argument))) continue;
    const labels = medicationConditionLexicalFeatures(graph!.sourceLocale)
      .medicationTargetReferences?.get(reference.normalized ?? reference.text);
    if (labels) reference.i18n = { ...labels };
  }
}

/** A local exception subtracts a single named position from each actual
 * option. Wait for a complete, unique match in every option before changing
 * any of them. Split offsets do not turn a shared choice into separate doses. */
export function remainingDosePositions(
  clause: CanonicalSigClause,
  positions: readonly Pick<ParserState, "primaryClause" | "eventAlternativeProjection">[]
): (CanonicalScheduleExpr | undefined)[] | undefined {
  const clinical = clause.clinicalAdjuncts, target = clinical?.conditionTarget;
  if (!clinical || !target?.localException) return;
  if (!positions.length || positions.some(position => !position.primaryClause.schedule)) return;
  const branches = new Map<number | undefined, { matched: number; kept: number }>();
  const subtract = (source: CanonicalSigClause, id?: number) => {
    const schedule = source.schedule!;
    const branch = branches.get(id) ?? { matched: 0, kept: 0 };
    branches.set(id, branch);
    const { times, events } = selectedConditionAnchors(source, target);
    const when = schedule.when?.filter(value => events.indexOf(value) < 0);
    const clocks = schedule.timeOfDay?.filter(value => times.indexOf(value) < 0);
    branch.matched += times.length + events.length;
    branch.kept += (when?.length ?? 0) + (clocks?.length ?? 0);
    return { when: when?.length ? when : undefined, timeOfDay: clocks?.length ? clocks : undefined };
  };
  const result = positions.map(position => {
    const source = position.primaryClause, schedule = source.schedule!;
    const remaining = subtract(source, position.eventAlternativeProjection?.alternativeIndex);
    if (schedule.eventAlternatives?.length) {
      const options = schedule.eventAlternatives.map((option, index) =>
        ({ ...option, when: subtract({ ...source, schedule: option }, index).when }));
      return { ...schedule, ...remaining, eventAlternatives: options.some(option => option.when) ? options : undefined };
    }
    if (!remaining.when && !remaining.timeOfDay) return undefined;
    // A removed Event takes its own lead with it. A clock-only donor's
    // independently supplied offset is not owned by the excluded meal.
    return schedule.when?.length && !remaining.when
      ? { ...schedule, ...remaining, offset: undefined, offsetMin: undefined, offsetMax: undefined }
      : { ...schedule, ...remaining };
  });
  // Independent positions participate in every option. Count them once
  // alongside each option, whether already split or still on one schedule.
  const common = branches.get(undefined);
  if (common) branches.delete(undefined);
  if (!branches.size && (common?.matched !== 1 || !common.kept)) return;
  let retainsOption: boolean | undefined;
  for (const branch of branches.values()) {
    if (branch.matched + (common?.matched ?? 0) !== 1 || !branch.kept && !common?.kept) return;
    // A common clock can survive the removal of all alternatives. Never
    // turn a single empty option into a new unscheduled administration.
    if (retainsOption !== undefined && retainsOption !== !!branch.kept) return;
    retainsOption = !!branch.kept;
  }
  delete clinical.conditionTarget;
  return result;
}

export function scopeMedicationConditionTargets(
  states: ParserState[],
  plan: BoundaryPlan,
  segments: HpsgSigSegment[],
  options?: ParseOptions, graphOrigins?: Map<ParserState, number>
): void {
  // A selected condition target can partition the state list. Hand the
  // remaining traversal to that owner at the first actual donor.
  for (let index = 0; index < states.length; index++) {
    if (states[index].primaryClause.clinicalAdjuncts?.conditionTarget)
      return bindConditionTargets(states, plan, segments, index, options, graphOrigins);
  }
}

function bindConditionTargets(
  states: ParserState[], plan: BoundaryPlan, segments: HpsgSigSegment[],
  first: number, options?: ParseOptions, graphOrigins?: Map<ParserState, number>
): void {
  for (let donorIndex = first; donorIndex < states.length; donorIndex += 1) {
    let donor = states[donorIndex];
    let clinical = donor.primaryClause.clinicalAdjuncts;
    const target = clinical?.conditionTarget;
    if (!target) continue;
    if (target.localException) {
      const schedule = donor.primaryClause.schedule;
      if (schedule && !schedule.timingReference && !schedule.eventAlternatives?.length &&
          schedule.frequencyMax === undefined) {
        // A local daily count can lose one dose only when every original
        // position is accounted for. Leave partial or ranged counts unresolved.
        const count = schedule.frequency;
        if (count !== undefined && (schedule.period !== 1 || schedule.periodUnit !== FhirPeriodUnit.Day ||
            schedule.periodMax !== undefined || schedule.frequencyWithinDay !== undefined ||
            count !== (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0))) continue;
        const retained = remainingDosePositions(donor.primaryClause, [donor])?.[0];
        if (retained) {
          if (count !== undefined) {
            retained.frequency = count - 1;
            delete retained.timingCode;
          }
          donor.primaryClause.schedule = retained;
        }
      }
      continue;
    }
    // A frame's own anchors retain aggregate binding/cardinality; its members
    // retain named-slot coverage. An outer action-frame group has no anchors.
    const targets = target.members && !target.when?.length && !target.timeOfDay?.length && !target.clockRanges?.length
      ? target.members : [target];
    const calendarTarget = Boolean(target.excludedWeekdays?.length || target.excludedDates?.length) ||
      targets.some(member => member.excludedWeekdays?.length || member.excludedDates?.length);
    const predicate = calendarTarget ? undefined : target.condition ?? clinical?.condition;
    // Target ownership does not consume a separate guard on the carrier.
    const consumesClinicalCondition = target.condition === undefined;
    const dayConstant = Boolean(predicate && clinical?.calendarDayCondition &&
      equalStructuredValues(clinical.calendarDayCondition, predicate));
    if (!predicate && !calendarTarget) continue;
    const partitioned = new Set<ParserState>();
    for (const member of targets)
      donorIndex = partitionConditionTargetStates(states, segments, plan, member, donorIndex, member, partitioned, graphOrigins);
    donor = states[donorIndex];
    clinical = donor.primaryClause.clinicalAdjuncts!;
    const terminal = planSegmentIndex(plan, segments[donorIndex]);
    let paths: ReturnType<typeof relationPathsTo> | undefined;
    const bindings: Array<{ target: typeof target; selected: number[] }> = [];
    let unresolved = false;
    for (const member of targets) {
      const explicitTarget = hasExplicitConditionTarget(member);
      // A withholding action with no nominal selector modifies its coordinated
      // dosage group. A bare local condition has no such action.
      const groupHold = !explicitTarget && !calendarTarget && !!member.sourceActionRanges?.length &&
        !target.condition && !staysOnOwnDose(member);
      const connectedTarget = explicitTarget || calendarTarget || groupHold;
      if (connectedTarget && !paths && terminal !== undefined) paths = relationPathsTo(plan, terminal);
      const selected: number[] = [];
      let totals: CanonicalSigClause[] | undefined;
      let opportunities = 0, administrations = 0, consistentOpportunities = true, consistentAdministrations = true;
      let conjunctiveSiteTargets = true;
      let projectedOpportunities: Map<NonNullable<ParserState["eventAlternativeProjection"]>["source"],
        Map<number | undefined, { opportunities: number; administrations: number }>> | undefined;
      for (let index = 0; index <= donorIndex; index += 1) {
        if (!connectedTarget && index !== donorIndex) continue;
        const clause = states[index].primaryClause;
        if (index !== donorIndex) {
          const source = planSegmentIndex(plan, segments[index]);
          const path = source === undefined ? undefined : paths?.get(source);
          if (groupHold) {
            if (!withinDoseGroup(path) || !sameRoute(clause.route, donor.primaryClause.route) ||
                !compatibleMethod(clause.method, donor.primaryClause.method)) continue;
          } else if (!conditionTargetAcceptsPath(member, path)) continue;
        }
        if (!clause.dose && !clause.method && !clause.schedule) continue;
        if (!matchesConditionTarget(clause, member)) {
          const q = clause.clinicalQuantity;
          if (member.dose && clause.dose && q?.dailyTotal && q.dividedDoseCount !== undefined && q.dividedDoseCount > 1 &&
              matchesConditionTarget({ ...clause, dose: { ...q.numerator, unit: clause.dose.unit } }, member))
            (totals ??= []).push(clause);
          continue;
        }
        const siteTargets = unexpandedAdministrationTargets(states[index].clauses);
        const administrationCount = siteTargets?.length ?? 1;
        if (member.quantifier === "both" && conjunctiveSiteTargets && !siteTargets &&
            selectedAdministrationTargetIndex(clause) === undefined) conjunctiveSiteTargets = false;
        let count: number;
        if (member.when?.length || member.timeOfDay?.length || member.clockRanges?.length) {
          const anchors = selectedConditionAnchors(clause, member);
          count = anchors.times.length + anchors.events.length;
          if (!count) continue;
        } else {
          const schedule = clause.schedule;
          const independent = (schedule?.timeOfDay?.length ?? 0) + (schedule?.when?.length ?? 0);
          count = Math.max(1, independent);
          if (member.quantifier === 'both' && schedule?.eventAlternatives?.length) {
            // A bare pair names positions in each selected option. Mutually
            // exclusive branches do not add concurrent administration slots.
            const alternatives = schedule.eventAlternatives;
            count = independent + Math.max(1, alternatives[0].when?.length ?? 0);
            for (let alternative = 1; alternative < alternatives.length; alternative++) {
              if (independent + Math.max(1, alternatives[alternative].when?.length ?? 0) !== count) {
                consistentOpportunities = false;
                break;
              }
            }
          }
        }
        const projection = member.quantifier === "both" ? states[index].eventAlternativeProjection : undefined;
        if (projection) {
          const groups = projectedOpportunities ??= new Map();
          let branches = groups.get(projection.source);
          if (!branches) groups.set(projection.source, branches = new Map());
          const previous = branches.get(projection.alternativeIndex);
          branches.set(projection.alternativeIndex, {
            opportunities: (previous?.opportunities ?? 0) + count,
            administrations: (previous?.administrations ?? 0) + administrationCount
          });
        } else {
          opportunities += count;
          administrations += administrationCount;
        }
        selected.push(index);
      }
      // Earlier selective holds can partition one alternative into several
      // daughters. Independent positions accompany every real branch; they
      // are not another exclusive option.
      if (projectedOpportunities) for (const branches of projectedOpportunities.values()) {
        const independent = branches.get(undefined);
        let positions: number | undefined, targets: number | undefined;
        for (const [alternative, count] of branches) {
          if (alternative === undefined) continue;
          if (positions !== undefined && positions !== count.opportunities) consistentOpportunities = false;
          if (targets !== undefined && targets !== count.administrations) consistentAdministrations = false;
          positions ??= count.opportunities;
          targets ??= count.administrations;
        }
        opportunities += (independent?.opportunities ?? 0) + (positions ?? 0);
        // The fallback counts actual targets in one selected option too. Two
        // exclusive projection rows do not create a second administration.
        administrations += (independent?.administrations ?? 0) + (targets ?? 0);
      }
      // Selection is complete across the related regimen. A missing dose or
      // site target is unresolved just like a missing named clock.
      // A pair of clocks and a pair of conjunctive sites are alternative
      // antecedents of 'both', not a multiplied Cartesian administration count.
      if (!selected.length) {
        // A warning naming a divided total does not select a single visit.
        // Preserve the typed amount and cadence for review on its owner only.
        if (totals) for (const clause of totals) {
          if (clause.schedule) {
            clause.provisionalSchedule = clause.schedule;
            delete clause.schedule;
          }
          (clause.clinicalAdjuncts ??= {}).conditionTarget = { ...member, condition: predicate, allocationUnresolved: true };
        }
        unresolved = true;
        continue;
      }
      // Two explicitly coordinated site doses are also a pair. Each can
      // have its own clocks. A split calendar row or exclusive choice
      // supplies no evidence of a second concurrent site.
      if (member.quantifier === "both" && !conjunctiveSiteTargets && administrations === 2 &&
          selected.length === 2 && !projectedOpportunities && paths) {
        const [left, right] = selected;
        const source = planSegmentIndex(plan, segments[left]);
        const edge = source === undefined ? undefined : paths.get(source)?.[0];
        if (edge?.kind === "coordination" && edge.connectorKind === "conjunction" &&
            edge.to === planSegmentIndex(plan, segments[right])) {
          const first = states[left].primaryClause, second = states[right].primaryClause;
          conjunctiveSiteTargets = Boolean(first.dose && second.dose && targetKey(first) && targetKey(second) &&
            !sameSite(first.site, second.site));
        }
      }
      if (member.quantifier === 'both' && (!consistentOpportunities || opportunities !== 2) &&
          (!conjunctiveSiteTargets || !consistentAdministrations || administrations !== 2)) {
        unresolved = true;
        // A source-named pair may retain its one unambiguous match while the
        // other named slot is missing. Outer groups and excessive selections
        // still require the ordinary pair cardinality.
        const namedPair = member.members?.length === 2 && member.members.every(selector =>
          !selector.members?.length && Boolean(selector.when?.length ||
            selector.timeOfDay?.length || selector.clockRanges?.length));
        if (!namedPair || opportunities !== 1 || administrations !== 1) continue;
      }
      // A partially matched nominal union keeps every valid binding while
      // reporting any source-named slot without an eligible supplied anchor.
      if (member.members?.some(selector => !selected.some(index => {
        const anchors = selectedConditionAnchors(states[index].primaryClause, selector);
        return anchors.times.length > 0 || anchors.events.length > 0;
      }))) unresolved = true;
      bindings.push({ target: member, selected });
    }
    if (!bindings.length && !unresolved) {
      // Unmatched quantified prohibitions stay with their own actions.
      // Independent administration exclusions are not owned by this target.
      if (predicate && consumesClinicalCondition) {
        delete clinical.condition;
        delete clinical.calendarDayCondition;
      }
      if (!clinical.conditionTarget?.allocationUnresolved) delete clinical.conditionTarget;
      continue;
    }
    if (!unresolved && bindings.length && !target.hasUnconsumedSource &&
        !targets.some(member => member.hasUnconsumedSource)) {
      // Binding supplies the complete per-action ownership before any graph
      // daughter is pruned. Shared guards and later advice are independent.
      const actionOwners = new Map<string, { target: typeof target; selected: Set<number> }>();
      for (const binding of bindings) for (const range of binding.target.sourceActionRanges ?? []) {
        const key = `${range.start}:${range.end}`;
        const owner = actionOwners.get(key) ?? {
          target: { ...binding.target, sourceActionRanges: [range] }, selected: new Set<number>()
        };
        for (const index of binding.selected) owner.selected.add(index);
        actionOwners.set(key, owner);
      }
      for (const owner of actionOwners.values()) for (let index = 0; index <= donorIndex; index++) {
        if (partitioned.has(states[index]) && segments[index] === segments[donorIndex] &&
            !owner.selected.has(index)) {
          const projection = states[index].eventAlternativeProjection;
          let exclusiveAlternative = false;
          if (projection?.alternativeIndex !== undefined) for (const selectedIndex of owner.selected) {
            const selected = states[selectedIndex].eventAlternativeProjection;
            if (selected?.source !== projection.source || selected.alternativeIndex === undefined) continue;
            // Concurrent positions retain their shared option identity after
            // target partitioning; they are not an alternative to their sibling.
            if (selected.alternativeIndex === projection.alternativeIndex) {
              exclusiveAlternative = false;
              break;
            }
            exclusiveAlternative = true;
          }
          retainDirectionsOutsideWithholding(states[index].primaryClause, owner.target,
            exclusiveAlternative ||
            [...actionOwners.values()].some(other => other.selected.has(index)), options);
        }
      }
      markCompleteConditionTargetBinding(donor.primaryClause);
      for (const binding of bindings) for (const index of binding.selected) {
        if (index !== donorIndex && partitioned.has(states[index]) && segments[index] === segments[donorIndex])
          markCompleteConditionTargetBinding(states[index].primaryClause);
      }
    }
    if (unresolved) {
      const note = 'Unresolved medication-condition target: confirm which administration the instruction refers to.';
      if (donor.warnings.indexOf(note) < 0) donor.warnings.push(note);
    }
    if (!bindings.length) {
      // The nominal reference has no unique binding in the available regimen.
      // Keep the original instruction and target reference available for
      // editing, but do not claim an executable predicate on the wrong daughter.
      if (predicate) {
        target.condition = predicate;
        if (consumesClinicalCondition) {
          delete clinical.condition;
          delete clinical.calendarDayCondition;
        }
      }
      const graph = donor.primaryClause.instructionGraph;
      // A lone "but" joins the two directions; it is no wording left to keep.
      const understood = graph && (graph.coverage?.complete || graph.opaqueSpans?.length &&
        graph.opaqueSpans.every(span => ACTION_DISCOURSE_CONNECTORS.has(span.text.trim().toLowerCase())));
      if (!graph || !understood) {
        donor.primaryClause.patientInstruction = donor.primaryClause.patientInstruction ?? donor.input;
      } else if (predicate && donor.primaryClause.patientInstruction === undefined) {
        // Complete action coverage does not resolve its clinical qualifier.
        // A condition span that owns the action retains that whole instruction,
        // without copying the separate standing administration into it.
        const instructions: string[] = [];
        for (const item of clinical.evidence ?? []) {
          if (item.clinicalKind !== 'condition') continue;
          for (const span of item.spans) {
            if (span.text && graph.actions.some(action =>
              span.start <= action.span.start && action.span.end <= span.end) &&
              instructions.indexOf(span.text) < 0) instructions.push(span.text);
          }
        }
        if (instructions.length) donor.primaryClause.patientInstruction = instructions.join('; ');
      }
      continue;
    }
    if (predicate && consumesClinicalCondition) {
      delete clinical.condition;
      delete clinical.calendarDayCondition;
    }
    if (!clinical.conditionTarget?.allocationUnresolved) delete clinical.conditionTarget;
    for (const binding of bindings) {
      const excludedWeekdays = binding.target.excludedWeekdays;
      const excludedDates = binding.target.excludedDates;
      const sharedWeekdays = binding.target === target ? undefined : target.excludedWeekdays;
      const sharedDates = binding.target === target ? undefined : target.excludedDates;
      for (const index of binding.selected) {
        const recipient = states[index].primaryClause;
        const adjunct = recipient.clinicalAdjuncts ?? (recipient.clinicalAdjuncts = {});
        // The selected bounded instruction remains human-readable advice.
        // Its nominal can bind without inventing an indefinite dose condition.
        if (predicate && !binding.target.durationBounded) {
          composeMedicationCondition(adjunct, predicate, dayConstant);
        }
        if (!binding.target.durationBounded && (excludedWeekdays?.length || sharedWeekdays?.length)) {
          adjunct.excludedWeekdays = [...new Set([...(adjunct.excludedWeekdays ?? []),
            ...(excludedWeekdays ?? []), ...(sharedWeekdays ?? [])])];
          if (recipient.schedule) {
            const days = recipient.schedule.dayOfWeek ?? [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday,
              FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday, FhirDayOfWeek.Sunday];
            const remaining = days.filter(day => adjunct.excludedWeekdays!.indexOf(day) < 0);
            recipient.schedule.dayOfWeek = remaining.length ? remaining : days;
          }
        }
        if (!binding.target.durationBounded && (excludedDates?.length || sharedDates?.length)) adjunct.excludedDates = [...new Set([
          ...(adjunct.excludedDates ?? []), ...(excludedDates ?? []), ...(sharedDates ?? [])
        ])];
        if (index === donorIndex) continue;
        const evidence = (clinical.evidence ?? []).map(item =>
          shiftEvidenceToRecipient(item, segments[donorIndex].start, segments[index].start)
        );
        adjunct.evidence = [...(adjunct.evidence ?? [])];
        for (const item of evidence) appendEvidence(adjunct.evidence, item);
      }
    }
  }
}

/**
 * Apply licensed coordination scope to canonical clause semantics. FHIR is
 * intentionally absent here: every downstream representation is lowered from
 * the resulting canonical schedule/PRN semantics, making this the single
 * semantic source.
 */
/** Resolve an explicitly typed calendar-day complement against its adjacent
 * source antecedent, retaining unknown references as editable instructions.
 * @param states Already parsed source clauses, before any FHIR projection.
 * @param plan Typed boundary relations between the source administrations.
 * @param applications Shared provenance record for performed operations.
 */
function resolveWeekdayComplements(
  states: readonly CoordinatedClauseState[],
  plan: BoundaryPlan,
  applications: CoordinationScopeApplication[]
): void {
  const domain = [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
    FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday, FhirDayOfWeek.Sunday];
  for (const relation of plan.relations) {
    if (relation.kind !== 'coordination' && relation.kind !== 'independent') continue;
    const leftSegment = plan.segments[relation.from], rightSegment = plan.segments[relation.to];
    if (!leftSegment || !rightSegment) continue;
    const left = exactClauseState(states, leftSegment.start, leftSegment.end)?.state.primaryClause;
    const right = exactClauseState(states, rightSegment.start, rightSegment.end)?.state.primaryClause;
    const recipient = right?.schedule, donor = left?.schedule;
    if (!right || recipient?.timingReference !== 'previous-weekday-complement' ||
        donor?.calendarEvents?.length || recipient.dayOfWeek?.length) continue;
    const dayCondition = left?.clinicalAdjuncts?.calendarDayCondition;
    if (dayCondition && !donor?.dayOfWeek?.length) {
      const members: MedicationCondition[] = [cloneStructuredValue(dayCondition)];
      let previous = relation.from;
      const visited = new Set<number>();
      // Consecutive activity-day alternatives form the antecedent union. Only
      // source-typed calendar predicates participate, never arbitrary guards.
      while (!visited.has(previous)) {
        visited.add(previous);
        const edge = plan.relations.find(candidate => candidate.to === previous);
        if (!edge || (edge.kind !== 'coordination' && edge.kind !== 'independent')) break;
        const segment = plan.segments[edge.from];
        if (!segment) break;
        const prior = exactClauseState(states, segment.start, segment.end)?.state.primaryClause;
        const membership = prior?.clinicalAdjuncts?.calendarDayCondition;
        if (!membership || prior.schedule?.dayOfWeek?.length ||
            prior.schedule?.calendarEvents?.length || prior.schedule?.timingReference) break;
        if (!members.some(member => equalStructuredValues(member, membership))) {
          members.push(cloneStructuredValue(membership));
        }
        previous = edge.from;
      }
      const domain: MedicationCondition = members.length === 1 ? members[0] :
        { kind: 'any', conditions: members };
      const complement: MedicationCondition = domain.kind === 'not'
        ? cloneStructuredValue(domain.condition) : { kind: 'not', condition: domain };
      const clinical = right.clinicalAdjuncts ?? (right.clinicalAdjuncts = {});
      clinical.condition = clinical.condition && !equalStructuredValues(clinical.condition, complement)
        ? { kind: 'all', conditions: [clinical.condition, complement] } : complement;
      clinical.calendarDayCondition = cloneStructuredValue(complement);
      delete recipient.timingReference;
      right.additionalInstructions = right.additionalInstructions?.filter(instruction =>
        !instruction.evidence?.some(item =>
          (item.scheduleFields?.indexOf('timingReference') ?? -1) >= 0));
      const fields: ScheduleSemanticField[] = ['timingReference'];
      const rule = 'hpsg.cx.coordination.calendar-condition-complement';
      const evidence: CanonicalEvidence = { rule, spans: [], scheduleFields: fields,
        note: 'The remaining activity days are the Boolean complement of source-typed calendar membership.' };
      right.evidence.push(evidence);
      clinical.evidence = [...(clinical.evidence ?? []), evidence];
      applications.push({ rule, from: relation.from, to: relation.to, fields });
      continue;
    }
    if (!donor?.dayOfWeek?.length) continue;
    const antecedent = new Set(donor.dayOfWeek);
    let previous = relation.from;
    const visited = new Set<number>();
    // "MWF ..., Tuesday ..., other days ..." refers to the union of the
    // explicitly enumerated alternatives in this same treatment phase.
    while (!visited.has(previous)) {
      visited.add(previous);
      const edge = plan.relations.find(candidate => candidate.to === previous);
      if (!edge || (edge.kind !== 'coordination' && edge.kind !== 'independent')) break;
      const segment = plan.segments[edge.from];
      if (!segment) break;
      const prior = exactClauseState(states, segment.start, segment.end)?.state.primaryClause.schedule;
      if (!prior?.dayOfWeek?.length || prior.calendarEvents?.length || prior.timingReference) break;
      for (const day of prior.dayOfWeek) antecedent.add(day);
      previous = edge.from;
    }
    const days = domain.filter(day => !antecedent.has(day));
    // Empty complements do not license a default-every-day recurrence.
    if (!days.length) continue;
    // A weekday complement selects days without supplying an independent cadence.
    recipient.dayOfWeek = days;
    delete recipient.timingReference;
    right.additionalInstructions = right.additionalInstructions?.filter(instruction =>
      !instruction.evidence?.some(item =>
        (item.scheduleFields?.indexOf('timingReference') ?? -1) >= 0));
    const fields: ScheduleSemanticField[] = ['dayOfWeek', 'timingReference'];
    const rule = 'hpsg.cx.coordination.weekday-set-complement';
    const evidence: CanonicalEvidence = { rule, spans: [], scheduleFields: fields,
      note: 'The explicitly named remaining weekdays are the calendar-domain complement of the adjacent source weekday set.' };
    right.evidence.push(evidence);
    recipient.evidence = [...(recipient.evidence ?? []), evidence];
    applications.push({ rule, from: relation.from, to: relation.to, fields });
  }
}

function hasCalendarDomain(clause: CanonicalSigClause): boolean {
  return Boolean(clause.schedule?.dayOfWeek?.length ||
    clause.clinicalAdjuncts?.calendarDayCondition) &&
    !clause.schedule?.calendarEvents?.length && !clause.schedule?.timingReference;
}

/** Bind only an omitted clock of parallel calendar-domain dose alternatives. */
function inheritCalendarClockEllipses(
  states: readonly CoordinatedClauseState[], plan: BoundaryPlan, source: string,
  applications: CoordinationScopeApplication[]
): void {
  for (const relation of plan.relations) {
    if (relation.kind !== 'coordination' && relation.kind !== 'independent') continue;
    const segment = plan.segments[relation.to];
    if (!segment) continue;
    const right = exactClauseState(states, segment.start, segment.end);
    const recipient = right?.state.primaryClause;
    if (!right || !recipient || !hasCalendarDomain(recipient) ||
        hasEvidence(recipient, 'method')) continue;
    const schedule = recipient.schedule;
    const hasLocalClock = Boolean(schedule && (
      schedule.timeOfDay?.length || schedule.when?.length || schedule.activityTiming?.length ||
      schedule.eventAlternatives?.length || schedule.clockWindow || schedule.eventWindow || schedule.calendarEvents?.length ||
      schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined ||
      schedule.administrationOffsetMinutes !== undefined || schedule.timingCode ||
      (schedule.frequency ?? 0) > 1 || (schedule.frequencyMax ?? 0) > 1 ||
      schedule.periodUnit === FhirPeriodUnit.Second || schedule.periodUnit === FhirPeriodUnit.Minute ||
      schedule.periodUnit === FhirPeriodUnit.Hour
    ));
    if (hasLocalClock) continue;
    const donors: CoordinatedClauseState[] = [];
    const visited = new Set<number>();
    let previous = relation.from;
    while (!visited.has(previous)) {
      visited.add(previous);
      const priorSegment = plan.segments[previous];
      const prior = priorSegment && exactClauseState(states, priorSegment.start, priorSegment.end);
      if (!prior || !hasCalendarDomain(prior.state.primaryClause)) break;
      donors.push(prior);
      const edge = plan.relations.find(candidate => candidate.to === previous);
      if (!edge || (edge.kind !== 'coordination' && edge.kind !== 'independent')) break;
      previous = edge.from;
    }
    if (!donors.length) continue;
    const clauses = donors.map(item => item.state.primaryClause);
    let calendarAlternatives = false;
    if (recipient.schedule?.dayOfWeek?.length &&
        clauses.every(clause => Boolean(clause.schedule?.dayOfWeek?.length))) {
      const antecedentDays = new Set<FhirDayOfWeek>();
      for (const clause of clauses) {
        for (const day of clause.schedule!.dayOfWeek!) antecedentDays.add(day);
      }
      calendarAlternatives = recipient.schedule.dayOfWeek.every(day => !antecedentDays.has(day));
    } else {
      const membership = recipient.clinicalAdjuncts?.calendarDayCondition;
      const members: MedicationCondition[] = [];
      for (const clause of clauses) {
        const value = clause.clinicalAdjuncts?.calendarDayCondition;
        if (value && !members.some(member => equalStructuredValues(member, value))) members.push(value);
      }
      if (membership && clauses.every(clause => clause.clinicalAdjuncts?.calendarDayCondition)) {
        const antecedent: MedicationCondition = members.length === 1 ? members[0] :
          { kind: 'any', conditions: members };
        calendarAlternatives = membership.kind === 'not' && equalStructuredValues(membership.condition, antecedent) ||
          antecedent.kind === 'not' && equalStructuredValues(antecedent.condition, membership);
      }
    }
    const donorClocks: Array<string | undefined> = [];
    for (const clause of clauses) {
      donorClocks.push(...(clause.schedule?.timeOfDay?.length ? clause.schedule.timeOfDay : [undefined]));
    }
    const selected = selectHpsgCalendarClockEllipsisConstruction({
      relation, adjacent: relation.to === relation.from + 1, calendarAlternatives,
      compatibleAdministration: Boolean(recipient.dose && !recipient.prn?.enabled && clauses.every(clause =>
        clause.dose && !clause.prn?.enabled && compatibleMethod(clause.method, recipient.method) &&
        (!clause.route || !recipient.route || sameRoute(clause.route, recipient.route)) &&
        (!clause.site || !recipient.site || sameSite(clause.site, recipient.site)))),
      omittedHead: !hasEvidence(recipient, 'method'), omittedClock: !hasLocalClock,
      donorClocks
    });
    if (!selected) continue;
    const target = recipient.schedule ?? (recipient.schedule = {});
    target.timeOfDay = [...selected.timeOfDay];
    const donor = donors[0];
    const inherited = sourceScheduleEvidence(donor.state.primaryClause,
      new Set<ScheduleFeatureGroup>(['recurrence']))
      .filter(item => (item.scheduleFields?.indexOf('timeOfDay') ?? -1) >= 0)
      .map(item => shiftEvidenceToRecipient({ ...item, scheduleFields: ['timeOfDay'] }, donor.start, right.start));
    const evidence: CanonicalEvidence = { rule: selected.id,
      spans: [{ start: relation.range.start - right.start, end: relation.range.end - right.start,
        text: source.slice(relation.range.start, relation.range.end) }],
      scheduleFields: ['timeOfDay'],
      note: 'Parallel calendar alternatives share their unique source clock when the recipient omits its head and clock.' };
    target.evidence = [...(target.evidence ?? [])];
    for (const item of [...inherited, evidence]) {
      appendEvidence(target.evidence, cloneEvidence(item));
      appendEvidence(recipient.evidence, cloneEvidence(item));
    }
    applications.push({ rule: selected.id, from: states.indexOf(donor), to: states.indexOf(right), fields: ['timeOfDay'] });
  }
}

/** Share the already typed fronted predicate through a selected coordination.
 * Its original source stays distinct from a recipient's additional local guard. */
function scopeFrontedMedicationCondition(
  origin: CoordinatedClauseState, right: CoordinatedClauseState,
  relation: BoundaryRelation, source: string, rule: string
): boolean {
  const donor = origin.state.primaryClause, recipient = right.state.primaryClause;
  const clinical = donor.clinicalAdjuncts;
  if (!clinical?.condition || clinical.conditionTarget ||
      relation.kind !== 'coordination' ||
      relation.semanticLicense !== 'dose-continuation' && relation.semanticLicense !== 'target-transition' &&
      relation.semanticLicense !== 'event-timing-ellipsis' && relation.semanticLicense !== 'additive-timing' ||
      hasEvidence(recipient, 'method') && relation.semanticLicense !== 'additive-timing' ||
      !isFrontedEvidence(donor, 'condition')) return false;
  const target = recipient.clinicalAdjuncts ?? (recipient.clinicalAdjuncts = {});
  composeMedicationCondition(target, clinical.condition, Boolean(clinical.calendarDayCondition &&
    equalStructuredValues(clinical.calendarDayCondition, clinical.condition)));
  target.evidence ??= [];
  for (const item of clinical.evidence ?? []) {
    if (item.clinicalKind !== 'condition') continue;
    const inherited = shiftEvidenceToRecipient(item, origin.start, right.start);
    appendEvidence(target.evidence, inherited);
    appendEvidence(recipient.evidence, inherited);
  }
  appendEvidence(recipient.evidence, {
    rule,
    spans: [{ start: relation.range.start - right.start, end: relation.range.end - right.start,
      text: source.slice(relation.range.start, relation.range.end) }],
    note: 'The source-fronted predicate scopes this coordinated administration consequent.'
  });
  return true;
}

/** Weekdays that each carry the whole daily position set: one for a daily
 * cadence, the selected days for a weekly recurrence counted over them. */
function dailyShareDays(schedule: CanonicalScheduleExpr): number | undefined {
  if (schedule.periodUnit === FhirPeriodUnit.Day) return schedule.period === 1 ? 1 : undefined;
  return schedule.periodUnit === FhirPeriodUnit.Week ? schedule.dayOfWeek?.length || undefined : undefined;
}

/** One fixed daily cadence is partitioned only by its complete typed positions.
 * A selected alternative contributes one daughter beside the independent set. */
function partitionCoordinatedDailyMealCadence(
  schedule: CanonicalScheduleExpr, daughters: readonly CanonicalScheduleExpr[],
  alternativeStart?: number
): number[] | undefined {
  const days = dailyShareDays(schedule);
  const perDay = (schedule.frequency ?? 0) / (days ?? 1);
  if (daughters.length < 2 || !days || !Number.isInteger(perDay) || perDay < 2 ||
      schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      schedule.frequencyWithinDay !== undefined || schedule.timingText) return undefined;
  const events = new Set<NonNullable<CanonicalScheduleExpr['when']>[number]>();
  let clocks: Set<string> | undefined;
  const shares: number[] = [];
  let total = 0, hasAlternative = false;
  for (let index = 0; index < daughters.length; index++) {
    const local = daughters[index];
    if (local.clockWindow || local.eventWindow || local.activityTiming?.length || local.eventAlternatives)
      return undefined;
    if (alternativeStart !== undefined && index < alternativeStart) {
      // An independent daughter can carry both clocks and named events.
      // Count each once before assigning the remainder to each option.
      const rawCount = inferDailyOccurrenceCount({ timeOfDay: local.timeOfDay, when: local.when },
        { includeTimesPerDaySummary: true });
      if (!rawCount || rawCount !== (local.timeOfDay?.length ?? 0) + (local.when?.length ?? 0)) return undefined;
      const qualified = local.offset === undefined && local.offsetMin === undefined && local.offsetMax === undefined &&
        local.timeOfDay?.length && local.when?.length
        ? local.when.filter(event => local.timeOfDay!.some(clock =>
            event === EventTiming["Before Sleep"] ? isSingleDailyClockAnchor(event, clock) : positionQualifiesClock(event, clock)
          )).length
        : 0;
      const count = rawCount - qualified;
      if (count < 1) return undefined;
      for (const clock of local.timeOfDay ?? []) {
        const normalized = normalizeClock(clock);
        if (!normalized || clocks?.has(normalized)) return undefined;
        (clocks ??= new Set()).add(normalized);
      }
      for (const event of local.when ?? []) {
        if (events.has(event)) return undefined;
        events.add(event);
      }
      total += count;
      shares.push(count);
      continue;
    }
    if (alternativeStart !== undefined && index >= alternativeStart &&
        !local.when?.length && !local.timeOfDay?.length) {
      const option = schedule.eventAlternatives?.[index - alternativeStart];
      if (!option || option.when?.length !== 0 || option.count !== undefined) return undefined;
      shares.push(0);
      continue;
    }
    if (!local.when?.length || local.timeOfDay?.length) return undefined;
    if (alternativeStart === undefined) {
      if (!sameAnchorScheduleContext(schedule, local)) return undefined;
      for (const event of local.when) {
        if (!isSpecificMealTimingEvent(event) || events.has(event)) return undefined;
        events.add(event);
      }
      total += local.when.length;
    } else {
      const option = schedule.eventAlternatives?.[index - alternativeStart];
      if (!option || option.count !== undefined) return undefined;
      for (let position = 0; position < local.when.length; position++) {
        const event = local.when[position];
        if (!isSpecificMealTimingEvent(event) || events.has(event) ||
            local.when.indexOf(event) !== position) return undefined;
      }
      // Every surviving option must account for the same remaining authored positions.
      if (total + local.when.length !== perDay) return undefined;
      hasAlternative = true;
    }
    shares.push(local.when.length);
  }
  if (alternativeStart === undefined ? total !== perDay : !hasAlternative) return undefined;
  return shares;
}

/** Preserve the original licensed-conjunction evidence and local PRN scope. */
function scopeCoordinatedDailyMealCadence(
  members: readonly CoordinatedClauseState[], rule: string,
  states: readonly CoordinatedClauseState[], applications: CoordinationScopeApplication[]
): void {
  const origin = members[0], owner = origin.state.primaryClause, schedule = owner.schedule;
  if (!schedule || members.length < 2) return;
  const anchor = scheduleGroupEvidenceBounds(owner, 'eventAnchor');
  if (!anchor) return;
  const cadenceEvidence = owner.evidence.filter(item =>
    item.scheduleFields?.indexOf('frequency') !== undefined &&
    item.scheduleFields.indexOf('frequency') >= 0 && item.spans.length > 0 &&
    item.spans.every(span => span.start >= 0 && span.end <= anchor.start));
  if (!cadenceEvidence.length) return;
  const daughters: CanonicalScheduleExpr[] = [];
  for (const member of members) {
    const clause = member.state.primaryClause;
    if (!clause.schedule || clause.prn?.enabled) return;
    daughters.push(clause.schedule);
  }
  const shares = partitionCoordinatedDailyMealCadence(schedule, daughters);
  if (!shares) return;
  const fields: CanonicalScheduleSemanticField[] = ['frequency', 'period', 'periodUnit', 'timingCode'];
  for (let index = 0; index < members.length; index++) {
    const member = members[index], clause = member.state.primaryClause, local = clause.schedule!;
    local.frequency = shares[index] * (dailyShareDays(schedule) ?? 1);
    local.period = schedule.period;
    local.periodUnit = schedule.periodUnit;
    delete local.timingCode;
    clause.sourceProjectionVerified = false;
    const spans: CanonicalEvidence['spans'] = [];
    for (const item of cadenceEvidence) {
      for (const span of item.spans) {
        spans.push({
          ...span, start: span.start + origin.start - member.start,
          end: span.end + origin.start - member.start
        });
      }
    }
    const evidence: CanonicalEvidence = {
      rule,
      spans,
      scheduleFields: fields,
      note: 'The exact daily cadence scopes over the complete conjunctive meal set; each timing daughter owns its selected share.'
    };
    local.evidence = [...(local.evidence ?? [])];
    appendEvidence(local.evidence, cloneEvidence(evidence));
    appendEvidence(clause.evidence, evidence);
    if (member !== origin) applications.push({
      rule, from: states.indexOf(origin), to: states.indexOf(member), fields
    });
  }
}

export function applyCoordinatedCadenceScopes(
  states: readonly CoordinatedClauseState[],
  plan: BoundaryPlan,
  source: string
): CoordinationScopeApplication[] {
  const applications: CoordinationScopeApplication[] = [];
  resolveWeekdayComplements(states, plan, applications);
  inheritCalendarClockEllipses(states, plan, source, applications);
  materializeOrdinalWeekStageDurations(states, plan);
  for (const item of states) {
    materializeTypedContinueCourseDuration(item.state.primaryClause);
  }
  // Allocate only when a shared fronted predicate actually traverses a relation.
  let frontedConditionOrigins: Map<number, { state: CoordinatedClauseState; member: number }> | undefined;
  // An OTHERWISE predicate belongs to its licensed consequent, independently
  // of any daughter-local predicate or whether a daughter repeats the method.
  let alternateConditionOrigins: Map<number, BoundaryRelation> | undefined;
  // Collect only already licensed event-ellipsis chains, never stage membership.
  let eventCadencePartitions: Map<number, { members: CoordinatedClauseState[]; rule: string }> | undefined;
  const inheritedAdministrationSegments = new Set<number>();
  for (const relation of plan.relations) {
    if (relation.semanticLicense === 'dose-continuation' || relation.semanticLicense === 'event-timing-ellipsis') {
      inheritedAdministrationSegments.add(relation.to);
    }
  }
  const passes: Array<{ direction: 'trailing' | 'leading'; indices: number[] }> = [{
    direction: 'trailing',
    indices: plan.relations.map((_relation, index) => index).reverse()
  }, {
    direction: 'leading',
    indices: plan.relations.map((_relation, index) => index)
  }];
  for (const pass of passes) {
    for (const index of pass.indices) {
    const relation = plan.relations[index];
    const leftSegment = plan.segments[relation.from];
    const rightSegment = plan.segments[relation.to];
    if (!leftSegment || !rightSegment) continue;
    const left = exactClauseState(states, leftSegment.start, leftSegment.end);
    const right = exactClauseState(states, rightSegment.start, rightSegment.end);
    if (!left || !right) continue;
    if (pass.direction === 'leading' && relation.complementCondition) {
      const clause = right.state.primaryClause;
      composeMedicationCondition(clause.clinicalAdjuncts ?? (clause.clinicalAdjuncts = {}),
        relation.complementCondition, Boolean(relation.complementDayConstant));
      (alternateConditionOrigins ?? (alternateConditionOrigins = new Map())).set(relation.to, relation);
    }
    // Ordinary OR can share a trailing adjunct. An explicit conditional
    // alternative instead begins a separately scoped administration branch.
    if (pass.direction === 'trailing' && relation.complementCondition) continue;

    const selected = selectHpsgCoordinationScopeConstruction(factsFor(
      relation, left, right, inheritedAdministrationSegments.has(relation.from)
    ));
    let frontedConditionShared = false;
    if (selected && pass.direction === 'leading') {
      const selectedOrigin = frontedConditionOrigins?.get(relation.from);
      const origin = selectedOrigin?.state ?? left;
      if (scopeFrontedMedicationCondition(origin, right, relation, source, selected.semantic.construction.id)) {
        frontedConditionShared = true;
        const ownership = selectedOrigin ?? { state: origin, member: relation.from };
        (frontedConditionOrigins ?? (frontedConditionOrigins = new Map())).set(relation.to, ownership);
        applications.push({ rule: selected.semantic.construction.id,
          from: states.indexOf(origin), to: states.indexOf(right), fields: ['condition'],
          frontedCondition: { origin: ownership.member, member: relation.to } });
      }
    }
    // The selected relation owns membership of this consequent: conjunction
    // keeps its administrations together, disjunction retains its choices.
    // Independent instructions, phase sequences and new conditional branches stop it.
    if (pass.direction === 'leading' && !relation.complementCondition &&
        relation.to === relation.from + 1 &&
        (relation.kind === 'coordination' && relation.connectorKind === 'conjunction' ||
         relation.kind === 'alternative' && relation.connectorKind === 'disjunction')) {
      const origin = alternateConditionOrigins?.get(relation.from);
      if (origin?.complementCondition) {
        // A shared fronted predicate already contains this branch condition.
        // Otherwise carry only the branch predicate, not the left local guard.
        if (!frontedConditionShared) {
          const clause = right.state.primaryClause;
          composeMedicationCondition(clause.clinicalAdjuncts ?? (clause.clinicalAdjuncts = {}),
            origin.complementCondition, Boolean(origin.complementDayConstant));
          applications.push({ rule: relation.rule, from: states.indexOf(left),
            to: states.indexOf(right), fields: ['condition'] });
        }
        alternateConditionOrigins!.set(relation.to, origin);
      }
    }
    if (!selected) continue;
    const eventAndCourseEllipsis = selected.semantic.construction.operation ===
      'inherit-event-timing-and-share-trailing-course-duration';
    const eventEllipsis = selected.semantic.construction.operation === 'inherit-event-timing-administration' ||
      eventAndCourseEllipsis;
    const headAndCourseEllipsis = selected.semantic.construction.operation ===
      'inherit-administration-head-and-share-trailing-course-duration';
    const headEllipsis = selected.semantic.construction.operation === 'inherit-administration-head' ||
      headAndCourseEllipsis;
    if (eventEllipsis || headEllipsis) {
      const additive = relation.semanticLicense === 'additive-timing';
      if (eventEllipsis && !additive && relation.kind === 'coordination') {
        const owner = pass.direction === 'trailing' ? right : left;
        const daughter = pass.direction === 'trailing' ? left : right;
        const ownerSchedule = owner.state.primaryClause.schedule;
        const daughterSchedule = daughter.state.primaryClause.schedule;
        // A licensed omitted event head partitions one administration. Two
        // independently authored allowances remain local, even when equal.
        if (ownerSchedule && daughterSchedule &&
            (hasAdministrationAllowance(ownerSchedule) || owner.state.primaryClause.prn?.enabled) &&
            !hasAdministrationAllowance(daughterSchedule)) {
          for (const field of ['occurrenceCap', 'maxDosePerPeriod', 'maxDosePerAdministration'] as const) {
            const value = ownerSchedule[field];
            if (value) Object.assign(daughterSchedule, { [field]: cloneScheduleField(ownerSchedule, field) });
          }
          sharePartitionedAdministrationAllowance(ownerSchedule, daughterSchedule,
            `partition-count:${left.start}:${right.end}`,
            selectedAdministrationTargetIndex(left.state.primaryClause), owner.state.primaryClause.prn?.enabled === true);
          owner.state.primaryClause.sourceProjectionVerified = false;
          daughter.state.primaryClause.sourceProjectionVerified = false;
          applications.push({ rule: selected.semantic.construction.id,
            from: states.indexOf(owner), to: states.indexOf(daughter), fields: ['sharedCount'] });
        }
      }
      // Heads flow left-to-right; a shared right-edge course flows right-to-left.
      // Keep these independent so an N-way dose list inherits its final bound
      // through every licensed daughter, not only the last adjacent pair.
      if (pass.direction === 'leading') {
        const donor = left.state.primaryClause;
        const recipient = right.state.primaryClause;
        if (eventEllipsis && !additive && relation.kind === 'coordination' &&
            relation.connectorKind === 'conjunction' && !relation.complementCondition) {
          const local = recipient.schedule;
          // The trailing pass can lend the next meal's cadence to this
          // daughter. Only a cadence authored here closes a leading group.
          const recurrence = local?.frequency !== undefined && scheduleGroupEvidenceBounds(recipient, 'recurrence');
          const borrowed = recurrence && recurrence.start >= right.end - right.start;
          if (local && local.frequencyMax === undefined && local.frequencyWithinDay === undefined &&
              local.periodMax === undefined && !local.timingText &&
              (borrowed || local.frequency === undefined && local.period === undefined &&
                local.periodUnit === undefined && !local.timingCode)) {
            let partition = eventCadencePartitions?.get(relation.from);
            if (partition) eventCadencePartitions!.delete(relation.from);
            if (!partition && (donor.schedule?.frequency ?? 0) > 1 &&
                donor.schedule?.period === 1 && donor.schedule.periodUnit === FhirPeriodUnit.Day) {
              partition = { members: [left], rule: selected.semantic.construction.id };
            }
            if (partition) {
              partition.members.push(right);
              (eventCadencePartitions ??= new Map()).set(relation.to, partition);
            }
          }
        }
        // Only a licensed EVENT ellipsis inherits an omitted event relation.
        // A right daughter with its own dose inherits the administration head,
        // never the left daughter's event, offset, dose, or local predicate.
        // A fronted predicate is independently scoped over the selected mother above.
        const scopedEventFields = eventEllipsis && !additive
          ? inheritEllipticEventAnchor(
              donor.schedule, recipient.schedule, left.state.tokens, right.state.tokens
            )
          : [];
        // A primary procedure can offer two appointments without an
        // Amount. A cadence preceding the clock list applies on either
        // choice. Keep each local clock, and never replace a recurrence
        // supplied by the second branch.
        if (eventEllipsis && relation.kind === 'alternative' && !donor.dose && donor.site &&
            !donor.clinicalQuantity && !recipient.dose && donor.schedule?.timeOfDay?.length &&
            recipient.schedule?.timeOfDay?.length && !hasRecurringSchedule(recipient.schedule, false)) {
          const clock = donor.schedule.evidence?.find(item => item.scheduleFields?.some(field => field === 'timeOfDay'));
          const start = clock?.spans[0]?.start;
          if (start !== undefined && donor.schedule.evidence?.some(item =>
              item.scheduleFields?.some(field => field === 'frequency') && item.spans.some(span => span.end <= start))) {
            const cadence = mergeScheduleFeatureGroups(recipient.schedule, donor.schedule, ['recurrence'], PARTITION_ANCHOR_FIELDS);
            if (cadence.schedule && cadence.fields.length) {
              recipient.schedule = cadence.schedule;
              recipient.schedule.evidence = [...(recipient.schedule.evidence ?? [])];
              for (const item of sourceScheduleEvidence(donor, cadence.groups)) {
                const fields = item.scheduleFields?.filter(field => cadence.fields.indexOf(field) >= 0);
                if (!fields?.length) continue;
                const inherited = shiftEvidenceToRecipient({ ...item, scheduleFields: fields }, left.start, right.start);
                appendEvidence(recipient.schedule.evidence, inherited);
                appendEvidence(recipient.evidence, cloneEvidence(inherited));
              }
              scopedEventFields.push(...cadence.fields as ScheduleSemanticField[]);
            }
          }
        }
        const repeatedSchedule = recipient.schedule;
        if (additive && repeatedSchedule && !recipient.prn?.enabled &&
            !hasRecurringSchedule(repeatedSchedule, false) && !repeatedSchedule.timingCode &&
            !hasCourseDuration(repeatedSchedule) && repeatedSchedule.count === undefined &&
            repeatedSchedule.countMax === undefined && !hasAdministrationAllowance(repeatedSchedule)) {
          // The repeat contributes one use without supplying an activity time.
          repeatedSchedule.count = 1;
          scopedEventFields.push('count');
        }
        const copiedFields: string[] = [...scopedEventFields];
        if (donor.method && !hasEvidence(recipient, 'method') &&
            !equalStructuredValues(recipient.method, donor.method)) {
          recipient.method = cloneMethodForRecipient(donor.method, left.start, right.start);
          copiedFields.push('method');
        }
        if (eventEllipsis && donor.dose && (!additive || !recipient.dose) && !hasEvidence(recipient, 'dose') &&
            !equalStructuredValues(recipient.dose, donor.dose)) {
          recipient.dose = cloneStructuredValue(donor.dose);
          copiedFields.push('dose');
        }
        // A clock alternative selects the same prepared dose. Preserve the
        // action that owns it, including its own source coordinates. The
        // original timing belongs to the donor and cannot be replayed here.
        const graph = donor.instructionGraph;
        if (eventEllipsis && !additive && relation.connectorKind === 'disjunction' &&
            donor.dose && !hasEvidence(recipient, 'dose') &&
            graph?.primaryOwnership?.dose?.actionIndex === 0 && graph.actions.length === 1 &&
            graph.actions[0].predicate.semanticClass === 'prepare' &&
            !graph.opaqueSpans?.length && !recipient.instructionGraph &&
            !recipient.patientInstruction && !hasEvidence(recipient, 'method')) {
          recipient.instructionGraph = cloneStructuredValue(graph);
          recipient.instructionGraph.sourceProjectionVerified = false;
          recipient.sourceProjectionVerified = false;
          recipient.patientInstruction = graph.actions[0].sourceText;
          copiedFields.push('instructionGraph');
        }
        if (donor.route && !recipient.route?.code && !recipient.route?.text) {
          recipient.route = cloneStructuredValue(donor.route);
          copiedFields.push('route');
        }
        if (copiedFields.length) {
          const scopeEvidence: CanonicalEvidence = {
            rule: selected.semantic.construction.id,
            spans: [{ start: relation.range.start - right.start,
              end: relation.range.end - right.start,
              text: source.slice(relation.range.start, relation.range.end) }],
            scheduleFields: scopedEventFields.length ? scopedEventFields : undefined,
            note: additive
              ? 'The repeated administration owns its relative timing and can inherit an omitted dose.'
              : scopedEventFields.length
              ? 'Bare event inherits omitted relative-event relation and offset; explicit right timing remains authoritative.'
              : frontedConditionOrigins?.has(relation.to)
                ? 'Omitted administration inherits its typed left head; explicit dose, event timing, and daughter-local predicates remain local.'
                : 'Omitted administration inherits its typed left head; explicit dose, event timing, and conditions remain right-local.'
          };
          appendEvidence(recipient.evidence, scopeEvidence);
          if (scopedEventFields.length && recipient.schedule) {
            recipient.schedule.evidence = [...(recipient.schedule.evidence ?? [])];
            appendEvidence(recipient.schedule.evidence, cloneEvidence(scopeEvidence));
          }
          applications.push({ rule: selected.semantic.construction.id,
            from: states.indexOf(left), to: states.indexOf(right), fields: copiedFields });
        }
      }
      if ((headAndCourseEllipsis || eventAndCourseEllipsis) && pass.direction === 'trailing') {
        const durationDonor = right.state.primaryClause;
        const durationRecipient = left.state.primaryClause;
        const durationMerge = mergeScheduleFeatureGroups(
          durationRecipient.schedule,
          durationDonor.schedule,
          ['courseBounds']
        );
        if (durationMerge.fields.length && durationMerge.schedule) {
          const inheritedDurationEvidence = sourceScheduleEvidence(
            durationDonor,
            durationMerge.groups
          ).map(item => shiftEvidenceToRecipient(item, right.start, left.start));
          const durationScopeEvidence: CanonicalEvidence = {
            rule: selected.semantic.construction.id,
            spans: [{
              start: relation.range.start - left.start,
              end: relation.range.end - left.start,
              text: source.slice(relation.range.start, relation.range.end)
            }],
            scheduleFields: durationMerge.fields as CanonicalScheduleSemanticField[],
            note: 'The source-trailing course duration scopes over both coordinated dose-and-cadence daughters.'
          };
          durationMerge.schedule.evidence = [...(durationRecipient.schedule?.evidence ?? [])];
          for (const item of inheritedDurationEvidence) {
            appendEvidence(durationMerge.schedule.evidence, cloneEvidence(item));
            appendEvidence(durationRecipient.evidence, cloneEvidence(item));
          }
          appendEvidence(durationMerge.schedule.evidence, cloneEvidence(durationScopeEvidence));
          appendEvidence(durationRecipient.evidence, cloneEvidence(durationScopeEvidence));
          durationRecipient.schedule = durationMerge.schedule;
          applications.push({
            rule: selected.semantic.construction.id,
            from: states.indexOf(right),
            to: states.indexOf(left),
            fields: durationMerge.fields
          });
        }
      }
      // A timing partition still shares the original administration's trailing
      // calendar and clinical adjuncts. Continue through their existing owner;
      // local event anchors remain protected by the typed group merge below.
      if (pass.direction !== 'trailing' || !eventEllipsis || additive) continue;
    }
    const alternative = selected.semantic.construction.operation ===
      'preserve-disjunctive-dosages';
    const leading = selected.semantic.construction.operation === 'share-leading-adjuncts';
    const trailing = alternative || eventEllipsis ||
      selected.semantic.construction.operation === 'share-trailing-cadence' ||
      selected.semantic.construction.operation === 'share-trailing-adjuncts' ||
      selected.semantic.construction.operation === 'share-trailing-course-duration';
    if (!leading && !trailing) continue;
    if (leading !== (pass.direction === 'leading')) continue;

    const donor = leading ? left : right;
    const recipient = leading ? right : left;
    const donorClause = donor.state.primaryClause;
    const targetClause = recipient.state.primaryClause;
    const courseDurationOnly = selected.semantic.construction.operation ===
      'share-trailing-course-duration';
    const copySchedule = eventEllipsis || (courseDurationOnly
      ? hasTrailingCourseDurationEvidence(donorClause)
      : leading
      ? isFrontedEvidence(donorClause, 'schedule')
      : isTrailingEvidence(donorClause, 'schedule'));
    const localAllowances = eventEllipsis && targetClause.schedule && donorClause.schedule &&
      hasAdministrationAllowance(targetClause.schedule) && hasAdministrationAllowance(donorClause.schedule)
      ? ADMINISTRATION_ALLOWANCE_FIELDS : undefined;
    // An administration's selected clock bound occupies its own timing
    // position even though it is not an executable recurrence clock.
    const bounded = alternative && primaryRoundLimits(targetClause.instructionGraph);
    const excludedScheduleFields = bounded ? PARTITION_ANCHOR_FIELDS : eventEllipsis
      ? localAllowances ? [...PARTITION_ANCHOR_FIELDS, ...localAllowances] : PARTITION_ANCHOR_FIELDS
      : localAllowances;
    const scheduleMerge = copySchedule
      ? mergeScheduleFeatureGroups(
          targetClause.schedule,
          donorClause.schedule,
          courseDurationOnly ? ['courseBounds'] : SCHEDULE_GROUP_NAMES, excludedScheduleFields
        )
      : { schedule: targetClause.schedule, fields: [], groups: new Set<ScheduleFeatureGroup>() };
    let scheduleEvidence = sourceScheduleEvidence(donorClause, scheduleMerge.groups);
    if (excludedScheduleFields) {
      const eligibleEvidence: CanonicalEvidence[] = [];
      for (const item of scheduleEvidence) {
        const scheduleFields = item.scheduleFields?.filter(field => excludedScheduleFields.indexOf(field) < 0);
        if (scheduleFields?.length) eligibleEvidence.push({ ...item, scheduleFields });
      }
      scheduleEvidence = eligibleEvidence;
    }
    const inheritedEvidence = scheduleEvidence.map(item =>
      shiftEvidenceToRecipient(item, donor.start, recipient.start)
    );
    const copyPrn = donorClause.prn?.enabled === true && (leading
      ? isFrontedEvidence(donorClause, 'prn')
      : isTrailingEvidence(donorClause, 'prn')) && targetClause.prn?.enabled !== true;
    const inheritedPrnEvidence = copyPrn
      ? sourcePrnEvidence(donorClause).map(item =>
        shiftEvidenceToRecipient(item, donor.start, recipient.start)
      )
      : [];
    const connectorEvidence: CanonicalEvidence = {
      rule: selected.semantic.construction.id,
      spans: [{
        start: relation.range.start - recipient.start,
        end: relation.range.end - recipient.start,
        text: source.slice(relation.range.start, relation.range.end)
      }],
      note: alternative
        ? `Scoped by ${relation.rule}; the right adjunct scopes over both alternative administration clauses.`
        : `Scoped by ${relation.rule}; adjunct daughter is the ${leading ? 'left' : 'right'} administration clause.`
    };
    if (scheduleMerge.fields.length && scheduleMerge.schedule) {
      scheduleMerge.schedule.evidence = [...(targetClause.schedule?.evidence ?? [])];
      for (const item of inheritedEvidence) {
        appendEvidence(scheduleMerge.schedule.evidence, cloneEvidence(item));
      }
      appendEvidence(scheduleMerge.schedule.evidence, cloneEvidence(connectorEvidence));
      targetClause.schedule = scheduleMerge.schedule;
    }
    if (copyPrn) {
      targetClause.prn = clonePrn(donorClause.prn!);
      targetClause.prn.evidence = [...(targetClause.prn.evidence ?? [])];
      for (const item of inheritedPrnEvidence) {
        appendEvidence(targetClause.prn.evidence, cloneEvidence(item));
      }
      appendEvidence(targetClause.prn.evidence, cloneEvidence(connectorEvidence));
    }
    // Share only the clinical adjuncts licensed by the selected typed
    // coordination construction. The donor's parsed semantics, never FHIR or
    // a second surface regex pass, determine what the recipient inherits.
    const donorClinical = donorClause.clinicalAdjuncts;
    const targetClinical = targetClause.clinicalAdjuncts;
    const positiveGuard = donorClinical?.condition &&
      !donorClinical.conditionTarget && donorClinical.condition.kind !== 'not';
    const clinicalSharing = !leading &&
      (eventEllipsis || selected.semantic.construction.operation === 'share-trailing-adjuncts' ||
       scheduleMerge.fields.length > 0 || copyPrn);
    const copyCondition = Boolean(clinicalSharing && positiveGuard &&
      isTrailingEvidence(donorClause, 'condition') && !targetClinical?.condition);
    const copyExcludedWeekdays = Boolean(clinicalSharing &&
      donorClinical?.excludedWeekdays?.length &&
      scheduleMerge.fields.indexOf('dayOfWeek') >= 0);
    const copyExcludedDates = Boolean(clinicalSharing &&
      donorClinical?.excludedDates?.length &&
      (eventEllipsis || scheduleMerge.fields.length > 0 || copyPrn));
    const clinicalFields: string[] = [];
    if (copyCondition || copyExcludedDates || copyExcludedWeekdays) {
      const scopedClinical = targetClinical ?? {};
      if (copyCondition) {
        scopedClinical.condition = donorClinical!.condition;
        clinicalFields.push('condition');
      }
      if (copyExcludedWeekdays) {
        scopedClinical.excludedWeekdays = [...new Set([
          ...(scopedClinical.excludedWeekdays ?? []),
          ...donorClinical!.excludedWeekdays!
        ])];
        clinicalFields.push('excludedWeekdays');
      }
      if (copyExcludedDates) {
        scopedClinical.excludedDates = [...new Set([
          ...(scopedClinical.excludedDates ?? []),
          ...donorClinical!.excludedDates!
        ])].sort();
        clinicalFields.push('excludedDates');
      }
      const clinicalEvidence = (donorClinical!.evidence ?? []).map(item =>
        shiftEvidenceToRecipient(item, donor.start, recipient.start)
      );
      scopedClinical.evidence = [
        ...(scopedClinical.evidence ?? []),
        ...clinicalEvidence.map(item => cloneEvidence(item)),
        cloneEvidence(connectorEvidence)
      ];
      targetClause.clinicalAdjuncts = scopedClinical;
      for (const item of clinicalEvidence) appendEvidence(targetClause.evidence, cloneEvidence(item));
    }
    if (!scheduleMerge.fields.length && !copyPrn && !clinicalFields.length) continue;
    for (const item of [...inheritedEvidence, ...inheritedPrnEvidence]) {
      appendEvidence(targetClause.evidence, cloneEvidence(item));
    }
    appendEvidence(targetClause.evidence, cloneEvidence(connectorEvidence));
    applications.push({
      rule: selected.semantic.construction.id,
      from: states.indexOf(donor),
      to: states.indexOf(recipient),
      fields: [...scheduleMerge.fields, ...(copyPrn ? ['prn'] : []), ...clinicalFields]
    });
    }
  }
  if (eventCadencePartitions) for (const partition of eventCadencePartitions.values()) {
    scopeCoordinatedDailyMealCadence(partition.members, partition.rule, states, applications);
  }
  return applications;
}


/**
 * Apply the segmenter's licensed trailing shared course duration directly to
 * typed HPSG clauses. This intentionally never touches FHIR or rendered text.
 */
export function scopeTrailingSharedDuration(
  states: readonly ParserState[],
  segments: readonly {
    start: number;
    text: string;
    inheritTrailingDurationFromNext?: boolean;
  }[]
): void {
  for (let index = states.length - 2; index >= 0; index -= 1) {
    if (!segments[index]?.inheritTrailingDurationFromNext) continue;
    const current = states[index].primaryClause;
    const next = states[index + 1].primaryClause;
    const duration = next.schedule;
    if (!duration?.durationUnit || duration.duration === undefined) continue;
    if (current.schedule?.duration !== undefined ||
        current.schedule?.durationUnit !== undefined) continue;
    current.schedule = {
      ...(current.schedule ?? {}),
      duration: duration.duration,
      durationMax: duration.durationMax,
      ...(duration.durationMaxUnit && { durationMaxUnit: duration.durationMaxUnit }),
      durationUnit: duration.durationUnit,
    };
    const donorStart = segments[index + 1].start - segments[index].start;
    current.evidence.push({
      rule: "hpsg.cx.regimen.trailing-shared-duration",
      spans: [{ start: donorStart, end: donorStart + segments[index + 1].text.length,
        text: segments[index + 1].text }]
    });
  }
}
