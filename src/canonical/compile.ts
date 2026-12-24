import { statedProcedurePhaseDuration } from "../instruction-phase-duration";
import { doseAllocationForTargets } from "../body-site-selection";
import { resolveMedicationInstructionActionForMethod, selectMedicationInstructionMethodCoding } from "../instruction-action-terminology";
/** Compile the EXISTING scoped HPSG clause/regimen into the native clinical
 * course. No FHIR serialization or reconstruction occurs in this module.
 * Source grammar is interpreted once; numerical execution consumes only
 * these normalized facts and preserves syntax as read-only evidence. */
import type { CanonicalSigClause, CanonicalCalendarEventExpr, CanonicalPrnReasonExpr, FhirR6PrimitiveElement, ParseOptions } from "../types";
import type {
  CanonicalAdministration,
  CanonicalAmount,
  CanonicalMeasure,
  CanonicalRange,
  CanonicalRecurrence,
  CanonicalCourse,
  CanonicalStage,
  CanonicalBoundary,
} from "./course";
import { primaryAdministrationAmount, administrationHasAmountFacts, administrationHasDatedStart, earliestCalendarOpening, acceptsIndependentOnset, isPreviousPhaseAnchor } from "./course";
import type { CanonicalParallelRegimen, RegimenPosition } from "../regimen/parallel-course";
import { anchoredScheduleDurationEnd } from "../schedule-duration";
import { resolveBodySiteTargetText, qualifiedSiteDisplay } from "../body-site-target";
import { getBodySiteText } from "../body-site-lookup";
import {
  routeCodeFromCodings, routeDisplayForFormat, ROUTE_TEXT, getDoseQuantityUnit, getStandardDoseUnitCoding,
  DEFAULT_PRN_REASON_DEFINITIONS, findPrnReasonDefinitionByCoding, normalizePrnReasonKey
} from "../maps";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "../snomed";
import { selectPreferredSiteCoding } from "../body-site-spatial";
import { derivedTimingCode, preserveClockLabel, canQualifyDailyClock, timingCodingFromSig, preferredPreviewTimingCoding as preferredTimingCoding, isPreviewTimingCoding, timingCodeMeaning, codeLessTimingDisplay } from "../timing-summary";
import type { FhirR6Coding, FhirR6CodeableConcept, RouteCode } from "../types";
import { getQuantityDurationUnit } from "../unit-lexicon";
import { additionalInstructionFallbackText, selectAdditionalInstructionCoding } from "../advice";
import { equalStructuredValues } from "../stable-structure";
import { currentNominalPrnReason } from "../prn";
import { getPrimitiveTranslation, getPrimitiveTranslations } from "../fhir-translations";
import { administrationTechniqueFromCodings } from "../administration-technique";

const quantity = (
  value: number | undefined,
  unit?: string,
  comparator?: CanonicalMeasure["comparator"]
): CanonicalMeasure | undefined =>
  value === undefined ? undefined : { value, unit, ...(comparator ? { comparator } : {}) };

/** Preserve the authored safety limit without inventing a scalar or period. */
export function unresolvedMaximumLimits(clause: CanonicalSigClause):
  (NonNullable<import("../types").CanonicalAdditionalInstructionExpr["unresolvedMaximum" | "textualMaximum"]> & { text?: string;authoredCountWording?:import("./course").AuthoredCountWording })[] | undefined {
  const instructions = clause.additionalInstructions;
  if (!instructions?.length) return undefined;
  let limits: ReturnType<typeof unresolvedMaximumLimits>;
  for (const instruction of instructions) {
    const maximum = instruction.unresolvedMaximum ?? instruction.textualMaximum;
    if (maximum) (limits ??= []).push({ ...maximum, text: instruction.text,
      ...(instruction.unresolvedMaximum && instruction.text ? {authoredCountWording:{...instruction.unresolvedMaximum,text:instruction.text}} : {}) });
  }
  return limits;
}

/** A single authored time denominator is shared by native and FHIR rate projection. */
export function clinicalQuantityTimeDenominator(
  quantity: NonNullable<CanonicalSigClause["clinicalQuantity"]>
) {
  return quantity.denominators.length === 1 && quantity.denominators[0].dimension === "time"
    ? quantity.denominators[0] : undefined;
}

/** Choose the native rate shape once, preserving an authored numeric time
 * denominator. Protocol adapters only encode this clinical amount. */
export function rateFromClinicalQuantity(
  quantity: NonNullable<CanonicalSigClause["clinicalQuantity"]>
) {
  const numerator = quantity.numerator;
  // Generated rates carry their known unit identity before sibling projections.
  // Imported measures never pass through this grammatical quantity owner.
  const measured = (value: number, unit: string, comparator?: CanonicalMeasure["comparator"]) => ({
    value, unit, ...getStandardDoseUnitCoding(unit), ...(comparator ? { comparator } : {})
  });
  if ("range" in numerator) {
    const unit = [numerator.unit, ...quantity.denominators.map(term =>
      term.value === 1 ? term.unit : `${term.value}${term.unit}`)].join("/");
    return { rateRange: {
      low: numerator.range.low === undefined ? undefined : measured(numerator.range.low, unit),
      high: numerator.range.high === undefined ? undefined : measured(numerator.range.high, unit)
    } };
  }
  // Patient normalization (e.g. mg/kg) belongs to the numerator of an
  // explicit time ratio, not an invitation to divide away the authored 24.
  const den=quantity.denominators,weight=den.length===2&&den[0].dimension==="patient-mass"&&den[0].value===1&&den[1].dimension==="time"?den[0]:undefined;
  const period = weight ? den[1] : clinicalQuantityTimeDenominator(quantity);
  if (period && period.value !== 1) return {
    rateRatio: {
      numerator: measured(numerator.value, weight ? numerator.unit+"/"+weight.unit : numerator.unit, numerator.comparator),
      denominator: measured(period.value, period.unit)
    }
  };
  return { rate: measured(
    numerator.value / quantity.denominators.reduce((scale, part) => scale * part.value, 1),
    [numerator.unit, ...quantity.denominators.map(part => part.unit)].join("/"),
    numerator.comparator
  ) };
}

/** Dimensional quantity has already been resolved by HPSG. Retain a daily
 * total as a rate when no per-administration split was actually stated. */
