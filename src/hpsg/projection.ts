import { equalStructuredValues } from "../stable-structure";
import { sameInstructionSourceOccurrence } from "./unification";
import { isSpecificMealTimingEvent } from "../timing-summary";
import { CLOCK_LEAD_TOKENS, coordinationConnectorKind, FIXED_CLOCK_DAYPART_QUALIFICATION_RULE, NEXT_DAY_SCHEDULE_RULE, NEXT_DAY_ONSET_RULE } from "./lexical-classes";
import { ParserState, Token } from "../parser-state";
import {
  EventTiming,
  FhirPeriodUnit,
  FhirDayOfWeek,
  FhirDosage,
  RouteCode,
  TextRange,
  type CanonicalAdministrationTargetGroup,
  type CanonicalAdditionalInstructionExpr,
  type CanonicalSigClause,
  type CanonicalSiteExpr,
  type CanonicalEvidence,
  type CanonicalSourceSpan,
  type CanonicalLexicalCategory,
  type CanonicalScheduleSemanticField
} from "../types";
import {
  HpsgClinicalAdjunctFeature,
  HpsgClinicalQuantityFeature,
  HpsgScheduleFeature,
  HpsgSign
} from "./signature";

const ALL_DAYS = [
  FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
  FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday,
  FhirDayOfWeek.Sunday
] as const;

/** Generic meals expand to the caller's configured daily positions at execution. */
function hasGenericMealAnchor(positions: readonly EventTiming[] | undefined): boolean {
  return positions?.some(position => position === EventTiming.Meal ||
    position === EventTiming["Before Meal"] || position === EventTiming["After Meal"]) ?? false;
}

export interface HpsgProjectionDeps {
  addDayOfWeekList: (state: ParserState, days: FhirDayOfWeek[]) => void;
  addWhen: (target: EventTiming[], whenCode: EventTiming) => void;
  markToken: (state: ParserState, token: Token) => void;
  recordEvidence: (
    state: ParserState,
    rule: string,
    startIndex: number,
    endIndex: number,
    scheduleFields?: CanonicalScheduleSemanticField[],
    lexicalCategory?: CanonicalLexicalCategory,
    coordination?: CanonicalSourceSpan["coordination"]
  ) => void;
  refreshMethodSurface: (state: ParserState) => void;
  setRoute: (state: ParserState, code: RouteCode, text?: string) => void;
}

/**
 * Locate an instruction by its typed lexical evidence or procedural frames.
 * @param instruction The source-backed instruction whose relative order is needed.
 */
function instructionSourceStart(instruction: CanonicalAdditionalInstructionExpr): number | undefined {
  let start: number | undefined;
  for (const evidence of instruction.evidence ?? []) {
    for (const span of evidence.spans) {
      if (start === undefined || span.start < start) start = span.start;
    }
  }
  for (const frame of instruction.frames ?? []) {
    if (start === undefined || frame.span.start < start) start = frame.span.start;
  }
  return start;
}

/** A bare daily cadence repeats the independently joined positions.
 * A qualified daypart belongs to its clock. Explicit counts and fronted
 * timing qualifiers retain their own frequency. */
function coordinatedDailyFrequency(sign: HpsgSign, schedule: HpsgScheduleFeature): number | undefined {
  if (schedule.frequency !== 1 || schedule.period !== 1 || schedule.periodUnit !== FhirPeriodUnit.Day ||
      schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      schedule.timingCode && schedule.timingCode !== "QD" ||
      !schedule.when?.length || schedule.timeOfDay?.length !== 1 || schedule.eventAlternatives?.length ||
      schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined ||
      !schedule.when.some(code => code === EventTiming["Before Sleep"] || isSpecificMealTimingEvent(code)) ||
      hasGenericMealAnchor(schedule.when)) return undefined;

  const positions = new Set<number>();
  let first = Infinity, last = -Infinity;
  let daily = false;
  for (const item of sign.evidence) {
    const fields = item.scheduleFields;
    if (fields && (fields.indexOf("frequency") >= 0 || fields.indexOf("timingCode") >= 0)) {
      if (item.scheduleDefault !== "daily-frequency" && item.rule !== "hpsg.lex.schedule.wordFrequency") return undefined;
      daily = true;
    }
    if (item.rule === FIXED_CLOCK_DAYPART_QUALIFICATION_RULE ||
        fields && (fields.indexOf("when") >= 0 || fields.indexOf("timeOfDay") >= 0)) {
      for (const index of item.tokenIndices) {
        positions.add(index);
        first = Math.min(first, index);
        last = Math.max(last, index);
      }
    }
  }
  if (!daily || !positions.size) return undefined;
  let count = 0, joined = true;
  for (const token of sign.tokens) {
    if (token.index < first || token.index > last) continue;
    if (positions.has(token.index)) {
      if (joined) count++;
      joined = false;
      continue;
    }
    const word = token.canonical ?? token.lower;
    if (coordinationConnectorKind(word) === "conjunction") joined = true;
    else if (!CLOCK_LEAD_TOKENS.has(word) && token.original !== ",") return undefined;
  }
  return count === 1 + schedule.when.length ? count : undefined;
}