function amounts(clause: CanonicalSigClause): CanonicalAmount[] | undefined {
  const dose = clause.dose;
  let result: CanonicalAmount | undefined = dose?.range
    ? { range: { low: quantity(dose.range.low, dose.unit), high: quantity(dose.range.high, dose.unit) } }
    : dose?.value !== undefined
    ? { quantity: quantity(dose.value, dose.unit, dose.comparator) }
    : undefined;
  const q = clause.clinicalQuantity;
  if (!q) return result ? [result] : undefined;
  if (q.status !== "resolved") {
    if (q.dailyTotal && q.denominators.some((d) => d.dimension === "time"))
      return [rateFromClinicalQuantity(q)];
    return result ? [result] : undefined;
  }
  if (q.representation === "dose") return result ? [result] : undefined;
  const projected = q.projectedDose;
  const unchanged =
    result?.quantity &&
    projected &&
    result.quantity.value === projected.value &&
    result.quantity.unit === projected.unit;
  const resolved = unchanged
    ? result!.quantity
    : projected
    ? quantity(projected.value, projected.unit, projected.comparator)
    : undefined;
  if (q.representation === "rate-quantity")
    return [
      {
        ...(resolved ? { quantity: resolved } : result?.range ? { range: result.range } : {}),
        ...rateFromClinicalQuantity(q),
      },
    ];
  const authoredPeriod = clinicalQuantityTimeDenominator(q);
  const duration = authoredPeriod ?? q.administrationDuration;
  const numerator = q.rateNumerator ?? projected;
  if (!duration || !numerator || (!projected && !result?.range)) return result ? [result] : undefined;
  return [
    {
      ...(projected ? { quantity: {
        ...resolved,
        ...(projected.system ? { system: projected.system } : {}),
        ...(projected.code ? { code: projected.code } : {}),
      } } : { range: result!.range }),
      rateRatio: {
        numerator: {
          ...quantity(numerator.value, numerator.unit, numerator.comparator),
          ...(numerator.system ? { system: numerator.system } : {}),
          ...(numerator.code ? { code: numerator.code } : {}),
        },
        denominator: {
          ...quantity(duration.value, duration.unit, duration.comparator),
          ...(authoredPeriod?.system ? { system: authoredPeriod.system } : {}),
          ...(authoredPeriod?.code ? { code: authoredPeriod.code } : {}),
        },
      },
    },
  ];
}
export function administrationFromClause(
  clause: CanonicalSigClause,
  text?: string,
  stageOrdinal?: number,
  phaseStart?: CanonicalBoundary,
  nativeDefaultText = false
): CanonicalAdministration {
  const s = clause.schedule ?? clause.provisionalSchedule;
  phaseStart = clause.clinicalAdjuncts?.courseStart ?? phaseStart;
  let recurrence: CanonicalRecurrence | undefined;
  if (s) {
    const ranged = s.durationIsRange === true ||
      s.durationMax !== undefined && (s.durationMax !== s.duration || s.durationMaxComparator !== undefined ||
        s.durationMaxUnit !== undefined && s.durationMaxUnit !== s.durationUnit);
    recurrence = Object.assign({
      count: s.count,
      countMax: s.countMax,
      frequency: s.frequency,
    }, s.frequencyWithinDay ? { frequencyWithinDay: true as const } : {}, {
      frequencyMax: s.frequencyMax,
      period: s.period,
      periodMax: s.periodMax,
      periodUnit: s.periodUnit,
      occurrenceDuration: s.administrationDuration,
      occurrenceDurationMax: s.administrationDurationMax,
      occurrenceDurationUnit: s.administrationDurationUnit,
      occurrenceDurationComparator: s.administrationDurationComparator,
      occurrenceDurationRange: s.administrationDurationRange,
      ...(ranged
        ? {
            courseLengthRange: {
              low: quantity(s.duration, s.durationUnit, s.durationComparator),
              high: quantity(s.durationMax, s.durationMaxUnit ?? s.durationUnit, s.durationMaxComparator),
            },
          }
        : { courseLength: quantity(s.duration, s.durationUnit, s.durationComparator) }),
      calendarWindow:
        s.boundsStart || s.boundsEnd
          ? {
              ...(s.boundsStart ? { start: s.boundsStart } : {}),
              ...(s.boundsEnd ? { end: s.boundsEnd } : {}),
            }
          : undefined,
      clocks: s.timeOfDay,
      anchors: s.when,
      eventNouns: s.eventNouns,
      dayOfWeek: s.dayOfWeek,
      offset: s.offset,
      offsetMin: s.offsetMin,
      offsetMax: s.offsetMax,
      monthDays: s.dayOfMonth,
      weekdayOrdinal: s.weekdayOrdinal,
      activityTiming: s.activityTiming,
      clockWindow: s.clockWindow,
      eventWindow: s.eventWindow,
      occurrenceCap: s.occurrenceCap,
    });
    if (s.sharedCount) recurrence.sharedCount = s.sharedCount;
    if (s.clockQualifier && s.when?.length === 1 && s.when[0] === s.clockQualifier &&
        canQualifyDailyClock(recurrence, s.clockQualifier)) recurrence.clockQualifier = s.clockQualifier;
    if (
      recurrence.frequency === undefined &&
      recurrence.period &&
      recurrence.periodUnit &&
      (recurrence.clocks?.length ?? 0) > 1 &&
      !recurrence.anchors?.length
    ) {
      const clocks = new Set(recurrence.clocks).size;
      if (recurrence.periodUnit === "d") recurrence.frequency = clocks;
      else if (recurrence.periodUnit === "wk" && recurrence.period === 1 && s.dayOfWeek?.length)
        recurrence.frequency = clocks * new Set(s.dayOfWeek).size;
    }
  }
  // Delay, safety and phase fields alone do not define a recurrence.
  if (recurrence && !Object.keys(recurrence).some(
    key => recurrence![key as keyof CanonicalRecurrence] !== undefined
  )) recurrence = undefined;
  // An anchored length constrains the absolute window without replacing it.
  const anchoredLength =
    recurrence?.calendarWindow && (recurrence.courseLength || recurrence.courseLengthRange)
      ? { quantity: recurrence.courseLength, range: recurrence.courseLengthRange }
      : undefined;
  if (anchoredLength) {
    recurrence!.courseLength = undefined;
    recurrence!.courseLengthRange = undefined;
  }
  const timingCoding = timingCodingFromSig(s?.timingCode, s);
  const targetCount = clause.site?.administrationTargetCount;
  const target = clause.site
    ? {
        text: clause.site.text,
        ...(clause.site.coding ? { coding: [clause.site.coding] } : {}),
      }
    : undefined;
  let limits: CanonicalAdministration["limits"] = s?.maxDosePerPeriod?.map(limit => ({
    scope: "period",
    amount: quantity(limit.amount, limit.unit, limit.amountComparator),
    period: quantity(limit.period, limit.periodUnit, limit.periodComparator)
  }));
  for (const limit of s?.maxDosePerAdministration ?? [])
    (limits ??= []).push({ scope: "administration", amount: quantity(limit.amount, limit.unit, limit.amountComparator) });
  const unresolvedLimits = unresolvedMaximumLimits(clause);
  if (unresolvedLimits) (limits ??= []).push(...unresolvedLimits);
  const instructions = unresolvedLimits
    ? clause.additionalInstructions?.filter(instruction => !instruction.unresolvedMaximum && !instruction.textualMaximum)
    : clause.additionalInstructions;
  const administration: CanonicalAdministration = Object.assign({
    kind: "administration" as const,
    stageOrdinal,
    onsetDays: s?.treatmentStartOffsetDays,
    onsetReference: s?.phaseStartReference,
  }, phaseStart ? { phaseStart } : {}, {
    phaseEnd: clause.clinicalAdjuncts?.courseEnd,
    syntax: clause,
    text,
    patientInstruction: clause.patientInstruction,
    additionalInstructions: instructions?.map((instruction) => ({
      ...(instruction.text !== undefined ? { text: instruction.text } : {}),
      ...(instruction.coding ? { coding: [{
        ...instruction.coding,
        system: instruction.coding.system ?? "http://snomed.info/sct",
      }] } : {}),
    })),
    amounts: amounts(clause),
    schedule: s
      ? {
          recurrence,
          ...(s.timingCode || (s.timingTextIsLiteral && s.timingText) ? { code: timingCoding
            ? { text: s.timingText ?? s.timingCode, coding: [timingCoding] }
            : { text: s.timingText ?? s.timingCode } } : {}),
          ...(s.calendarEvents?.length
            ? {
                explicitEvents: s.calendarEvents.map((event) => event.fhirDateTime ?? event.isoDate),
              }
            : {}),
        }
      : undefined,
    target,
    targetCount,
    route: clause.route
      ? { text: clause.route.text, ...(clause.route.code ? { coding: [{ code: clause.route.code }] } : {}) }
      : undefined,
    method: clause.method
      ? { text: clause.method.text,
          ...(clause.method._text ? { _text: clause.method._text } : {}),
          ...(clause.method.coding ? { coding: [clause.method.coding] } : {}) }
      : undefined,
    asNeeded: clause.prn?.enabled,
    predicate: clause.clinicalAdjuncts?.condition,
    calendarPredicate: clause.clinicalAdjuncts?.calendarDayCondition,
    excludedDates: clause.clinicalAdjuncts?.excludedDates,
    excludedWeekdays: clause.clinicalAdjuncts?.excludedWeekdays,
    delayMinutes: s?.administrationOffsetMinutes,
    cycleDays: s?.cycleDayConstraint,
    anchoredLength,
    ...(limits?.length ? { safety: { maximaDeclared: true, ...(unresolvedLimits ? { requiresReview: true } : {}) } } : {}),
    limits,
  });
  if (!clause.schedule && clause.provisionalSchedule) {
    administration.provisionalSchedule = administration.schedule;
    delete administration.schedule;
  }
  const doseAllocation = doseAllocationForTargets(
    clause.dose?.unitIdentity ?? clause.dose?.unit, targetCount, clause.dose?.allocation);
  if (doseAllocation !== undefined) administration.doseAllocation = doseAllocation;
  if (administration.amounts?.length && clause.instructionGraph?.primaryOwnership?.unresolvedFollowUpDose)
    administration.unresolvedFollowUpDose = true;
  if (clause.clinicalAdjuncts?.conditionTarget?.allocationUnresolved) {
    administration.conditionAllocationUnresolved = true;
    administration.conditionTarget = clause.clinicalAdjuncts.conditionTarget;
  }
  if (clause.site?.spatialRelation) administration.siteSpatialRelation = clause.site.spatialRelation;
  // Complete native wording can be owned without a dose or action graph.
  // Only the producer can identify its default output. A partial graph may
  // retain opaque advice separately, but cannot own custom formatter wording.
  // Recognized maxima already own their full text through typed safety.
  // A selected child whose authored projection differs receives regenerated
  // default text; that text is owned even when the member has measured amounts.
  if (text !== undefined && (unresolvedLimits !== undefined ||
      // The selected clause owns its complete default label even when
      // there is a measured dose and no separate instruction graph.
      nativeDefaultText && (clause.sourceProjectionVerified === false ||
        !clause.instructionGraph && !clause.leftovers.length) ||
      (clause.instructionGraph?.actions.length ||
        nativeDefaultText && !clause.leftovers.length && clause.instructionGraph?.opaqueSpans?.length) &&
      !administrationHasAmountFacts(administration)))
    administration.provenance = {
      format: "syntax", data: {},
      sourceTextAgreed: nativeDefaultText || unresolvedLimits !== undefined
    };
  const cadenceProof = derivedTimingCode(s?.cadenceCodeDerived, administration.schedule?.code, recurrence);
  if (cadenceProof) {
    const provenance = administration.provenance ??= { format: "syntax", data: {} };
    provenance.derivedTimingCode = cadenceProof.derivedTimingCode;
    provenance.derivedTimingRepeat = cadenceProof.derivedTimingRepeat;
  }
  const carrier = clause.clinicalQuantity?.carrierVolume;
  if (carrier) {
    administration.carrierVolume = { ...carrier };
    if (clause.clinicalQuantity?.carrierMaterial)
      administration.carrierMaterial = clause.clinicalQuantity.carrierMaterial.text;
  }
  return administration;
}
/** Calendar tracks use explicit dates; not offsets from treatment start. */
export function precedingCalendarDay(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return undefined;
  }
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Dates without times are inclusive local calendar days, never UTC timestamps. */
export function orderedCalendarBounds(earlier: string, later: string): boolean {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/u;
  if (dateOnly.test(earlier) && dateOnly.test(later)) return earlier < later;
  if (dateOnly.test(earlier) || dateOnly.test(later)) return false;
  const left = Date.parse(earlier);
  const right = Date.parse(later);
  return Number.isFinite(left) && Number.isFinite(right) && left < right;
}

export function clinicalBoundary(
  position: RegimenPosition | { value: number; unit: string }
): CanonicalBoundary {
  return {
    anchor: "treatment-start",
    displacement: {
      value: position.value,
      unit: position.unit,
      code: position.unit,
      system: "http://unitsofmeasure.org",
    },
  };
}
function boundaryForOnset(a: CanonicalAdministration): CanonicalBoundary {
  const boundary: CanonicalBoundary = { anchor: a.onsetReference! };
  if (a.onsetDays !== undefined)
    boundary.displacement = clinicalBoundary({ value: a.onsetDays, unit: "d" }).displacement;
  return boundary;
}
/** Transfer a track-owned calendar cut without replacing authored duration. */
function applyParallelCalendarWindow(
  a: CanonicalAdministration, end: string | undefined, start?: string
): void {
  if (!end && !start) return;
  const recurrence = (a.schedule ??= {}).recurrence ??= {};
  const window = recurrence.calendarWindow ??= {};
  if (start) window.start = start;
  if (end) window.end = end;
  if (recurrence.courseLength || recurrence.courseLengthRange) {
    a.anchoredLength = { quantity: recurrence.courseLength, range: recurrence.courseLengthRange };
    recurrence.courseLength = undefined;
    recurrence.courseLengthRange = undefined;
  }
}

export function courseFromParallel(
  regimen: Extract<CanonicalParallelRegimen, { kind: "resolved" }>,
  clauseTexts: readonly (string | undefined)[],
  instruction: string,
  nativeDefaultText = false
): CanonicalCourse {
  const stages: CanonicalStage[] = [];
  for (const stage of regimen.stages) {
    const administrations: CanonicalAdministration[] = [];
    for (const item of stage.components) {
      const a = administrationFromClause(item.clause, clauseTexts[item.member], stage.sequence, item.phaseStart, nativeDefaultText);
      // The selected track supplies the execution window; syntax still
      // records only the authored dates and lengths.
      applyParallelCalendarWindow(a, item.effectiveBoundsEnd, item.effectiveBoundsStart);
      a.sourceMember = item.member;
      if (item.phasePredecessors) a.phasePredecessors = item.phasePredecessors.slice();
      if (item.phaseOrigin) a.phaseOrigin = clinicalBoundary(item.phaseOrigin).displacement;
      administrations.push(a);
    }
    stages.push({
      administrations,
      ...(stage.sequence > 1 ? { start: clinicalBoundary(stage.start) } : {}),
      ...(stage.end ? { end: clinicalBoundary(stage.end) } : {}),
    });
  }
  return { kind: "course", instruction, stages };
}

/** Preserve independent member origins when global stage cuts are unresolved.
 * Each member retains its own course length; an uncertain transition never
 * supplies the origin or end of another track. */