function applySchedule(
  state: ParserState,
  schedule: HpsgScheduleFeature,
  deps: HpsgProjectionDeps
): void {
  if (schedule.eventAlternatives) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.eventAlternatives = schedule.eventAlternatives;
  }
  if (schedule.cycleDayConstraint) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.cycleDayConstraint = { ...schedule.cycleDayConstraint, days: [...schedule.cycleDayConstraint.days] };
  }
  if (schedule.dayOfMonth?.length) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.dayOfMonth = [...schedule.dayOfMonth];
  }
  if (schedule.timingCode !== undefined) {
    state.timingCode = schedule.timingCode;
  }
  if (schedule.treatmentStartOffsetDays !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.treatmentStartOffsetDays = schedule.treatmentStartOffsetDays;
    target.phaseStartReference = schedule.phaseStartReference;
  }
  if (schedule.timingReference !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.timingReference = schedule.timingReference;
  }
  if (schedule.count !== undefined) {
    state.count = schedule.count;
  }
  if (schedule.countMax !== undefined) {
    state.countMax = schedule.countMax;
  }
  if (schedule.duration !== undefined) {
    state.duration = schedule.duration;
  }
  if (schedule.durationMax !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.durationMax = schedule.durationMax;
    if (schedule.durationMaxUnit !== undefined) target.durationMaxUnit = schedule.durationMaxUnit;
  }
  if (schedule.durationUnit !== undefined) {
    state.durationUnit = schedule.durationUnit;
  }
  if (schedule.administrationDuration !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.administrationDuration = schedule.administrationDuration;
    target.administrationDurationMax = schedule.administrationDurationMax;
    target.administrationDurationComparator = schedule.administrationDurationComparator;
    target.administrationDurationRange = schedule.administrationDurationRange;
    target.administrationDurationUnit = schedule.administrationDurationUnit;
  }
  if (schedule.administrationOffsetMinutes !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.administrationOffsetMinutes = schedule.administrationOffsetMinutes;
    state.relativeAdministrationInterval = schedule.relativeAdministrationInterval;
  } else if (schedule.relativeAdministrationInterval)
    state.relativeAdministrationInterval = schedule.relativeAdministrationInterval;
  if (schedule.boundsStart !== undefined || schedule.boundsEnd !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    if (schedule.boundsStart !== undefined) target.boundsStart = schedule.boundsStart;
    if (schedule.openEndedStart) target.openEndedStart = true;
    if (schedule.boundsEnd !== undefined) target.boundsEnd = schedule.boundsEnd;
  }
  if (schedule.repeatCycle !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.repeatCycle = { ...schedule.repeatCycle };
    if (schedule.repeatCount !== undefined) target.repeatCount = schedule.repeatCount;
  }
  if (schedule.frequency !== undefined) {
    state.frequency = schedule.frequency;
  }
  if (schedule.frequencyMax !== undefined) {
    state.frequencyMax = schedule.frequencyMax;
  }
  if (schedule.frequencyWithinDay) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.frequencyWithinDay = true;
  }
  if (schedule.period !== undefined) {
    state.period = schedule.period;
  }
  if (schedule.periodMax !== undefined) {
    state.periodMax = schedule.periodMax;
  }
  if (schedule.periodUnit !== undefined) {
    state.periodUnit = schedule.periodUnit;
  }
  if (schedule.offset !== undefined) {
    state.offset = schedule.offset;
  }
  if (schedule.offsetMin !== undefined) {
    state.offsetMin = schedule.offsetMin;
  }
  if (schedule.offsetMax !== undefined) {
    state.offsetMax = schedule.offsetMax;
  }
  if (schedule.occurrenceCap !== undefined) {
    state.occurrenceCap = { ...schedule.occurrenceCap };
  }
  if (schedule.maxDosePerPeriod?.length) {
    state.maxDosePerPeriod = schedule.maxDosePerPeriod.map((maximum) => ({ ...maximum }));
  }
  if (schedule.maxDosePerAdministration?.length) {
    state.maxDosePerAdministration = schedule.maxDosePerAdministration;
  }
  if (schedule.clockWindow) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.clockWindow = { ...schedule.clockWindow };
  }
  if (schedule.weekdayOrdinal !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.weekdayOrdinal = schedule.weekdayOrdinal;
  }
  if (schedule.eventWindow) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.eventWindow = { ...schedule.eventWindow };
  }
  if (schedule.activityTiming?.length) {
    const existing = state.activityTiming ? state.activityTiming.slice() : [];
    for (const item of schedule.activityTiming) {
      if (!existing.some((candidate) => equalStructuredValues(candidate, item))) {
        existing.push(item);
      }
    }
    state.activityTiming = existing;
  }
  if (schedule.when) {
    for (const whenCode of schedule.when) {
      deps.addWhen(state.when, whenCode);
    }
  }
  if (schedule.dayOfWeek) {
    deps.addDayOfWeekList(state, schedule.dayOfWeek);
  }
  if (schedule.calendarEvents?.length) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    const existing = target.calendarEvents ? target.calendarEvents.slice() : [];
    for (const event of schedule.calendarEvents) {
      if (!existing.some((candidate) => equalStructuredValues(candidate, event))) {
        existing.push(event);
      }
    }
    target.calendarEvents = existing;
  }
  if (schedule.timeOfDay?.length) {
    const existing = state.timeOfDay ? state.timeOfDay.slice() : [];
    for (const time of schedule.timeOfDay) {
      if (existing.indexOf(time) === -1) {
        existing.push(time);
      }
    }
    state.timeOfDay = existing;
  }
}