export function courseFromPartialParallel(
  regimen: Extract<CanonicalParallelRegimen, { kind: "unresolved" }>,
  clauseTexts: readonly (string | undefined)[],
  instruction: string,
  nativeDefaultText = false
): CanonicalCourse {
  const administrations: CanonicalAdministration[] = [];
  let trackCycles: CanonicalCourse["trackCycles"];
  for (const track of regimen.tracks ?? []) {
    const cycle = track.repeatCycle ? { members: [] as number[], interval: track.repeatCycle,
      ...(track.repeatCount !== undefined ? { count: track.repeatCount } : {}) } : undefined;
    if (cycle) (trackCycles ??= []).push(cycle);
    let priorStart = administrations.length, priorEnd = priorStart;
    for (let index = 0; index < track.phases.length; index++) {
      const phase = track.phases[index];
      const phaseStart = administrations.length;
      let predecessors: number[] | undefined;
      let calendarPredecessors: number[] | undefined;
      let finitePredecessors: boolean | undefined;
      let datedReplacement = false;
      for (const item of phase.members) {
        let dependsOnPrevious = false;
        const a = administrationFromClause(item.clause, clauseTexts[item.member], 1, item.phaseStart, nativeDefaultText);
        a.sourceMember = item.member;
        cycle?.members.push(item.member);
        // An inferred successor cut cannot replace the clause's authored end.
        if (!a.phaseEnd && phase.phaseEnd) a.phaseEnd = phase.phaseEnd;
        // Keep the authored clause in syntax; only this owned execution window
        // receives the calendar end inferred within its independent track.
        applyParallelCalendarWindow(a, item.effectiveBoundsEnd);
        if (!a.phaseStart) {
          if (a.onsetReference === "treatment-day-start") a.phaseStart = boundaryForOnset(a);
          else if (isPreviousPhaseAnchor(a.onsetReference) && index > 0) {
            a.phaseStart = boundaryForOnset(a);
            dependsOnPrevious = true;
          } else if (a.onsetDays !== undefined)
            a.phaseOrigin = clinicalBoundary({ value: a.onsetDays, unit: "d" }).displacement;
          else if (phase.kind === "relative" && phase.start) {
            if (phase.startReference)
              a.phaseStart = { anchor: phase.startReference, displacement: clinicalBoundary(phase.start).displacement };
            else a.phaseOrigin = clinicalBoundary(phase.start).displacement;
          } else if (!a.schedule?.explicitEvents?.length &&
              (phase.kind === "relative" || index > 0 && !item.clause.schedule?.boundsStart)) {
            // An implicit cut after a declared finite phase belongs to that
            // track's actual completion, never to an unrelated parallel member.
            // Execution retains ownership of the actual count/date arithmetic.
            if (index > 0 && finitePredecessors === undefined) {
              finitePredecessors = priorEnd > priorStart;
              for (let parent = priorStart; finitePredecessors && parent < priorEnd; parent++) {
                const previous = administrations[parent], repeat = previous.schedule?.recurrence;
                const count = repeat?.count ?? repeat?.sharedCount?.count;
                const countMax = repeat?.countMax ?? repeat?.sharedCount?.countMax;
                finitePredecessors = Boolean(previous.phaseEnd || repeat?.calendarWindow?.end ||
                  previous.schedule?.explicitEvents?.length ||
                  repeat?.courseLength?.value !== undefined &&
                    !repeat.courseLength.comparator ||
                  previous.anchoredLength?.quantity?.value !== undefined &&
                    !previous.anchoredLength.quantity.comparator ||
                  count !== undefined &&
                    (countMax === undefined || countMax === count) ||
                  count === undefined && repeat?.anchors?.length === 1 && repeat.anchors[0] === "IMD" &&
                    !repeat.clocks?.length && repeat.frequency === undefined && repeat.frequencyMax === undefined &&
                    repeat.period === undefined && repeat.periodMax === undefined && repeat.periodUnit === undefined &&
                    (countMax === undefined || countMax === 1));
              }
            }
            if (finitePredecessors) dependsOnPrevious = true;
            else a.phaseStart = { anchor: "unresolved" };
          }
        }
        // A dated replacement still belongs to this track even when its
        // predecessor began earlier. Execution owns the successor's local
        // calendar, clock or event boundary; the compiler retains only the selected
        // relation. An event successor still waits for an authored finite predecessor.
        if (index > 0 && priorEnd > priorStart && administrationHasDatedStart(a, undefined, true)) {
          dependsOnPrevious = true;
          datedReplacement = true;
        }
        if (!dependsOnPrevious && index > 0 && a.schedule?.explicitEvents?.length) {
          // A precise event on this selected successor track owns a cut that
          // precedingCalendarDay cannot express. Retain the relation, leaving
          // the exact instant to execution; an authored predecessor event list
          // still owns its completion rather than becoming a recurrence cut.
          const exactEventOpening = a.schedule.explicitEvents.every(event => event.length > 10);
          if (!calendarPredecessors) {
            calendarPredecessors = [];
            for (let parent = priorStart; parent < priorEnd; parent++) {
              const previous = administrations[parent];
              if (track.phases[index - 1].members[parent - priorStart].boundsEndBasis !== "next-phase-start" &&
                  (!exactEventOpening || previous.schedule?.explicitEvents?.length)) continue;
              previous.phasePredecessors ??= [];
              calendarPredecessors.push(previous.sourceMember!);
            }
          }
          if (calendarPredecessors.length) {
            a.phasePredecessors = calendarPredecessors;
            datedReplacement = true;
          }
        }
        if (dependsOnPrevious) {
          if (!predecessors) {
            predecessors = [];
            for (let parent = priorStart; parent < priorEnd; parent++) {
              const previous = administrations[parent];
              previous.phasePredecessors ??= [];
              predecessors.push(previous.sourceMember!);
            }
          }
          a.phasePredecessors = predecessors;
        }
        administrations.push(a);
      }
      // Undated members of this selected replacement share its predecessor
      // dependency. Their own clocks remain local to the resolved phase floor.
      const replacementPredecessors = predecessors ?? calendarPredecessors;
      if (datedReplacement && replacementPredecessors) for (let member = phaseStart; member < administrations.length; member++) {
        const a = administrations[member];
        if (a.phaseStart?.anchor === "unresolved") {
          a.phaseStart = undefined;
          a.phasePredecessors = replacementPredecessors;
        }
      }
      priorStart = phaseStart;
      priorEnd = administrations.length;
    }
  }
  return { kind: "course", instruction, stages: [{ administrations }], ...(trackCycles ? { trackCycles } : {}) };
}

/** An unchanged source date keeps its calendar/provenance. Edited native
 * ISO dates supply their own date parts; a source calendar must not reinterpret
 * a replacement date. This is a structural display view, not a date parser. */
export function calendarEventsForAdministration(
  timing: NonNullable<CanonicalAdministration["schedule"]>, source?: CanonicalCalendarEventExpr[]
): CanonicalCalendarEventExpr[] | undefined {
  const current = timing.explicitEvents;
  if (!current?.length) return undefined;
  let unchanged = source?.length === current.length;
  if (unchanged) {
    for (let index = 0; index < current.length; index++)
      if ((source![index].fhirDateTime ?? source![index].isoDate) !== current[index]) {
        unchanged = false;
        break;
      }
  }
  if (unchanged) return source;
  const originals = new Map<string, { events: CanonicalCalendarEventExpr[]; next: number }>();
  for (const event of source ?? []) {
    const key = event.fhirDateTime ?? event.isoDate;
    let bucket = originals.get(key);
    if (!bucket) originals.set(key, (bucket = { events: [], next: 0 }));
    bucket.events.push(event);
  }
  const events: CanonicalCalendarEventExpr[] = [];
  for (const value of current) {
    const saved = originals.get(value);
    if (saved && saved.next < saved.events.length) {
      events.push(saved.events[saved.next++]);
      continue;
    }
    // A reduced-precision date has no authored day. Leave it in native
    // explicitEvents for raw realization instead of inventing date parts.
    if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/u.test(value)) continue;
    const isoDate = value.slice(0, 10);
    events.push({
      isoDate,
      ...(value === isoDate ? {} : { fhirDateTime: value }),
      calendar: "gregory",
      calendarYear: Number(value.slice(0, 4)),
      month: Number(value.slice(5, 7)),
      day: Number(value.slice(8, 10)),
      sourceText: value,
    });
  }
  return events.length ? events : undefined;
}