function findTokenByIndex(tokens: Token[], tokenIndex: number): Token | undefined {
  const direct = tokens[tokenIndex];
  if (direct && direct.index === tokenIndex) {
    return direct;
  }
  return tokens.find((candidate) => candidate.index === tokenIndex);
}

function appendScheduleEvidence(
  state: ParserState,
  evidence: HpsgSign["evidence"][number],
  tokens: Token[],
  schedule: HpsgScheduleFeature | undefined
): void {
  // Typed lexical schedule ownership, never dispatch by a rule name.
  if (!evidence.tokenIndices.length ||
      (!evidence.scheduleFields?.length && !schedule?.sourceRanges?.length)) return;
  const owned = evidence.tokenIndices
    .map((tokenIndex) => findTokenByIndex(tokens, tokenIndex))
    .filter((token): token is Token => token !== undefined);
  if (!owned.length) return;
  const start = Math.min(...owned.map((token) => token.sourceStart));
  const end = Math.max(...owned.map((token) => token.sourceEnd));
  if (!evidence.scheduleFields?.length && !schedule?.sourceRanges?.some(range =>
    range.start <= start && end <= range.end
  )) return;
  const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
  const scheduleEvidence = target.evidence ?? (target.evidence = []);
  if (scheduleEvidence.some((candidate) =>
    candidate.rule === evidence.rule &&
    candidate.spans.some((span) => span.start === start && span.end === end)
  )) return;
  const canonicalEvidence: CanonicalEvidence = {
    rule: evidence.rule,
    spans: [{ start, end, text: state.input.slice(start, end) }]
  };
  if (evidence.scheduleFields?.length) {
    canonicalEvidence.scheduleFields = [...evidence.scheduleFields];
  }
  scheduleEvidence.push(canonicalEvidence);
}

function cloneClinicalQuantity(value: HpsgClinicalQuantityFeature): HpsgClinicalQuantityFeature {
  return {
    ...value,
    numerator: "range" in value.numerator
      ? { ...value.numerator, range: { ...value.numerator.range } }
      : { ...value.numerator },
    denominators: value.denominators.map((term) => ({ ...term })),
    projectedDose: value.projectedDose ? { ...value.projectedDose } : undefined,
    ...(value.carrierVolume ? { carrierVolume: { ...value.carrierVolume } } : {}),
    ...(value.carrierMaterial ? { carrierMaterial: {
      text: value.carrierMaterial.text,
      range: value.carrierMaterial.range ? { ...value.carrierMaterial.range } : undefined
    } } : {}),
    administrationDuration: value.administrationDuration
      ? { ...value.administrationDuration }
      : undefined
  };
}

export function cloneSiteRestrictions(
  restrictions: NonNullable<HpsgSign["synsem"]["valence"]["site"]>["restrictions"]
) {
  return restrictions?.map((restriction) => ({
    ...restriction,
    range: restriction.range ? { ...restriction.range } : undefined,
    markerRange: restriction.markerRange ? { ...restriction.markerRange } : undefined,
    predicate: {
      ...restriction.predicate,
      range: restriction.predicate.range ? { ...restriction.predicate.range } : undefined
    }
  }));
}

/** Selected event alternatives locate the same occurrence as event or clock anchors.
 * Presence alone does not establish an independent repeat cadence. */
export function hasEventScheduleAnchor(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (schedule.when?.length || schedule.timeOfDay?.length || schedule.eventAlternatives?.length));
}

export function hasRecurringSchedule(schedule: HpsgScheduleFeature | undefined, positionsRepeat = true): boolean {
  return Boolean(schedule && (
    schedule.frequency !== undefined ||
    schedule.frequencyMax !== undefined ||
    schedule.period !== undefined ||
    schedule.periodMax !== undefined ||
    schedule.dayOfWeek?.length ||
    positionsRepeat && hasEventScheduleAnchor(schedule) ||
    schedule.dayOfMonth?.length ||
    schedule.calendarEvents?.length && (positionsRepeat || schedule.calendarEvents.length !== 1) ||
    schedule.weekdayOrdinal !== undefined ||
    schedule.cycleDayConstraint !== undefined ||
    schedule.repeatCycle !== undefined
  ));
}

/** A single dated clock locates an elapsed administration, including its
 * authored start date; it does not supply a repeat cadence. Independent
 * cadence, course bounds and additional slots retain recurring ownership. */
export function hasRecurringAdministrationSchedule(
  schedule: HpsgScheduleFeature | undefined, positionsRepeat = true
): boolean {
  const datedPoint = (schedule?.boundsStart?.length === 10 || schedule?.calendarEvents?.length === 1) &&
    !schedule.openEndedStart && schedule.timeOfDay?.length === 1 &&
    !schedule.when?.length && !schedule.boundsEnd && schedule.duration === undefined &&
    schedule.durationMax === undefined && schedule.durationUnit === undefined;
  return hasRecurringSchedule(schedule, positionsRepeat && !datedPoint);
}

function appendRange(target: TextRange[], value: TextRange): void {
  if (!target.some((candidate) =>
    candidate.start === value.start && candidate.end === value.end
  )) target.push({ ...value });
}

function applyClinicalAdjunct(
  state: ParserState,
  adjunct: HpsgClinicalAdjunctFeature
): TextRange[] {
  const clause = state.primaryClause;
  const clinical = clause.clinicalAdjuncts ?? {};
  const acceptedKinds = new Set<HpsgClinicalAdjunctFeature['evidence'][number]['kind']>();
  // An elliptical regimen phase can contain only a cadence at this stage.
  // The typed sequence will inherit its dose/site from the predecessor, so a
  // local guard attached to that cadence is still a clinical adjunct.
  const hasAdministration = Boolean(
    clause.dose || clause.method || clause.route || clause.site ||
    hasRecurringSchedule(clause.schedule)
  );
  if (hasAdministration && adjunct.conditionTarget) {
    clinical.conditionTarget = adjunct.conditionTarget;
    if (adjunct.conditionTarget.excludedWeekdays?.length || adjunct.conditionTarget.excludedDates?.length ||
        adjunct.conditionTarget.members?.some(target =>
          target.excludedWeekdays?.length || target.excludedDates?.length))
      acceptedKinds.add("calendar-exclusion");
  }
  if (hasAdministration && (adjunct.courseStart || adjunct.courseEnd)) {
    if (adjunct.courseStart) clinical.courseStart = adjunct.courseStart;
    if (adjunct.courseEnd) clinical.courseEnd = adjunct.courseEnd;
    acceptedKinds.add("course-boundary");
  }
  if (adjunct.treatmentPause && hasAdministration) {
    clinical.treatmentPause = { ...adjunct.treatmentPause, range: { ...adjunct.treatmentPause.range } };
    acceptedKinds.add("treatment-pause");
  }
  if (adjunct.condition && hasAdministration) {
    clinical.condition = adjunct.condition;
    if (adjunct.calendarDayCondition) clinical.calendarDayCondition = adjunct.calendarDayCondition;
    acceptedKinds.add("condition");
  }

  const schedule = clause.schedule;
  const hasCadence = Boolean(schedule && (
    schedule.occurrenceCap !== undefined ||
    schedule.frequency !== undefined ||
    schedule.period !== undefined ||
    hasEventScheduleAnchor(schedule) ||
    schedule.dayOfWeek?.length ||
    schedule.dayOfMonth?.length ||
    schedule.calendarEvents?.length
  ));
  if (schedule && hasCadence &&
      (adjunct.excludedWeekdays?.length || adjunct.excludedDates?.length)) {
    if (adjunct.excludedWeekdays?.length) {
      const excluded = new Set(adjunct.excludedWeekdays);
      const allowed = (schedule.dayOfWeek?.length
        ? schedule.dayOfWeek : [...ALL_DAYS]).filter((day) => !excluded.has(day));
      // The exclusion is clinical meaning even if NO weekday is eligible.
      // An empty allowed set is a contradictory/non-executable course, not
      // permission to drop the exclusion and schedule the medication daily.
      // Retain the full FHIR exclusion extension for review and editing.
      clinical.excludedWeekdays = [...adjunct.excludedWeekdays];
      // Target-owned exclusions remain on their nominal until binding;
      // these unscoped exclusions already belong to the administration.
      if (allowed.length) schedule.dayOfWeek = allowed;
    }
    if (adjunct.excludedDates?.length) {
      clinical.excludedDates = [...adjunct.excludedDates];
      schedule.calendarEvents = schedule.calendarEvents?.filter((event) =>
        adjunct.excludedDates!.indexOf(event.isoDate) < 0
      );
      if (!schedule.calendarEvents?.length) delete schedule.calendarEvents;
    }
    acceptedKinds.add("calendar-exclusion");
  }
  if (adjunct.unresolved && hasAdministration) {
    acceptedKinds.add("unresolved");
  }

  const localRanges = clinical.localRanges ?? [];
  const evidence = clinical.evidence ?? [];
  const rejectedRanges: TextRange[] = [];
  for (const item of adjunct.evidence) {
    if (!acceptedKinds.has(item.kind)) {
      for (const range of item.ranges) appendRange(rejectedRanges, range);
      continue;
    }
    const spans = item.ranges.map((range) => ({
      ...range,
      text: state.input.slice(range.start, range.end)
    }));
    if (!evidence.some((candidate) =>
      candidate.rule === item.rule &&
      equalStructuredValues(candidate.spans, spans)
    )) evidence.push({ rule: item.rule, clinicalKind: item.kind, spans });
    for (const range of item.ranges) appendRange(localRanges, range);
    if (item.kind === "unresolved") {
      // Provenance is accepted, but unresolved words remain editable/lintable.
      for (const range of item.ranges) appendRange(rejectedRanges, range);
    }
  }
  if (acceptedKinds.size) {
    clinical.localRanges = localRanges;
    clinical.evidence = evidence;
    clause.clinicalAdjuncts = clinical;
  }
  return rejectedRanges;
}