/** Grammar annotations belong to the instruction they describe. An edited
 * native text/code receives a new view, while an untouched instruction keeps
 * its localization and typed source evidence. */
function additionalInstructionsForAdministration(a: CanonicalAdministration): CanonicalSigClause["additionalInstructions"] {
  if (!a.additionalInstructions) return undefined;
  const source = a.syntax?.additionalInstructions;
  const matches = (instruction: NonNullable<CanonicalSigClause["additionalInstructions"]>[number],
    original: NonNullable<typeof source>[number] | undefined) => {
    const code = instruction.coding;
    return original && original.text === instruction.text && code?.code === original.coding?.code &&
      codingSystemWithSnomedDefault(code) === codingSystemWithSnomedDefault(original.coding) &&
      code?.display === original.coding?.display && code?.version === original.coding?.version;
  };
  return a.additionalInstructions.map((instruction, index) => {
    const coding = selectAdditionalInstructionCoding(instruction.coding);
    const text = additionalInstructionFallbackText(instruction, coding);
    const view = { text, coding };
    let original = source?.[index];
    if (!matches(view, original)) {
      // Reordering/removing an earlier instruction must not attach its source
      // language evidence to another instruction.
      original = undefined;
      for (const item of source ?? []) if (matches(view, item)) { original = item; break; }
    }
    // Keep selected syntax and the supplied Coding display together.
    // Whole-instruction translations remain authoritative.
    if ((coding as FhirR6Coding | undefined)?._display || original?.coding?._display) {
      const textTranslations = getPrimitiveTranslations((instruction as FhirR6CodeableConcept)._text, original?.i18n);
      return Object.assign({}, original, view, { i18n: textTranslations });
    }
    return original ?? view;
  });
}

/** Correct only a recognized label that contradicts the live symptom code.
 * Qualified or opaque authored reasons retain their extra clinical detail. */
function prnReasonForDisplay(reason: CanonicalPrnReasonExpr | undefined): CanonicalPrnReasonExpr | undefined {
  const reconciled = currentNominalPrnReason(reason);
  if (reconciled !== reason) return reconciled;
  const coding = reason?.coding;
  const label = reason?.text ?? coding?.display;
  if (!reason || !coding?.code || !label) return reason;
  const previous = DEFAULT_PRN_REASON_DEFINITIONS[normalizePrnReasonKey(label)]?.coding;
  const system = coding.system ?? SNOMED_SYSTEM;
  if (!previous?.code || previous.code === coding.code && (previous.system ?? SNOMED_SYSTEM) === system)
    return reason;
  const current = findPrnReasonDefinitionByCoding(system, coding.code);
  const text = current?.text ?? current?.coding?.display;
  if (!current || !text) return reason;
  return Object.assign({}, reason, {
    text, i18n: current.i18n,
    coding: Object.assign({}, coding, {
      display: current.coding?.display ?? text,
      i18n: current.coding?.i18n ?? current.i18n
    })
  });
}

/** The grammar's compact dose range has one shared unit and no endpoint
 * operators. Rich native ranges must retain each independently authored
 * endpoint instead of compressing them into a misleading scalar-unit view. */
export function compactDoseRange(range: CanonicalRange): boolean {
  const low = range.low, high = range.high;
  if (low?.comparator || high?.comparator) return false;
  return low?.value === undefined || high?.value === undefined ||
    (low.unit || getDoseQuantityUnit(low)) === (high.unit || getDoseQuantityUnit(high));
}

/** Endpoint labels can differ without changing the shared clinical unit. */
export function doseRangeNeedsEndpointPreview(range: CanonicalRange, locale?: string): boolean {
  return !compactDoseRange(range) || doseRangeLabelsDiffer(range, locale);
}