export function projectHpsgSignToState(
  sign: HpsgSign,
  state: ParserState,
  tokens: Token[],
  deps: HpsgProjectionDeps
): void {
  if (sign.synsem.cont.regimenAdjustment) {
    state.primaryClause.regimenAdjustment = sign.synsem.cont.regimenAdjustment;
  }
  const method = sign.synsem.head.method;
  if (method && method.headClass !== "procedure") {
    state.methodVerb = method.verb;
    if (method.text !== undefined) {
      state.methodText = method.text;
    } else {
      deps.refreshMethodSurface(state);
    }
    if (method.textElement !== undefined) {
      state.methodTextElement = method.textElement;
    }
    if (method.coding !== undefined) {
      state.methodCoding = method.coding;
    }
  }

  const route = sign.synsem.head.route;
  if (route && route.attachmentClass !== "procedure") {
    state.productFormKey = route.productFormKey;
    deps.setRoute(state, route.code, route.text);
  }

  const site = sign.synsem.valence.site;
  if (site && site.attachmentClass !== "procedure") {
    if (site.text !== undefined) {
      state.siteText = site.text;
    }
    if (site.i18n !== undefined) {
      state.siteI18n = site.i18n;
    }
    if (site.source !== undefined) {
      state.siteSource = site.source;
    }
    if (site.coding !== undefined) {
      state.siteCoding = site.coding;
    }
    if (site.spatialRelation !== undefined) {
      state.siteSpatialRelation = site.spatialRelation;
    }
    if (site.restrictions?.length) {
      state.primaryClause.site = {
        ...state.primaryClause.site,
        restrictions: cloneSiteRestrictions(site.restrictions)
      };
    }
    if (site.lookupRequest !== undefined) {
      state.siteLookupRequest = site.lookupRequest;
    }
    if (site.administrationTargetCount !== undefined) {
      state.siteAdministrationTargetCount = site.administrationTargetCount;
    }
    if (site.range !== undefined) {
      state.primaryClause.site = {
        ...state.primaryClause.site,
        range: { ...site.range }
      };
    }
    if (site.coordination) {
      state.administrationTargetGroup = {
        coordination: site.coordination.coordination,
        sourceText: site.coordination.sourceText,
        range: { ...site.coordination.range },
        targets: site.coordination.targets.map((target) => ({
          text: target.text,
          i18n: target.i18n ? { ...target.i18n } : undefined,
          source: target.source,
          coding: target.coding?.code ? {
            code: target.coding.code,
            system: target.coding.system,
            display: target.coding.display,
            i18n: target.coding.i18n ? { ...target.coding.i18n } : undefined
          } : undefined,
          spatialRelation: target.spatialRelation ? { ...target.spatialRelation } : undefined,
          ...(target.restrictions?.length
            ? { restrictions: cloneSiteRestrictions(target.restrictions) } : {}),
          administrationTargetCount: target.administrationTargetCount,
          range: target.range ? { ...target.range } : undefined
        }))
      };
    }
  }

  const prn = sign.synsem.valence.prn;
  if (prn) {
    state.asNeeded = true;
    if (prn.reasonText !== undefined) {
      state.asNeededReason = prn.reasonText;
    }
    if (prn.triggerPhase !== undefined) {
      state.asNeededReasonTriggerPhase = prn.triggerPhase;
    }
    if (prn.reasons?.length) {
      state.asNeededReasons = prn.reasons.map((reason) => ({
        text: reason.text,
        triggerPhase: reason.triggerPhase
      }));
    }
    if (prn.lookupRequests?.length) {
      state.prnReasonLookupRequests = prn.lookupRequests.slice();
    }
    if (prn.lookupRequest !== undefined) {
      state.prnReasonLookupRequest = prn.lookupRequest;
    }
  }

  const dose = sign.synsem.head.dose;
  const unresolvedDivision = dose && dose.attachmentClass !== "procedure" && dose.divisionCount !== undefined &&
    dose.clinicalQuantity?.dividedDoseCount !== dose.divisionCount ? dose.divisionInstruction : undefined;
  const selectedInstructions = sign.synsem.valence.instructions;
  const instructions = unresolvedDivision
    ? selectedInstructions?.concat(unresolvedDivision) ?? [unresolvedDivision] : selectedInstructions;
  if (instructions?.length) {
    const existing = state.additionalInstructions.slice();
    for (const instruction of instructions) {
      if (
        !existing.some((candidate) =>
          candidate.text === instruction.text &&
          candidate.coding?.code === instruction.coding?.code &&
          sameInstructionSourceOccurrence(candidate, instruction)
        )
      ) {
        const projected: CanonicalAdditionalInstructionExpr = {
          text: instruction.text,
          i18n: instruction.i18n ? { ...instruction.i18n } : undefined,
          coding: instruction.coding,
          frames: instruction.frames,
          evidence: instruction.evidence,
          ...(instruction.unresolvedMaximum ? { unresolvedMaximum: instruction.unresolvedMaximum } : {})
        };
        const sourceStart = instructionSourceStart(projected);
        const following = sourceStart === undefined ? -1 : existing.findIndex((candidate) => {
          const candidateStart = instructionSourceStart(candidate);
          return candidateStart !== undefined && candidateStart > sourceStart;
        });
        if (following === -1) existing.push(projected);
        else existing.splice(following, 0, projected);
      }
    }
    state.additionalInstructions = existing;
  }

  const patientInstruction = sign.synsem.valence.patientInstruction;
  if (patientInstruction?.text) {
    state.patientInstruction = state.patientInstruction
      ? `${state.patientInstruction}; ${patientInstruction.text}`
      : patientInstruction.text;
  }

  for (const scoped of sign.synsem.cont.scopedAdministrations ?? []) {
    const condition = scoped.condition;
    const scopes = state.primaryClause.instructionScopes ?? (state.primaryClause.instructionScopes = []);
    const targets = condition.targetRanges ?? [{ start: condition.targetStart, end: condition.targetEnd }];
    for (const target of targets) {
      if (!scopes.some(scope => scope.kind === condition.relation &&
          scope.span.start === condition.sourceStart && scope.span.end === condition.sourceEnd &&
          scope.target.start === target.start && scope.target.end === target.end)) {
        scopes.push({
          kind: condition.relation,
          span: { start: condition.sourceStart, end: condition.sourceEnd },
          target,
          ...(condition.predicate ? { condition: condition.predicate } : {}),
          ...(condition.predicateTiming ? { conditionTiming: condition.predicateTiming } : {})
        });
      }
    }
  }

  if (dose && dose.attachmentClass !== "procedure") {
    const clinical = dose.clinicalQuantity;
    if (clinical) {
      state.primaryClause.clinicalQuantity = cloneClinicalQuantity(clinical);
      if (clinical.status === "resolved" && clinical.projectedDose) {
        state.dose = clinical.projectedDose.value;
        state.unit = clinical.projectedDose.unit;
        // The setters above create the resolved scalar dose. Its authored
        // qualifier belongs to that amount, not just the nonclinical path.
        const comparator = clinical.projectedDose.comparator ?? dose.comparator;
        if (comparator !== undefined && state.primaryClause.dose)
          state.primaryClause.dose.comparator = comparator;
      } else if (clinical.status === "resolved" && dose.range) {
        // The selected range is the dose, including a divided weighted total
        // or an independently authored range beside its rate.
        state.doseRange = dose.range;
        if (dose.unit !== undefined) state.unit = dose.unit;
      } else {
        // A rate or unresolved expression is not a scalar medication dose.
        delete state.primaryClause.dose;
      }
    } else {
      if (dose.value !== undefined) {
        state.dose = dose.value;
      }
      if (dose.range !== undefined) {
        state.doseRange = dose.range;
      }
      if (dose.unit !== undefined) {
        state.unit = dose.unit;
      }
      if (dose.comparator !== undefined) {
        (state.primaryClause.dose ??= {}).comparator = dose.comparator;
      }
    }
  }

  const schedule = sign.synsem.head.schedule;
  if (schedule && schedule.attachmentClass !== "procedure") {
    const frequency = coordinatedDailyFrequency(sign, schedule);
    applySchedule(state, frequency === undefined ? schedule : { ...schedule, frequency, timingCode: undefined }, deps);
  }

  // HPSG composition already distinguishes clock qualifiers from independent events.
  const positions = schedule?.when;

  const dividedCount = dose?.attachmentClass !== "procedure"
    ? dose?.clinicalQuantity?.dividedDoseCount : undefined;

  // NEXT day/daypart locates the composed administration positions once.
  // An independently stated cadence or course keeps its own recurrence; the onset supplies
  // neither a daily repetition nor an invented event clock.
  let nextDayCourseDuration = false;
  if (schedule?.phaseStartReference === "treatment-day-start" &&
      schedule.count === undefined && schedule.countMax === undefined &&
      schedule.frequency === undefined && schedule.frequencyMax === undefined &&
      schedule.period === undefined && schedule.periodMax === undefined && schedule.periodUnit === undefined &&
      !schedule.timingCode && (!schedule.timingReference || schedule.timingReference === "previous") &&
      !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length &&
      !schedule.calendarEvents?.length && schedule.weekdayOrdinal === undefined &&
      !schedule.cycleDayConstraint && !schedule.repeatCycle && !schedule.activityTiming?.length &&
      schedule.duration === undefined && schedule.durationMax === undefined && schedule.durationUnit === undefined &&
      !schedule.boundsEnd && !sign.synsem.cont.clinicalAdjunct?.courseEnd &&
      !state.primaryClause.clinicalAdjuncts?.courseEnd &&
      sign.evidence.some(item => item.rule === NEXT_DAY_SCHEDULE_RULE)) {
    // A PRN onset locates eligibility; it does not prescribe one lifetime use.
    if (!state.asNeeded) {
      const alternatives = state.primaryClause.schedule?.eventAlternatives;
      if (schedule.timingReference === "previous" ||
          dividedCount === undefined && (hasGenericMealAnchor(positions) ||
            alternatives?.some(alternative => hasGenericMealAnchor(alternative.when)))) {
        // Anaphoric or generic meal positions are resolved after projection.
        // NEXT owns one civil day; their cardinality is not the anchor-code count.
        state.duration = 1;
        state.durationUnit = FhirPeriodUnit.Day;
        nextDayCourseDuration = true;
      } else {
        // Fixed positions still belong to that one civil day. Their finite
        // cardinality does not turn NEXT into an open-ended starting date.
        state.duration = 1;
        state.durationUnit = FhirPeriodUnit.Day;
        nextDayCourseDuration = true;
        state.count = dividedCount ?? Math.max(1, (positions?.length ?? 0) + (schedule.timeOfDay?.length ?? 0));
        if (dividedCount === undefined && alternatives?.length) {
          // NEXT locates each selected option's own positions once. Its finite
          // count is not the empty parent list's one-administration fallback.
          state.primaryClause.schedule!.eventAlternatives = alternatives.map(alternative => ({
            ...alternative, count: Math.max(1, alternative.when?.length ?? 0)
          }));
        }
      }
    }
  }

  const clinicalDuration = dose?.attachmentClass !== "procedure"
    ? dose?.clinicalQuantity?.administrationDuration
    : undefined;
  if (clinicalDuration || state.primaryClause.schedule?.administrationDuration !== undefined || dividedCount !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    if (clinicalDuration) {
      target.administrationDuration = clinicalDuration.value;
      target.administrationDurationUnit = clinicalDuration.unit;
      target.administrationDurationComparator = clinicalDuration.comparator;
      // Duration qualifies each infusion. It is never regimen boundsDuration;
      // an occurrence count is only appropriate without a recurrence. Explicit
      // divisions retain their finite cardinality; otherwise this is one infusion.
      // Keep a separately owned course duration (for example, daily for three
      // days). Only the overlapping timing artifact without typed schedule-field
      // ownership belongs to the clinical quantity's elapsed-time daughter.
      const hasCourseDurationEvidence = sign.evidence.some(item =>
        item.scheduleFields?.some(field =>
          field === "duration" || field === "durationMax" || field === "durationUnit"
        )
      );
      if (!hasCourseDurationEvidence && !nextDayCourseDuration) {
        delete target.duration;
        delete target.durationMax;
        delete target.durationMaxUnit;
        delete target.durationUnit;
      }
    }
    // The explicit daily schedule owns the total's divisions. The rate's
    // elapsed duration never supplies a recurring period.
    if (dividedCount !== undefined && target.frequency === 1 &&
        target.period === 1 && target.periodUnit === "d") {
      target.frequency = dividedCount;
      target.timingCode = undefined;
    }
    if (!hasRecurringAdministrationSchedule(target, dividedCount === undefined) &&
        !sign.synsem.valence.prn && !state.asNeeded &&
        (dividedCount !== undefined || !sign.evidence.some(item => item.rule === NEXT_DAY_ONSET_RULE)) &&
        (dividedCount !== undefined || target.timingReference !== "previous") &&
        target.count === undefined && target.countMax === undefined) target.count = dividedCount ?? 1;
  }

  const rejectedClinicalRanges = sign.synsem.cont.clinicalAdjunct
    ? applyClinicalAdjunct(state, sign.synsem.cont.clinicalAdjunct)
    : [];

  if (sign.warnings?.length) {
    for (const warning of sign.warnings) {
      if (state.warnings.indexOf(warning) === -1) {
        state.warnings.push(warning);
      }
    }
  }

  if (sign.siteTokenIndices?.length) {
    for (const tokenIndex of sign.siteTokenIndices) {
      state.siteTokenIndices.add(tokenIndex);
    }
  }

  for (const tokenIndex of sign.consumedTokenIndices) {
    const token = findTokenByIndex(tokens, tokenIndex);
    const rejectedClinicalToken = token && rejectedClinicalRanges.some((range) =>
      token.sourceStart < range.end && range.start < token.sourceEnd
    );
    if (token && !rejectedClinicalToken) {
      deps.markToken(state, token);
    }
  }

  for (const evidence of sign.evidence) {
    if (!evidence.tokenIndices.length) {
      continue;
    }
    if (schedule?.attachmentClass !== "procedure") appendScheduleEvidence(state, evidence, tokens, schedule);
    const startIndex = Math.min(...evidence.tokenIndices);
    const endIndex = Math.max(...evidence.tokenIndices);
    deps.recordEvidence(
      state,
      evidence.rule,
      startIndex,
      endIndex,
      evidence.scheduleFields,
      evidence.lexicalCategory,
      evidence.coordination
    );
  }
}