function doseRangeLabelsDiffer(range: CanonicalRange, locale?: string): boolean {
  const low = range.low, high = range.high;
  if (low?.value === undefined || high?.value === undefined) return false;
  const lowUnit = low.unit || getDoseQuantityUnit(low);
  const highUnit = high.unit || getDoseQuantityUnit(high);
  const lowTranslation = getPrimitiveTranslation((low as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit, locale);
  const highTranslation = getPrimitiveTranslation((high as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit, locale);
  return (lowTranslation?.trim() ? lowTranslation : lowUnit) !==
    (highTranslation?.trim() ? highTranslation : highUnit);
}

/** Project native live facts back into the existing grammar realization view.
 * This is NOT a parser and reads no wire object: grammar evidence and source
 * spans remain unchanged; edited dose/schedule/guard values are authoritative.
 */
export function clauseForAdministration(a: CanonicalAdministration, options?: ParseOptions): CanonicalSigClause {
  const rawText=a.syntax?.rawText??a.text??"";
  const base=a.syntax;
  // ES6 object spread is emitted as per-property defineProperty helper loops.
  // A straight shallow copy plus assignments keeps this hot rendering view
  // cheap without caching stale data or copying its source graph recursively.
  const result:CanonicalSigClause=base?Object.assign({},base):{
    kind:"administration",rawText,raw:{text:rawText,start:0,end:rawText.length,tokenIndices:[]},
    leftovers:[],evidence:[],confidence:1
  };
  if (a.provenance?.sourceTextAgreed === true) result.sourceWordingAgreed = true;
  if (a.provenance?.sourceTextVerified !== undefined)
    result.sourceProjectionVerified = a.provenance.sourceTextVerified;
  if (a.provenance?.sourceHasStructuredClocks !== undefined)
    result.sourceHasStructuredClocks = a.provenance.sourceHasStructuredClocks;
  if (a.provenance?.sourceHasStructuredEvents !== undefined)
    result.sourceHasStructuredEvents = a.provenance.sourceHasStructuredEvents;
  if (a.provenance?.sourceHasStructuredSite !== undefined)
    result.sourceHasStructuredSite = a.provenance.sourceHasStructuredSite;
  // A single untyped or ordered amount supplies the compact dose. Native
  // role coding remains complete; multiple amounts keep independent labels.
  const value=primaryAdministrationAmount(a);
  if(value?.quantity){
    const unitIdentity = a.target || a.siteReference || value.quantity.unit == null
      ? getDoseQuantityUnit(value.quantity) || undefined : undefined;
    const translatedUnit = getPrimitiveTranslation(
      (value.quantity as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit,
      options?.i18n?.locale ?? options?.locale ?? options?.i18n?.inherit ?? "en");
    result.dose={value:value.quantity.value,
      unit:translatedUnit?.trim() ? translatedUnit : value.quantity.unit ?? unitIdentity,unitIdentity};
    if (base?.dose?.defaulted) {
      result.dose.defaulted = true;
      result.dose.defaultedUnit = base.dose.defaultedUnit;
    }
    if(value.quantity.comparator)result.dose.comparator=value.quantity.comparator;
  }else if(value?.range && compactDoseRange(value.range)){
    const endpoint = value.range.low?.value !== undefined ? value.range.low : value.range.high;
    const locale = options?.i18n?.locale ?? options?.locale ?? options?.i18n?.inherit ?? "en";
    const distinctLabels = doseRangeLabelsDiffer(value.range, locale);
    const translatedUnit = distinctLabels ? undefined : getPrimitiveTranslation(
      (endpoint as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit, locale);
    const unitIdentity = getDoseQuantityUnit(endpoint) ||
      getDoseQuantityUnit(value.range.high?.value !== undefined ? value.range.high : value.range.low) || undefined;
    // The calculation unit can be a technical code (e.g. [iU]). Use the
    // valued endpoint’s authored label for display, as for a scalar quantity;
    // do not borrow a label from an endpoint without a value.
    const unit = translatedUnit?.trim() ? translatedUnit : endpoint?.unit || unitIdentity;
    result.dose={range:{low:value.range.low?.value,high:value.range.high?.value},unit};
    if (distinctLabels || translatedUnit?.trim() || unit!==unitIdentity) result.dose.unitIdentity = unitIdentity;
  }else result.dose=undefined;
  if (result.dose && a.doseAllocation !== undefined) result.dose.allocation = a.doseAllocation;
  if (a.schedule) result.schedule = scheduleForAdministration(a, a.schedule, base?.schedule);
  else if (a.provisionalSchedule) result.schedule = undefined;
  else {
    // Cycle eligibility is a modifier in its own right, even without a Timing.
    result.schedule = a.delayMinutes !== undefined ? { administrationOffsetMinutes: a.delayMinutes } : undefined;
    if (a.cycleDays) (result.schedule ??= {}).cycleDayConstraint = a.cycleDays;
  }
  if (a.provisionalSchedule)
    result.provisionalSchedule = scheduleForAdministration(a, a.provisionalSchedule, base?.provisionalSchedule);
  else delete result.provisionalSchedule;
  result.clinicalAdjuncts=base?.clinicalAdjuncts?Object.assign({},base.clinicalAdjuncts):{};
  result.clinicalAdjuncts.condition=a.predicate;
  result.clinicalAdjuncts.calendarDayCondition=a.calendarPredicate;
  result.clinicalAdjuncts.excludedDates=a.excludedDates;
  result.clinicalAdjuncts.excludedWeekdays=a.excludedWeekdays;
  if (a.conditionTarget) result.clinicalAdjuncts.conditionTarget = a.conditionTarget;
  if (a.conditionAllocationUnresolved) result.clinicalAdjuncts.conditionTarget = {
    ...result.clinicalAdjuncts.conditionTarget, allocationUnresolved: true
  };
  result.patientInstruction=a.patientInstruction;
  if (a.additionalInstructions || base?.additionalInstructions)
    result.additionalInstructions=additionalInstructionsForAdministration(a);
  if (a.asNeeded === false) result.prn=undefined;
  else if (a.asNeeded) {
    result.prn=base?.prn?Object.assign({},base.prn):{enabled:true};
    result.prn.enabled=true;
  } else result.prn=base?.prn;
  if (result.prn && (a.provenance?.sourceTextVerified === false || result.prn.reason?.nominalWording ||
      result.prn.reasons?.some(reason => reason.nominalWording))) {
    const prn = result.prn;
    let reasons = prn.reasons;
    for (let index = 0; index < (prn.reasons?.length ?? 0); index++) {
      const original = prn.reasons![index], current = prnReasonForDisplay(original)!;
      if (current === original) continue;
      if (reasons === prn.reasons) reasons = prn.reasons!.slice();
      reasons![index] = current;
    }
    const reason = prn.reason === prn.reasons?.[0] ? reasons?.[0] : prnReasonForDisplay(prn.reason);
    if (reason !== prn.reason || reasons !== prn.reasons) {
      result.prn = Object.assign({}, prn);
      result.prn.reason = reason;
      result.prn.reasons = reasons;
      result.sourceProjectionVerified = false;
    }
  }
  const routeCode = routeCodeFromCodings(a.route?.coding);
  const codedTechnique = administrationTechniqueFromCodings(a.route?.coding);
  result.administrationTechnique = codedTechnique ?? base?.administrationTechnique;
  const routeDisplay = codedTechnique
    ? routeCode && ROUTE_TEXT[routeCode]
    : routeDisplayForFormat(a.route, routeCode,
      options?.i18n?.locale ?? options?.locale ?? options?.i18n?.inherit ?? "en");
  const routeText = typeof routeDisplay === "string" ? routeDisplay : undefined;
  const codingDisplay = typeof routeDisplay === "object" ? routeDisplay.codingDisplay : undefined;
  if(routeCode || routeText || codingDisplay){
    const same=routeCode===base?.route?.code&&routeText===base?.route?.text&&
      codingDisplay===base?.route?.codingDisplay;
    result.route=same&&base?.route?Object.assign({},base.route):{};
    result.route.code=routeCode;
    result.route.text=routeText;
    if (codingDisplay !== undefined) result.route.codingDisplay=codingDisplay;
  }else result.route=undefined;
  // Retain the complete concept while sharing the interchange site selector.
  const targetCode = selectPreferredSiteCoding(a.target);
  const siteReference = a.siteReference as (typeof a.siteReference & { _display?: FhirR6PrimitiveElement });
  const siteReferenceText = siteReference
    ? getPrimitiveTranslation(siteReference._display,
      options?.i18n?.locale ?? options?.locale ?? options?.i18n?.inherit ?? "en") ?? siteReference.display
    : undefined;
  if(a.target){
    const changedCode=base?.site?.coding?.code!==targetCode?.code ||
      (base?.site?.coding?.system??SNOMED_SYSTEM)!==(targetCode?.system??SNOMED_SYSTEM);
    // A failed whole-row source proof does not invalidate a live site's
    // qualified text. Only an exact known contradictory label licenses
    // replacing it; a coarse code keeps the authored lateralized anatomy.
    const resolvedText = a.provenance?.format !== "syntax" && a.provenance?.sourceTextVerified !== true ||
      a.target.text === undefined
      ? resolveBodySiteTargetText(a.target) : a.target.text;
    const qualified = qualifiedSiteDisplay(targetCode, resolvedText, a.target.text);
    const text = qualified ?? resolvedText ?? (targetCode?.code ? getBodySiteText(targetCode) ?? targetCode.display : undefined) ??
      siteReferenceText;
    // A decoded restriction belongs to the live site, independently of
    // whether its optional text was supplied or derived from that code.
    result.site=!changedCode&&base?.site?Object.assign({},base.site):{};
    result.site.text=text;
    result.site.administrationTargetCount=a.targetCount;
    if (targetCode?.code) {
      // Display translations belong to this live coding, not to the whole
      // site or an earlier version of the same anatomic concept.
      const coding: FhirR6Coding & { code: string } = Object.assign({}, targetCode, { code: targetCode.code });
      if (coding._display) {
        const display = getPrimitiveTranslations(coding._display, coding.i18n);
        if (display) coding.i18n = display;
      }
      result.site.coding = coding;
    }
  }else if(siteReferenceText)result.site={
    text:siteReferenceText,
    administrationTargetCount:a.targetCount
  };
  else result.site=undefined;
  if (a.siteSpatialRelation) (result.site ??= {}).spatialRelation = a.siteSpatialRelation;
  const methodCode=selectMedicationInstructionMethodCoding(a.method?.coding, options);
  if(a.method){
    const liveMethod={text:a.method.text,coding:methodCode};
    const text=resolveMedicationInstructionActionForMethod(liveMethod, options)?.display ??
      a.method.text ?? methodCode?.display ?? a.method.coding?.find(coding => coding.display)?.display;
    const same=text===base?.method?.text&&methodCode?.code===base?.method?.coding?.code;
    result.method=same&&base?.method?Object.assign({},base.method):{};
    result.method.text=text;
    // As on wire import, only the live authored text owns its translations.
    const authored = a.method as typeof a.method & { _text?: FhirR6PrimitiveElement };
    result.method._text = authored.text === undefined || text === authored.text ? authored._text : undefined;
    if(methodCode)result.method.coding=methodCode;
  }else result.method=undefined;
  return result;
}

/** Decode the supplied timing and its matching selected source view once. */
function scheduleForAdministration(
  a: CanonicalAdministration, timing: NonNullable<CanonicalAdministration["schedule"]>,
  source?: CanonicalSigClause["schedule"]
): NonNullable<CanonicalSigClause["schedule"]> {
  const r = timing.recurrence;
  const length = r?.courseLength ?? a.anchoredLength?.quantity;
  const range = r?.courseLengthRange ?? a.anchoredLength?.range;
  const schedule:NonNullable<CanonicalSigClause["schedule"]>=source?Object.assign({},source):{};
  schedule.count=r?.count;schedule.countMax=r?.countMax;
  if(r?.sharedCount)schedule.sharedCount=r.sharedCount;
  else if(schedule.sharedCount)delete schedule.sharedCount;
  schedule.frequency=r?.frequency;schedule.frequencyMax=r?.frequencyMax;
  if(r?.frequencyWithinDay)schedule.frequencyWithinDay=true;
  else if(schedule.frequencyWithinDay)delete schedule.frequencyWithinDay;
  schedule.period=r?.period;schedule.periodMax=r?.periodMax;schedule.periodUnit=r?.periodUnit;
  schedule.administrationDuration=r?.occurrenceDuration;schedule.administrationDurationMax=r?.occurrenceDurationMax;
  schedule.administrationDurationUnit=r?.occurrenceDurationUnit;
  schedule.administrationDurationComparator=r?.occurrenceDurationComparator;
  schedule.administrationDurationRange=r?.occurrenceDurationRange;
  schedule.duration=length?.value??range?.low?.value;schedule.durationMax=range?.high?.value;
  schedule.durationIsRange=range ? true : undefined;
  const duration = length ?? (range?.low?.value !== undefined ? range.low : range?.high);
  schedule.durationUnit=getQuantityDurationUnit(duration);
  schedule.durationMaxUnit=getQuantityDurationUnit(range?.high);
  schedule.durationUnitLabel=duration?.unit ?? (!schedule.durationUnit ? duration?.code : undefined);
  schedule.durationMaxUnitLabel=range?.high?.unit ?? (!schedule.durationMaxUnit ? range?.high?.code : undefined);
  schedule.durationComparator=length?.comparator??range?.low?.comparator;
  schedule.durationMaxComparator=range?.high?.comparator;
  schedule.boundsStart=r?.calendarWindow?.start;schedule.boundsEnd=r?.calendarWindow?.end;
  if (timing.explicitEvents?.length || source?.calendarEvents)
    schedule.calendarEvents=calendarEventsForAdministration(timing, source?.calendarEvents);
  schedule.timeOfDay=r?.clocks;schedule.when=r?.anchors;if(r?.eventNouns)schedule.eventNouns=r.eventNouns;schedule.dayOfWeek=r?.dayOfWeek;
  if (r?.clockQualifier && r.anchors?.length === 1 && r.anchors[0] === r.clockQualifier &&
      canQualifyDailyClock(r, r.clockQualifier)) schedule.clockQualifier = r.clockQualifier;
  else if (schedule.clockQualifier) delete schedule.clockQualifier;
  schedule.dayOfMonth=r?.monthDays;schedule.weekdayOrdinal=r?.weekdayOrdinal as typeof schedule.weekdayOrdinal;
  schedule.activityTiming=r?.activityTiming;schedule.eventWindow=r?.eventWindow;schedule.clockWindow=r?.clockWindow;
  schedule.occurrenceCap=r?.occurrenceCap;schedule.offset=r?.offset;schedule.offsetMin=r?.offsetMin;schedule.offsetMax=r?.offsetMax;
  schedule.administrationOffsetMinutes=a.delayMinutes;schedule.cycleDayConstraint=a.cycleDays;
  let limits:NonNullable<typeof schedule.maxDosePerPeriod>|undefined;
  let administrationLimits: typeof schedule.maxDosePerAdministration;
  // Incomplete quantities remain native limits and part of the default preview;
  // the compact callback fields describe only supplied numeric values.
  for(const limit of a.limits??[]){
    if (limit.scope === "administration" && limit.amount?.value !== undefined) {
      (administrationLimits ??= []).push({ amount: limit.amount.value, unit: limit.amount.unit ?? limit.amount.code ?? "",
        amountComparator: limit.amount.comparator });
    }
    if(limit.scope!=="period"||limit.amount?.value===undefined||limit.period?.value===undefined)continue;
    (limits??=[]).push({amount:limit.amount.value,unit:limit.amount.unit??limit.amount.code??"",
      amountComparator:limit.amount.comparator,period:limit.period.value,
      periodUnit:(getQuantityDurationUnit(limit.period)??limit.period.code??limit.period.unit) as NonNullable<typeof schedule.periodUnit>,periodComparator:limit.period.comparator});
  }
  schedule.maxDosePerPeriod=limits;
  if (administrationLimits) schedule.maxDosePerAdministration=administrationLimits;
  else delete schedule.maxDosePerAdministration;
  const coding = preferredTimingCoding(timing);
  const displayOnly = !coding && timing.code?.text === undefined ? codeLessTimingDisplay(timing) : undefined;
  const literalTimingText = coding ? !isPreviewTimingCoding(coding) : displayOnly !== undefined;
  schedule.sourceTimingCoding = coding;
  schedule.timingCode = literalTimingText ? undefined : timingCodeMeaning(coding) ?? timing.code?.text;
  schedule.timingText = coding
    ? timing.code?.text ?? (literalTimingText ? coding.display ?? coding.code : undefined)
    : displayOnly;
  schedule.timingTextIsLiteral = literalTimingText ? true : undefined;
  preserveClockLabel(schedule, coding, coding ? undefined : timing.code?.text);
  return schedule;
}

/** Compose the already-scoped administrations into a single clinical course.
 * Stable stage order belongs here, not to R5 sequences or R6 conversion.
 * Relative phase starts, shared delays and shared ends are lowered from
 * existing typed facts once; independent component timing is not overwritten. */
export function courseFromAdministrations(
  members: readonly CanonicalAdministration[],
  instruction: string,
  cycleInterval?: CanonicalMeasure,
  repeatCount?: number
): CanonicalCourse {
  const byStage = new Map<number, CanonicalAdministration[]>();
  for (const member of members) {
    const key = member.stageOrdinal ?? 1;
    let group = byStage.get(key);
    if (!group) byStage.set(key, (group = []));
    group.push(member);
  }
  const stages: CanonicalStage[] = [];
  for (const key of [...byStage.keys()].sort((a, b) => a - b)) {
    let administrations = byStage.get(key)!;
    const first = administrations[0];
    // A standalone procedure phase was selected by the native sequence.
    // Publish its authored local length as a typed completion bound.
    if (key > 1 && administrations.length === 1 && first.syntax?.instructionGraph?.primaryOwnership?.instructionOnly &&
        !first.anchoredLength && !first.schedule && !first.amounts?.length && !first.delayMinutes) {
      const duration = statedProcedurePhaseDuration(first.syntax.instructionGraph.actions);
      if (duration) administrations = [{ ...first, anchoredLength: { quantity: duration } }];
    }
    let start: CanonicalBoundary | undefined;
    const minutes = first.delayMinutes;
    if (
      key === 1 &&
      minutes !== undefined &&
      minutes > 0 &&
      Number.isFinite(minutes) &&
      administrations.every(a => {
        // Recognized dates and positions retain their member's offset even
        // while the timing's eligibility remains unresolved.
        const timing = a.schedule ?? a.provisionalSchedule;
        return a.delayMinutes === minutes &&
          // An independently stated origin owns the member delay. Promoting
          // it here would consume it before the contextual boundary replaces it.
          !a.phaseStart && a.onsetDays === undefined && !a.onsetReference &&
          // Even an end-only calendar window keeps its own recurrence origin.
          // Leave the elapsed delay on that member so its grid moves with it.
          !timing?.recurrence?.calendarWindow &&
          !timing?.recurrence?.clocks?.length &&
          !timing?.recurrence?.anchors?.length &&
          !timing?.explicitEvents?.length;
      })
    ) {
      // A delay stated in minutes/hours is elapsed time, including full 24h
      // multiples. Calendar-relative onsetDays has its separate path below.
      const unit = minutes % 60 === 0 ? "h" : Number.isInteger(minutes) ? "min" : "s";
      const value = unit === "h" ? minutes / 60 : unit === "min" ? minutes : minutes * 60;
      // Subsecond precision stays on the member delay rather than becoming
      // a fractional boundary in a unit that requires integral offsets.
      if (Number.isInteger(value)) start = clinicalBoundary({ unit, value });
    }
    const onset = first.onsetDays;
    const relative =
      onset !== undefined &&
      onset > 0 &&
      Number.isFinite(onset) &&
      administrations.every((a) => a.onsetDays === onset && !a.onsetReference);
    if (relative) start = clinicalBoundary({ unit: "d", value: onset! });
    else if (start) administrations = administrations.map((a) => ({ ...a, delayMinutes: undefined }));
    const reference = first.onsetReference;
    if (reference && administrations.every(a => a.onsetReference === reference && a.onsetDays === onset))
      start = boundaryForOnset(first);
    else if (administrations.some(a => a.onsetReference || !relative && a.onsetDays !== undefined))
      // A non-shared relation remains a member boundary; do not erase it or
      // silently apply one member's contextual origin to its companions.
      administrations = administrations.map(a => acceptsIndependentOnset(a.phaseStart) ? a : a.onsetReference
        ? { ...a, phaseStart: boundaryForOnset(a) }
        : a.onsetDays !== undefined && a.onsetDays >= 0 && Number.isFinite(a.onsetDays)
          ? { ...a, phaseOrigin: { value: a.onsetDays, unit: "d" } } : a);
    // Preserve the event alongside the pause. A common pause already
    // belongs to the stage, while mixed pauses stay on their own members.
    if ((reference && start?.anchor === reference || relative) &&
        administrations.some(a => acceptsIndependentOnset(a.phaseStart)))
      administrations = administrations.map(a => acceptsIndependentOnset(a.phaseStart)
        ? { ...a, onsetReference: undefined, onsetDays: undefined } : a);
    if (first.phaseStart && (!acceptsIndependentOnset(first.phaseStart) || !start &&
        !administrations.some(a => a.onsetReference || a.onsetDays !== undefined)) &&
        administrations.every(a => equalStructuredValues(a.phaseStart, first.phaseStart))) {
      // An agreed selected civil boundary owns the whole phase. Keep mixed
      // member boundaries local instead of borrowing another member's onset.
      start = first.phaseStart;
      administrations = administrations.map(a => ({ ...a, phaseStart: undefined }));
    }
    // The closing side of one shared indexed treatment window has the same
    // owner as its opening. Keep it local if any member has a different end
    // or lacks one; a peer's cutoff must never restrict such a member.
    const localEnd = first.phaseEnd, sharedEnd = (start?.anchor === "treatment-day-start" || start?.anchor === "treatment-start") &&
      localEnd?.anchor === start.anchor &&
      administrations.every(a => equalStructuredValues(a.phaseEnd, localEnd)) ? localEnd : undefined;
    if (sharedEnd) administrations = administrations.map(a => ({ ...a, phaseEnd: undefined }));
    const length = first.schedule?.recurrence?.courseLength;
    const end = sharedEnd ?? (
      key === 1 &&
      !start &&
      administrations.length > 1 &&
      length?.value !== undefined &&
      length.value > 0 &&
      Number.isInteger(length.value) &&
      !length.comparator &&
      administrations.every((a) => {
        const r = a.schedule?.recurrence,
          own = r?.courseLength;
        return (
          own?.value === length.value &&
          own?.unit === length.unit &&
          own?.code === length.code &&
          !own?.comparator &&
          (a.delayMinutes ?? 0) === 0 &&
          !a.phaseOrigin && !a.phaseStart &&
          !r?.calendarWindow?.start &&
          !r?.calendarWindow?.end
        );
      })
        ? clinicalBoundary({ value: length.value, unit: length.code ?? length.unit! })
        : undefined);
    // These stage ordinals already encode the selected sequential relation.
    // A dated replacement closes only the preceding stage's recurrences;
    // authored event lists and the original duration retain their owners.
    const previous = stages[stages.length - 1];
    if (previous) {
      const opening = earliestCalendarOpening(administrations);
      const cutoff = opening && !opening.deferred ? precedingCalendarDay(opening.start) : undefined;
      if (cutoff) previous.administrations = previous.administrations.map(administration => {
        const timing = administration.schedule, recurrence = timing?.recurrence;
        const window = recurrence?.calendarWindow;
        if (!recurrence || timing?.explicitEvents?.length ||
            window?.end && !orderedCalendarBounds(cutoff, window.end) ||
            window?.start && orderedCalendarBounds(cutoff, window.start)) return administration;
        // A later replacement caps the preceding course. It cannot extend an
        // exact dated course across a gap. An independent authored end or a
        // delayed administration retains its own window and duration owners.
        const length = administration.anchoredLength?.quantity;
        const durationEnd = window?.start && !window.end && !administration.delayMinutes &&
          length && !administration.anchoredLength?.range ? anchoredScheduleDurationEnd({
            boundsStart: window.start, duration: length.value, durationComparator: length.comparator,
            durationUnit: getQuantityDurationUnit(length)
          }) : undefined;
        const end = durationEnd && orderedCalendarBounds(durationEnd, cutoff) ? durationEnd : cutoff;
        return { ...administration,
          anchoredLength: administration.anchoredLength ?? (recurrence.courseLength || recurrence.courseLengthRange
            ? { quantity: recurrence.courseLength, range: recurrence.courseLengthRange } : undefined),
          schedule: { ...timing, recurrence: { ...recurrence, calendarWindow: { ...window, end },
            courseLength: undefined, courseLengthRange: undefined } } };
      });
    }
    stages.push({
      administrations,
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
    });
  }
  return { kind: "course", instruction, stages,
    ...(cycleInterval ? { cycleInterval } : {}),
    ...(repeatCount !== undefined ? { cycleCount: repeatCount } : {}) };
}