function cloneAdministrationTarget(site: CanonicalSiteExpr): CanonicalSiteExpr {
  return {
    ...site,
    i18n: site.i18n ? { ...site.i18n } : undefined,
    coding: site.coding ? {
      ...site.coding,
      i18n: site.coding.i18n ? { ...site.coding.i18n } : undefined
    } : undefined,
    spatialRelation: site.spatialRelation ? { ...site.spatialRelation } : undefined,
    ...(site.restrictions?.length ? {
      restrictions: cloneSiteRestrictions(site.restrictions)
    } : {}),
    evidence: site.evidence?.map((item) => ({
      ...item,
      spans: item.spans.map((span) => ({ ...span }))
    })),
    range: site.range ? { ...site.range } : undefined
  };
}

function cloneAdministrationTargetGroup(
  group: CanonicalAdministrationTargetGroup
): CanonicalAdministrationTargetGroup {
  return {
    coordination: group.coordination,
    sourceText: group.sourceText,
    range: group.range ? { ...group.range } : undefined,
    targets: group.targets.map(cloneAdministrationTarget)
  };
}

/** The selected member of a retained source conjunction, without inferring a
 * new target from coding, text, or a later rendering. */
export function selectedAdministrationTargetIndex(clause: CanonicalSigClause): number | undefined {
  const group = clause.administrationTargetGroup;
  if (!clause.site || !group || group.coordination !== "conjunction") return undefined;
  const index = group.targets.findIndex(target => equalStructuredValues(clause.site, target));
  return index < 0 ? undefined : index;
}

/**
 * Return the FHIR projection alternatives licensed by the typed HPSG site
 * coordination. A disjunction is deliberately one retained canonical clause;
 * it is never converted into simultaneous administrations.
 */
export function unexpandedAdministrationTargets(
  clauses: readonly CanonicalSigClause[]
): readonly CanonicalSiteExpr[] | undefined {
  const clause = clauses.find((candidate) => candidate.administrationTargetGroup);
  const group = clause?.administrationTargetGroup;
  if (!group || group.coordination !== "conjunction" || group.targets.length < 2) {
    return undefined;
  }
  // A scoped daughter retains the complete authored group, but already owns
  // one selected target. Later FHIR projection must not expand it again.
  if (selectedAdministrationTargetIndex(clause) !== undefined) {
    return undefined;
  }
  return group.targets;
}

export function administrationTargetProjections(
  clauses: readonly CanonicalSigClause[]
): Array<CanonicalSiteExpr | undefined> {
  return unexpandedAdministrationTargets(clauses)?.map(cloneAdministrationTarget) ?? [undefined];
}

/** Pure pre-FHIR projection from one typed conjunction to one singular site. */
export function projectAdministrationTargetClauses(
  clauses: readonly CanonicalSigClause[],
  target: CanonicalSiteExpr | undefined
): CanonicalSigClause[] {
  if (!target) return clauses.slice();
  return clauses.map((clause) => {
    const group = clause.administrationTargetGroup;
    if (!group || group.coordination !== "conjunction") return clause;
    const targetIndex = group.targets.findIndex(candidate => equalStructuredValues(candidate, target));
    const shared = clause.schedule?.sharedCount;
    const schedule = shared && targetIndex >= 0 && selectedAdministrationTargetIndex(clause) === undefined
      ? { ...clause.schedule, sharedCount: { ...shared, groupId: `${shared.groupId}:target:${targetIndex}` } }
      : clause.schedule;
    return {
      ...clause,
      schedule,
      site: cloneAdministrationTarget(target),
      administrationTargetGroup: cloneAdministrationTargetGroup(group)
    };
  });
}
