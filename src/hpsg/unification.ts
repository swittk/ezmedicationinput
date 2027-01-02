import { sameBodySiteSpatialRelation as sameSpatialRelation } from "../body-site-spatial";
import { choiceAnchorCount } from "../timing-summary";
import { hasAdviceArgumentFacts, preservesAdviceFrameFacts } from "../advice";
import { resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { normalizeLoosePhraseKey } from "../utils/text";
import { formBodySiteRestriction } from "../body-site-grammar";
import { resolveEventTimingExpression } from "../event-timing-expression";
import { EVENT_TIMING_TOKENS } from "../maps";
import { composeLocalizedRecords } from "../localization";
import { joinLocalizedTokens } from "../locale-realization";
import { ACTION_COORDINATION_CONNECTOR_I18N, CLOCK_LEAD_TOKENS, clockHourInRange, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, INSTRUCTION_NOMINAL_ARTICLES, EVENT_PREPOSITIONS, FIXED_CLOCK_DAYPART_QUALIFICATION_RULE, MEAL_TIMING_BY_RELATION, mealInstructionWording, isNextDayScheduleRule, coordinationConnectorKind } from "./lexical-classes";
import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import { getUnitCategory } from "../utils/units";
import { getDoseUnitKind } from "../unit-lexicon";
import {
  HpsgDoseFeature,
  HpsgMotherAcceptance,
  HpsgClinicalQuantityDimension,
  HpsgAdministrationTargetFeature,
  HpsgMethodFeature,
  HpsgRouteFeature,
  HpsgScheduleFeature,
  HpsgSign,
  HpsgSiteFeature,
  HpsgPrnFeature,
  HpsgPatientInstructionFeature,
  HpsgInstructionFeature,
  HpsgConditionFeature,
  HpsgClinicalAdjunctFeature,
  HpsgScopedAdministrationFeature,
  HpsgSynsem
} from "./signature";
import { combineSignFeatureStructures } from "./feature-structure";
import { selectHpsgConstruction } from "./constructions";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceFrame, EventTiming, FhirCoding, FhirPeriodUnit, PrnReasonLookupRequest, RouteCode } from "../types";

export interface HpsgUnificationContext {
  normalizeSiteText(text: string): string;
  isCompatibleRouteRefinement(current: RouteCode | undefined, next: RouteCode): boolean;
  sourceText?(start: number, end: number): string;
}

function sameOptionalScalar<T>(left: T | undefined, right: T | undefined): boolean {
  return left === undefined || right === undefined || left === right;
}

function mergeOptionalScalar<T>(left: T | undefined, right: T | undefined): T | undefined {
  return left !== undefined ? left : right;
}

function mergeI18nRecords(
  left: Record<string, string> | undefined,
  right: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!left && !right) {
    return undefined;
  }
  return {
    ...(left ?? {}),
    ...(right ?? {})
  };
}

function sameCoding(left: FhirCoding | undefined, right: FhirCoding | undefined): boolean {
  if (!left?.code || !right?.code) {
    return left?.code === right?.code;
  }
  const leftVersion = (left as FhirCoding & { version?: string }).version;
  const rightVersion = (right as FhirCoding & { version?: string }).version;
  return (
    left.code === right.code &&
    (left.system ?? "http://snomed.info/sct") ===
      (right.system ?? "http://snomed.info/sct") &&
    leftVersion === rightVersion
  );
}

function sameOptionalText(left: string | undefined, right: string | undefined): boolean {
  return (left ?? "") === (right ?? "");
}

function mergeMethod(
  left: HpsgMethodFeature | undefined,
  right: HpsgMethodFeature | undefined
): HpsgMethodFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const leftClass = left.headClass ?? "administration";
  const rightClass = right.headClass ?? "administration";
  if (leftClass !== rightClass) return leftClass === "administration" ? left : right;
  if (left.verb !== right.verb) {
    // A generic support head adds no competing administration method. The
    // specific selected head owns the dose, including a later eligibility
    // adjunct. Product-specialized heads and distinct specific methods keep
    // their existing incompatibility.
    if (left.supportVerb && !left.text && !right.supportVerb) return right;
    if (right.supportVerb && !right.text && !left.supportVerb) return left;
    return undefined;
  }
  const preferred = (right.text?.length ?? 0) > (left.text?.length ?? 0) ? right : left;
  const other = preferred === left ? right : left;
  return {
    verb: left.verb,
    supportVerb: left.supportVerb ?? right.supportVerb,
    headClass: leftClass,
    text: preferred.text ?? other.text,
    textElement: preferred.textElement ?? other.textElement,
    coding: preferred.coding ?? other.coding
  };
}

type AttachmentClass = "administration" | "procedure";

function attachmentClass(value: AttachmentClass | undefined): AttachmentClass {
  return value ?? "administration";
}

function preferredAttachment<T extends { attachmentClass?: AttachmentClass }>(left: T, right: T): T | undefined {
  const leftClass = attachmentClass(left.attachmentClass);
  const rightClass = attachmentClass(right.attachmentClass);
  if (leftClass === rightClass) return undefined;
  return leftClass === "administration" ? left : right;
}

function mergeRoute(
  left: HpsgRouteFeature | undefined,
  right: HpsgRouteFeature | undefined,
  context: HpsgUnificationContext
): HpsgRouteFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const productFormKey = left.productFormKey ?? right.productFormKey;
  if (left.productFormKey && right.productFormKey && left.productFormKey !== right.productFormKey) return undefined;
  const mergedClass = attachmentClass(left.attachmentClass);
  let merged: HpsgRouteFeature;
  if (left.code === right.code) {
    merged = {
      code: left.code,
      attachmentClass: mergedClass,
      text: mergeOptionalScalar(left.text, right.text)
    };
  } else if (context.isCompatibleRouteRefinement(left.code, right.code)) {
    merged = { code: right.code, attachmentClass: mergedClass, text: right.text };
  } else if (context.isCompatibleRouteRefinement(right.code, left.code)) {
    merged = { code: left.code, attachmentClass: mergedClass, text: left.text };
  } else return undefined;
  if (productFormKey) merged.productFormKey = productFormKey;
  return merged;
}

function mergeSite(
  left: HpsgSiteFeature | undefined,
  right: HpsgSiteFeature | undefined,
  context: HpsgUnificationContext
): HpsgSiteFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const mergedClass = attachmentClass(left.attachmentClass);
  if (
    left.text &&
    right.text &&
    context.normalizeSiteText(left.text) !== context.normalizeSiteText(right.text)
  ) {
    return undefined;
  }
  if (left.coding && right.coding && !sameCoding(left.coding, right.coding)) {
    return undefined;
  }
  if (
    left.spatialRelation &&
    right.spatialRelation &&
    !sameSpatialRelation(left.spatialRelation, right.spatialRelation)
  ) {
    return undefined;
  }
  return {
    attachmentClass: mergedClass,
    text: mergeOptionalScalar(left.text, right.text),
    i18n: mergeI18nRecords(left.i18n, right.i18n),
    source: mergeOptionalScalar(left.source, right.source),
    coding: mergeOptionalScalar(left.coding, right.coding),
    spatialRelation: mergeOptionalScalar(left.spatialRelation, right.spatialRelation),
    restrictions: appendUniqueStructured(left.restrictions, right.restrictions),
    lookupRequest: mergeOptionalScalar(left.lookupRequest, right.lookupRequest),
    administrationTargetCount: mergeOptionalScalar(
      left.administrationTargetCount,
      right.administrationTargetCount
    ),
    range: left.range ?? right.range,
    coordination: left.coordination ?? right.coordination
  };
}

function atomicSite(site: HpsgSiteFeature): HpsgAdministrationTargetFeature {
  const { coordination: _coordination, ...target } = site;
  return target;
}

function siteTargets(site: HpsgSiteFeature): HpsgAdministrationTargetFeature[] {
  return site.coordination?.targets.map((target) => ({ ...target })) ?? [atomicSite(site)];
}

function coordinatedSite(
  left: HpsgSiteFeature,
  right: HpsgSiteFeature,
  marker: "conjunction" | "disjunction",
  context: HpsgUnificationContext
): HpsgSiteFeature | undefined {
  const preferred = preferredAttachment(left, right);
  if (preferred) return undefined;
  const leftRange = left.coordination?.range ?? left.range;
  const rightRange = right.coordination?.range ?? right.range;
  if (!leftRange || !rightRange) return undefined;
  const range = {
    start: Math.min(leftRange.start, rightRange.start),
    end: Math.max(leftRange.end, rightRange.end)
  };
  const prior = left.coordination?.coordination ?? right.coordination?.coordination;
  const coordination = prior && prior !== marker ? "mixed" : prior ?? marker;
  const targets: HpsgAdministrationTargetFeature[] = [];
  for (const target of [...siteTargets(left), ...siteTargets(right)]) {
    const duplicate = targets.some((candidate) =>
      candidate.range?.start === target.range?.start &&
      candidate.range?.end === target.range?.end &&
      candidate.text === target.text &&
      sameCoding(candidate.coding, target.coding)
    );
    if (!duplicate) targets.push({ ...target });
  }
  const sourceText = context.sourceText?.(range.start, range.end) ??
    targets.map((target) => target.text).filter(Boolean).join(
      marker === "disjunction" ? " or " : " and "
    );
  const connectorKey = marker === "disjunction" ? "or" : "and";
  const connector = { en: connectorKey, ...ACTION_COORDINATION_CONNECTOR_I18N[connectorKey] };
  const memberDisplay = (site: HpsgSiteFeature): Record<string, string> => {
    const display: Record<string, string> = { en: site.text ?? "", ...(site.i18n ?? {}) };
    for (const locale of Object.keys(connector)) {
      // An untranslated custom site keeps its own name inside the localized
      // coordination instead of forcing the whole phrase back to its source.
      if (!display[locale]) display[locale] = site.text ?? "";
    }
    return display;
  };
  const i18n = composeLocalizedRecords(
    [memberDisplay(left), connector, memberDisplay(right)],
    (members, locale) => joinLocalizedTokens(locale, members)
  );
  return {
    attachmentClass: attachmentClass(left.attachmentClass),
    text: i18n?.en ?? sourceText,
    i18n,
    source: "text",
    range,
    coordination: { coordination, sourceText, range, targets }
  };
}

function mergePrn(
  left: HpsgPrnFeature | undefined,
  right: HpsgPrnFeature | undefined
): HpsgPrnFeature | undefined {
  if (!left) return right;
  if (!right) return left;

  const reasons = mergePrnReasons(left.reasons, right.reasons);
  const lookupRequests = mergePrnLookupRequests(left.lookupRequests, right.lookupRequests);
  const mergedReasonText = mergeCoordinatedText(left.reasonText, right.reasonText);
  if (!sameOptionalScalar(left.triggerPhase, right.triggerPhase)) return undefined;
  if (!reasons?.length && !sameOptionalScalar(left.reasonText, right.reasonText)) {
    return undefined;
  }
  return {
    enabled: true,
    reasonText: mergedReasonText,
    triggerPhase: mergeOptionalScalar(left.triggerPhase, right.triggerPhase),
    lookupRequest: mergeOptionalScalar(left.lookupRequest, right.lookupRequest),
    reasons,
    lookupRequests
  };
}

function mergeCoordinatedText(
  left: string | undefined,
  right: string | undefined
): string | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left === right) return left;
  return `${left} or ${right}`;
}

function mergePrnReasons(
  left: HpsgPrnFeature["reasons"] | undefined,
  right: HpsgPrnFeature["reasons"] | undefined
): HpsgPrnFeature["reasons"] | undefined {
  const result: NonNullable<HpsgPrnFeature["reasons"]> = [];
  for (const reason of [...(left ?? []), ...(right ?? [])]) {
    if (!result.some((candidate) =>
      candidate.text === reason.text &&
      candidate.triggerPhase === reason.triggerPhase &&
      samePrnLookupRequest(candidate.lookupRequest, reason.lookupRequest)
    )) {
      result.push(reason);
    }
  }
  return result.length ? result : undefined;
}

function samePrnLookupRequest(
  left: PrnReasonLookupRequest | undefined,
  right: PrnReasonLookupRequest | undefined
): boolean {
  if (!left || !right) {
    return left === right;
  }
  return (
    left.originalText === right.originalText &&
    left.text === right.text &&
    left.normalized === right.normalized &&
    left.canonical === right.canonical &&
    sameOptionalText(left.headCanonical, right.headCanonical) &&
    sameOptionalText(left.locativeSiteCanonical, right.locativeSiteCanonical) &&
    sameCoding(left.locativeSiteCoding, right.locativeSiteCoding) &&
    sameSpatialRelation(left.locativeSiteSpatialRelation, right.locativeSiteSpatialRelation) &&
    left.isProbe === right.isProbe &&
    left.inputText === right.inputText &&
    sameOptionalText(left.sourceText, right.sourceText) &&
    (left.range?.start ?? -1) === (right.range?.start ?? -1) &&
    (left.range?.end ?? -1) === (right.range?.end ?? -1)
  );
}

function mergePrnLookupRequests(
  left: HpsgPrnFeature["lookupRequests"] | undefined,
  right: HpsgPrnFeature["lookupRequests"] | undefined
): HpsgPrnFeature["lookupRequests"] | undefined {
  const result: NonNullable<HpsgPrnFeature["lookupRequests"]> = [];
  for (const request of [...(left ?? []), ...(right ?? [])]) {
    if (!result.some((candidate) => samePrnLookupRequest(candidate, request))) {
      result.push(request);
    }
  }
  return result.length ? result : undefined;
}

/** Keep separately selected occurrences while retaining unframed instruction deduplication. */
export function sameInstructionSourceOccurrence(
  left: HpsgInstructionFeature,
  right: HpsgInstructionFeature
): boolean {
  const leftFrames = left.frames;
  const rightFrames = right.frames;
  if (!leftFrames?.length || !rightFrames?.length) return true;
  return leftFrames.length === rightFrames.length && leftFrames.every((frame, index) =>
    frame.span.start === rightFrames[index].span.start &&
    frame.span.end === rightFrames[index].span.end
  );
}

function instructionFrameRefines(rich: AdviceFrame, weak: AdviceFrame): boolean {
  if (rich.predicate.lemma !== weak.predicate.lemma ||
      rich.predicate.semanticClass !== weak.predicate.semanticClass ||
      rich.force !== weak.force || !preservesAdviceFrameFacts(weak, rich)) return false;
  for (let index = 0; index < weak.args.length; index += 1) {
    const argument = weak.args[index];
    let ordinal = 0;
    for (let prior = 0; prior < index; prior += 1) {
      if (weak.args[prior].role === argument.role) ordinal += 1;
    }
    let candidate;
    for (const actual of rich.args) {
      if (actual.role === argument.role && ordinal-- === 0) { candidate = actual; break; }
    }
    const value = normalizeLoosePhraseKey(argument.normalized ?? argument.text);
    if (candidate) {
      if (value !== normalizeLoosePhraseKey(candidate.normalized ?? candidate.text)) return false;
      continue;
    }
    // The selected indexed action may resolve a provisional Object into its
    // typed valence, but only for that same source-local nominal value.
    const predicate = weak.predicate;
    if (hasAdviceArgumentFacts(argument) || argument.role !== AdviceArgumentRole.Object ||
        predicate.display || predicate.realizer ||
        predicate.realizerConfig || predicate.codings?.length || predicate.i18n ||
        predicate.semanticComponents?.length || !rich.predicate.display ||
        !resolveMedicationInstructionAction(rich.predicate.lemma)?.acceptsAmount ||
        !rich.args.some(actual => actual.role === AdviceArgumentRole.Amount && actual.quantity && actual.span &&
          actual.span.start >= weak.span.start && actual.span.end <= weak.span.end &&
          value === normalizeLoosePhraseKey(actual.text))) return false;
  }
  return true;
}

function instructionRefines(rich: HpsgInstructionFeature, weak: HpsgInstructionFeature): boolean {
  if (rich.coding?.code || weak.coding?.code || !rich.frames?.length || !weak.frames?.length) return false;
  for (const frame of weak.frames) {
    let overlapping: AdviceFrame | undefined;
    for (const candidate of rich.frames) {
      const nested = candidate.span.start <= frame.span.start && frame.span.end <= candidate.span.end ||
        frame.span.start <= candidate.span.start && candidate.span.end <= frame.span.end;
      if (!nested) continue;
      if (overlapping) return false;
      overlapping = candidate;
    }
    if (!overlapping || !instructionFrameRefines(overlapping, frame)) return false;
  }
  return true;
}

function mergeInstructions(
  left: HpsgInstructionFeature[] | undefined,
  right: HpsgInstructionFeature[] | undefined
): HpsgInstructionFeature[] | undefined {
  const leftLength = left?.length ?? 0;
  const rightLength = right?.length ?? 0;
  if (!leftLength && !rightLength) return undefined;
  if (leftLength + rightLength === 1) return leftLength ? left : right;
  const result: HpsgInstructionFeature[] = [];
  nextInstruction: for (let index = 0; index < leftLength + rightLength; index++) {
    const instruction = index < leftLength ? left![index] : right![index - leftLength];
    for (let prior = 0; prior < result.length; prior++) {
      if (instructionRefines(result[prior], instruction)) continue nextInstruction;
    }
    for (let prior = result.length - 1; prior >= 0; prior--) {
      if (instructionRefines(instruction, result[prior])) result.splice(prior, 1);
    }
    for (let prior = 0; prior < result.length; prior++) {
      const candidate = result[prior];
      if (candidate.text === instruction.text &&
          sameCoding(candidate.coding, instruction.coding) &&
          sameInstructionSourceOccurrence(candidate, instruction)) continue nextInstruction;
    }
    result.push(instruction);
  }
  return result.length ? result : undefined;
}

function mergePatientInstruction(
  left: HpsgPatientInstructionFeature | undefined,
  right: HpsgPatientInstructionFeature | undefined
): HpsgPatientInstructionFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.text === right.text) return left;
  return { text: `${left.text}; ${right.text}` };
}

function mergeCoordinationMarker(
  left: HpsgSynsem["cont"]["coordinationMarker"],
  right: HpsgSynsem["cont"]["coordinationMarker"]
): HpsgSynsem["cont"]["coordinationMarker"] | undefined {
  if (!left) return right;
  if (!right) return left;
  return left.coordination === right.coordination ? left : undefined;
}

function mergeStructuredFeature<T>(left: T | undefined, right: T | undefined): T | undefined {
  if (!left) return right;
  if (!right) return left;
  return equalStructuredValues(left, right) ? left : undefined;
}

/** Partition the selected dose range without manufacturing a scalar endpoint. */
function divideDoseRange(
  range: NonNullable<HpsgDoseFeature["range"]>, count: number
): NonNullable<HpsgDoseFeature["range"]> {
  return {
    low: range.low === undefined ? undefined : range.low / count,
    high: range.high === undefined ? undefined : range.high / count,
  };
}

/** A divided preparation partitions its carrier, independently of runtime shape. */
function dividedCarrierVolumes(quantity: HpsgDoseFeature["clinicalQuantity"], count: number) {
  return {
    ...(quantity?.rateNumerator ? { rateNumerator: {
      ...quantity.rateNumerator, value: quantity.rateNumerator.value / count
    } } : {}),
    ...(quantity?.carrierVolume ? { carrierVolume: {
      ...quantity.carrierVolume, value: quantity.carrierVolume.value / count
    } } : {})
  };
}

function dividedFrequency(schedule: HpsgScheduleFeature, count: number): HpsgScheduleFeature {
  const frequencyWithinDay = schedule.periodUnit === FhirPeriodUnit.Day &&
    schedule.period !== undefined && schedule.period > 1 && Number.isInteger(schedule.period) &&
    (schedule.periodMax === undefined || schedule.periodMax === schedule.period);
  return { ...schedule, frequency: count, timingCode: undefined,
    ...(frequencyWithinDay ? { frequencyWithinDay: true as const } : {}) };
}

function mergeDose(
  left: HpsgDoseFeature | undefined,
  right: HpsgDoseFeature | undefined
): HpsgDoseFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const mergedClass = attachmentClass(left.attachmentClass);
  if (!sameOptionalScalar(left.value, right.value) ||
      !sameOptionalScalar(left.allocation, right.allocation) ||
      !sameOptionalScalar(left.divisionCount, right.divisionCount)) {
    return undefined;
  }
  if (!sameOptionalScalar(left.unit, right.unit) ||
      !sameOptionalScalar(left.comparator, right.comparator)) {
    return undefined;
  }
  if (
    left.range &&
    right.range &&
    (left.range.low !== right.range.low || left.range.high !== right.range.high)
  ) {
    return undefined;
  }
  let value = mergeOptionalScalar(left.value, right.value);
  let unit = mergeOptionalScalar(left.unit, right.unit);
  let range = mergeOptionalScalar(left.range, right.range);
  let divisionCount = mergeOptionalScalar(left.divisionCount, right.divisionCount);
  let clinicalQuantity = mergeStructuredFeature(left.clinicalQuantity, right.clinicalQuantity);
  if (!clinicalQuantity && left.clinicalQuantity && right.clinicalQuantity) {
    // A period total and its independent rate keep separate denominators.
    // The selected division may already be resolved or arrive with the rate.
    const rateDose = left.clinicalQuantity.representation === "rate-quantity" ? left : right;
    const dividedDose = rateDose === left ? right : left;
    const rate = rateDose.clinicalQuantity!, divided = dividedDose.clinicalQuantity!;
    if (rate.representation !== "rate-quantity" || divided.representation !== "dose") return undefined;
    if ("range" in divided.numerator) {
      const count = divided.dividedDoseCount ?? divisionCount;
      if (!divided.dailyTotal || divided.status === "unsupported" || count === undefined || !dividedDose.unit ||
          !sameOptionalScalar(divided.dividedDoseCount, divisionCount) ||
          !sameOptionalScalar(rate.dividedDoseCount, count) || rate.projectedDose || rateDose.range) return undefined;
      if (divided.status === "resolved") {
        if (!dividedDose.range) return undefined;
        range = dividedDose.range;
      } else range = divideDoseRange(divided.numerator.range, count);
      unit = dividedDose.unit;
      clinicalQuantity = { ...rate, dividedDoseCount: count };
      divisionCount = undefined;
    } else {
      if (divided.status !== "resolved" || divided.dividedDoseCount === undefined || !divided.projectedDose ||
          !sameOptionalScalar(rate.dividedDoseCount, divided.dividedDoseCount) ||
          rate.projectedDose && !equalStructuredValues(rate.projectedDose, divided.projectedDose)) return undefined;
      clinicalQuantity = { ...rate, projectedDose: divided.projectedDose,
        dividedDoseCount: divided.dividedDoseCount };
    }
  }
  if (clinicalQuantity && divisionCount !== undefined && clinicalQuantity.dividedDoseCount !== divisionCount &&
      clinicalQuantity.status !== "unsupported" &&
      clinicalQuantity.denominators.some(term => term.dimension === "time")) {
    // An explicit division turns a standalone period total into doses over
    // its authored denominator. The quantity owner distinguishes this from
    // an explicit infusion/AT rate; a separate amount or duration keeps its
    // independent rate unchanged, whichever daughter arrives first.
    const dividedPeriodTotal = clinicalQuantity.representation === "rate-quantity" &&
      clinicalQuantity.dailyTotal &&
      !clinicalQuantity.projectedDose && value === undefined && range === undefined &&
      !clinicalQuantity.administrationDuration;
    const independentRate = clinicalQuantity.representation === "rate-quantity" && !dividedPeriodTotal;
    const rangedActiveDose = range !== undefined && (independentRate ||
      clinicalQuantity.representation === "dose-with-rate-ratio");
    const activeDose = clinicalQuantity.projectedDose ??
      (independentRate || rangedActiveDose
        ? value !== undefined && unit ? {
            value, unit, comparator: mergeOptionalScalar(left.comparator, right.comparator)
          } : undefined
        : clinicalQuantity.numerator);
    if (activeDose) {
      let doseUnit = activeDose.unit;
      // A separate authored dose already owns its unit; patient-mass
      // denominators on an independent infusion rate cannot qualify it.
      if (!clinicalQuantity.projectedDose && !independentRate) {
        for (const term of clinicalQuantity.denominators)
          if (term.dimension !== "time") doseUnit += "/" + term.unit;
      }
      const projectedDose = "range" in activeDose ? undefined : {
        value: activeDose.value / divisionCount, unit: doseUnit,
        ...(activeDose.comparator ? { comparator: activeDose.comparator } : {})
      };
      if ("range" in activeDose) range = divideDoseRange(activeDose.range, divisionCount);
      value = projectedDose?.value;
      unit = doseUnit;
      clinicalQuantity = {
        ...clinicalQuantity, status: "resolved", reviewReason: undefined,
        ...(dividedPeriodTotal ? { representation: "dose" as const } : {}),
        // A carrier preparation also divides its separate administered volume.
        // Its original total stays in numerator; an independent fixed flow-rate
        // numerator stays unchanged.
        ...dividedCarrierVolumes(clinicalQuantity, divisionCount),
        dividedDoseCount: divisionCount, projectedDose
      };
      if (!projectedDose) divisionCount = undefined;
    } else if (rangedActiveDose && range && unit) {
      // Divide the authored active range. A carrier preparation also divides
      // its separate volume; an independent flow rate keeps its numerator.
      range = divideDoseRange(range, divisionCount);
      clinicalQuantity = { ...clinicalQuantity, dividedDoseCount: divisionCount,
        ...dividedCarrierVolumes(clinicalQuantity, divisionCount) };
    }
  } else if (clinicalQuantity?.representation === "rate-quantity" && value !== undefined && unit) {
    // Independently supplied volume and rate are compatible arguments of one
    // administration. Neither may erase the other during feature unification.
    const comparator = mergeOptionalScalar(left.comparator, right.comparator);
    clinicalQuantity = { ...clinicalQuantity, projectedDose: {
      value, unit, ...(comparator ? { comparator } : {})
    } };
  }
  return {
    attachmentClass: mergedClass,
    value,
    range,
    unit,
    allocation: left.allocation ?? right.allocation,
    supplemental: left.supplemental ?? right.supplemental,
    comparator: mergeOptionalScalar(left.comparator, right.comparator),
    clinicalQuantity,
    divisionCount,
    divisionInstruction: left.divisionInstruction ?? right.divisionInstruction
  };
}

function appendUnique<T>(left: T[] | undefined, right: T[] | undefined): T[] | undefined {
  if (!left?.length && !right?.length) return undefined;
  const result: T[] = [];
  if (left) for (let i = 0; i < left.length; i++) {
    if (result.indexOf(left[i]) < 0) result.push(left[i]);
  }
  if (right) for (let i = 0; i < right.length; i++) {
    if (result.indexOf(right[i]) < 0) result.push(right[i]);
  }
  return result.length ? result : undefined;
}

function appendUniqueStructured<T>(left: T[] | undefined, right: T[] | undefined): T[] | undefined {
  if (!left?.length && !right?.length) return undefined;
  if (left?.length === 1 && !right?.length) return left;
  if (right?.length === 1 && !left?.length) return right;
  if (left?.length === 1 && right?.length === 1) {
    return equalStructuredValues(left[0], right[0]) ? left : [left[0], right[0]];
  }
  const result: T[] = [];
  const seen = new Map<number, T[]>();
  for (const items of [left, right]) {
    for (const item of items ?? []) {
      const hash = hashStructuredValue(item);
      const bucket = seen.get(hash);
      if (bucket?.some(candidate => equalStructuredValues(candidate, item))) continue;
      if (bucket) bucket.push(item);
      else seen.set(hash, [item]);
      result.push(item);
    }
  }
  return result.length ? result : undefined;
}

function sameOccurrenceCap(
  left: HpsgScheduleFeature["occurrenceCap"],
  right: HpsgScheduleFeature["occurrenceCap"]
): boolean {
  if (!left || !right) return left === right;
  return left.max === right.max && left.period === right.period && left.periodUnit === right.periodUnit;
}

function sameRepeatCycle(
  left: HpsgScheduleFeature["repeatCycle"],
  right: HpsgScheduleFeature["repeatCycle"]
): boolean {
  if (!left || !right) return left === right;
  return left.value === right.value && left.comparator === right.comparator &&
    left.unit === right.unit && left.system === right.system && left.code === right.code;
}

function sameEventWindow(
  left: HpsgScheduleFeature["eventWindow"], right: HpsgScheduleFeature["eventWindow"]
): boolean {
  return !left || !right || left.start === right.start && left.end === right.end;
}

type CycleConstraint = NonNullable<HpsgScheduleFeature["cycleDayConstraint"]>;

function sameCycleCoding(left: NonNullable<CycleConstraint["cycleConcept"]>, right: NonNullable<CycleConstraint["cycleConcept"]>): boolean {
  return left.system === right.system && left.code === right.code && sameOptionalScalar(left.version, right.version);
}

function mergeCycleConstraints(left: CycleConstraint, right: CycleConstraint): CycleConstraint | undefined {
  if (equalStructuredValues(left, right)) return left;
  const domain = left.cycleConcept, otherDomain = right.cycleConcept;
  if (!domain || !otherDomain || !sameCycleCoding(domain, otherDomain) ||
      left.dayOneEvent && right.dayOneEvent && !sameCycleCoding(left.dayOneEvent, right.dayOneEvent) ||
      !sameOptionalScalar(left.startDay, right.startDay) ||
      !sameOptionalScalar(left.maxTreatmentDays, right.maxTreatmentDays) ||
      !sameOptionalScalar(left.periodDays, right.periodDays) ||
      !sameOptionalScalar(left.cycles, right.cycles) ||
      !sameOptionalScalar(left.anchor, right.anchor) ||
      left.days.length && right.days.length && !equalStructuredValues(left.days, right.days)) return undefined;
  const unresolved = "missing-or-unresolved-cycle-anchor";
  if (left.reason !== right.reason && left.reason !== unresolved && right.reason !== unresolved) return undefined;
  const leftOrdinal = left.days.length > 0 || left.startDay !== undefined;
  const rightOrdinal = right.days.length > 0 || right.startDay !== undefined;
  const primary = leftOrdinal || !rightOrdinal && (!left.dayOneEvent || right.dayOneEvent) ? left : right;
  return {
    ...primary,
    // A composed cycle keeps both authored qualifiers. A containing source
    // already retains its smaller daughter without duplicating that wording.
    sourceText: left.sourceText.includes(right.sourceText) ? left.sourceText
      : right.sourceText.includes(left.sourceText) ? right.sourceText
      : left.sourceText + " " + right.sourceText,
    days: left.days.length ? left.days : right.days,
    startDay: left.startDay ?? right.startDay,
    maxTreatmentDays: left.maxTreatmentDays ?? right.maxTreatmentDays,
    dayOneEvent: left.dayOneEvent ?? right.dayOneEvent,
    dayOneSourceText: left.dayOneSourceText ?? right.dayOneSourceText,
    periodDays: left.periodDays ?? right.periodDays,
    cycles: left.cycles ?? right.cycles,
    anchor: left.anchor ?? right.anchor,
    reason: left.reason === unresolved ? right.reason : left.reason
  };
}

function mergeSchedule(
  left: HpsgScheduleFeature | undefined,
  right: HpsgScheduleFeature | undefined
): HpsgScheduleFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const mergedClass = attachmentClass(left.attachmentClass);
  const cycleConstraint = left.cycleDayConstraint && right.cycleDayConstraint
    ? mergeCycleConstraints(left.cycleDayConstraint, right.cycleDayConstraint)
    : left.cycleDayConstraint ?? right.cycleDayConstraint;
  if (
    (left.eventAlternatives && right.eventAlternatives &&
      !equalStructuredValues(left.eventAlternatives, right.eventAlternatives)) ||
    (left.cycleDayConstraint && right.cycleDayConstraint && !cycleConstraint) ||
    !sameOptionalScalar(left.timingCode, right.timingCode) ||
    !sameOptionalScalar(left.timingReference, right.timingReference) ||
    !sameOptionalScalar(left.treatmentStartOffsetDays, right.treatmentStartOffsetDays) ||
    !sameOptionalScalar(left.phaseStartReference, right.phaseStartReference) ||
    !sameOptionalScalar(left.count, right.count) ||
    !sameOptionalScalar(left.countMax, right.countMax) ||
    !sameOptionalScalar(left.duration, right.duration) ||
    !sameOptionalScalar(left.durationMax, right.durationMax) ||
    !sameOptionalScalar(left.durationUnit, right.durationUnit) ||
    !sameOptionalScalar(left.durationMaxUnit, right.durationMaxUnit) ||
    !sameOptionalScalar(left.administrationDuration, right.administrationDuration) ||
    !sameOptionalScalar(left.administrationDurationMax, right.administrationDurationMax) ||
    !sameOptionalScalar(left.administrationDurationComparator, right.administrationDurationComparator) ||
    !sameOptionalScalar(left.administrationDurationUnit, right.administrationDurationUnit) ||
    (left.administrationDurationRange && right.administrationDurationRange &&
      !equalStructuredValues(left.administrationDurationRange, right.administrationDurationRange)) ||
    !sameOptionalScalar(left.administrationOffsetMinutes, right.administrationOffsetMinutes) ||
    (left.relativeAdministrationInterval && right.relativeAdministrationInterval &&
      (left.relativeAdministrationInterval.value !== right.relativeAdministrationInterval.value ||
       left.relativeAdministrationInterval.unit !== right.relativeAdministrationInterval.unit)) ||
    !sameOptionalScalar(left.boundsStart, right.boundsStart) ||
    !sameOptionalScalar(left.boundsEnd, right.boundsEnd) ||
    !sameOptionalScalar(left.frequency, right.frequency) ||
    !sameOptionalScalar(left.frequencyMax, right.frequencyMax) ||
    !sameOptionalScalar(left.period, right.period) ||
    !sameOptionalScalar(left.periodMax, right.periodMax) ||
    !sameOptionalScalar(left.periodUnit, right.periodUnit) ||
    (left.clockWindow && right.clockWindow && (
      left.clockWindow.start !== right.clockWindow.start || left.clockWindow.end !== right.clockWindow.end ||
      left.clockWindow.endInclusive !== right.clockWindow.endInclusive)) ||
    !sameOptionalScalar(left.weekdayOrdinal, right.weekdayOrdinal) ||
    !sameOptionalScalar(left.offset, right.offset) ||
    !sameOptionalScalar(left.offsetMin, right.offsetMin) ||
    !sameOptionalScalar(left.offsetMax, right.offsetMax) ||
    !sameOptionalScalar(left.repeatCount, right.repeatCount) ||
    (!sameRepeatCycle(left.repeatCycle, right.repeatCycle) && Boolean(left.repeatCycle && right.repeatCycle)) ||
    !sameEventWindow(left.eventWindow, right.eventWindow) ||
    (!sameOccurrenceCap(left.occurrenceCap, right.occurrenceCap) && Boolean(left.occurrenceCap && right.occurrenceCap))
  ) {
    return undefined;
  }
  return {
    attachmentClass: mergedClass,
    eventAlternatives: left.eventAlternatives ?? right.eventAlternatives,
    cycleDayConstraint: cycleConstraint,
    sourceRanges: appendUniqueStructured(left.sourceRanges, right.sourceRanges),
    timingCode: mergeOptionalScalar(left.timingCode, right.timingCode),
    timingReference: mergeOptionalScalar(left.timingReference, right.timingReference),
    treatmentStartOffsetDays: mergeOptionalScalar(left.treatmentStartOffsetDays, right.treatmentStartOffsetDays),
    phaseStartReference: mergeOptionalScalar(left.phaseStartReference, right.phaseStartReference),
    count: mergeOptionalScalar(left.count, right.count),
    countMax: mergeOptionalScalar(left.countMax, right.countMax),
    duration: mergeOptionalScalar(left.duration, right.duration),
    durationMax: mergeOptionalScalar(left.durationMax, right.durationMax),
    durationUnit: mergeOptionalScalar(left.durationUnit, right.durationUnit),
    durationMaxUnit: mergeOptionalScalar(left.durationMaxUnit, right.durationMaxUnit),
    administrationDuration: mergeOptionalScalar(left.administrationDuration, right.administrationDuration),
    administrationDurationMax: mergeOptionalScalar(left.administrationDurationMax, right.administrationDurationMax),
    administrationDurationComparator: mergeOptionalScalar(left.administrationDurationComparator, right.administrationDurationComparator),
    administrationDurationUnit: mergeOptionalScalar(left.administrationDurationUnit, right.administrationDurationUnit),
    administrationDurationRange: left.administrationDurationRange ?? right.administrationDurationRange,
    administrationOffsetMinutes: mergeOptionalScalar(
      left.administrationOffsetMinutes, right.administrationOffsetMinutes
    ),
    relativeAdministrationInterval: left.relativeAdministrationInterval ?? right.relativeAdministrationInterval,
    boundsStart: mergeOptionalScalar(left.boundsStart, right.boundsStart),
    openEndedStart: left.openEndedStart ?? right.openEndedStart,
    boundsEnd: mergeOptionalScalar(left.boundsEnd, right.boundsEnd),
    frequency: mergeOptionalScalar(left.frequency, right.frequency),
    frequencyWithinDay: left.frequencyWithinDay ?? right.frequencyWithinDay,
    frequencyMax: mergeOptionalScalar(left.frequencyMax, right.frequencyMax),
    period: mergeOptionalScalar(left.period, right.period),
    periodMax: mergeOptionalScalar(left.periodMax, right.periodMax),
    periodUnit: mergeOptionalScalar(left.periodUnit, right.periodUnit),
    clockWindow: left.clockWindow ?? right.clockWindow,
    weekdayOrdinal: mergeOptionalScalar(left.weekdayOrdinal, right.weekdayOrdinal),
    offset: mergeOptionalScalar(left.offset, right.offset),
    offsetMin: mergeOptionalScalar(left.offsetMin, right.offsetMin),
    offsetMax: mergeOptionalScalar(left.offsetMax, right.offsetMax),
    repeatCycle: left.repeatCycle ?? right.repeatCycle,
    repeatCount: mergeOptionalScalar(left.repeatCount, right.repeatCount),
    when: appendUnique(left.when, right.when),
    dayOfWeek: appendUnique(left.dayOfWeek, right.dayOfWeek),
    dayOfMonth: appendUnique(left.dayOfMonth, right.dayOfMonth),
    timeOfDay: appendUnique(left.timeOfDay, right.timeOfDay),
    calendarEvents: appendUniqueStructured(left.calendarEvents, right.calendarEvents),
    activityTiming: appendUniqueStructured(left.activityTiming, right.activityTiming),
    eventWindow: left.eventWindow ?? right.eventWindow,
    occurrenceCap: left.occurrenceCap ?? right.occurrenceCap,
    maxDosePerPeriod: appendUniqueStructured(left.maxDosePerPeriod, right.maxDosePerPeriod),
    maxDosePerAdministration: appendUniqueStructured(left.maxDosePerAdministration, right.maxDosePerAdministration)
  };
}

function sameCondition(left: HpsgConditionFeature | undefined, right: HpsgConditionFeature | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.relation === right.relation &&
    left.sourceStart === right.sourceStart && left.sourceEnd === right.sourceEnd &&
    left.targetStart === right.targetStart && left.targetEnd === right.targetEnd;
}

function mergeCondition(
  left: HpsgConditionFeature | undefined,
  right: HpsgConditionFeature | undefined
): HpsgConditionFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  return sameCondition(left, right) ? left : undefined;
}

/** Source occurrences distinguish authored actions, not their clinical target.
 * Equal selected nominals can retain every occurrence without becoming a new
 * predicate or collapsing two independently authored warning spans. */
function conditionTargetMeaning(
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  const meaning = { ...target };
  delete meaning.sourceActionRanges;
  if (meaning.members) meaning.members = meaning.members.map(conditionTargetMeaning);
  return meaning;
}

function mergeConditionTargetOccurrences(
  left: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>,
  right: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  const ranges = [...(left.sourceActionRanges ?? [])];
  for (const range of right.sourceActionRanges ?? []) {
    if (!ranges.some(prior => prior.start === range.start && prior.end === range.end)) ranges.push(range);
  }
  return {
    ...left,
    ...(ranges.length ? { sourceActionRanges: ranges } : {}),
    ...(left.members ? { members: left.members.map((member, index) =>
      mergeConditionTargetOccurrences(member, right.members![index])) } : {})
  };
}

function mergeConditionTargets(
  left: HpsgClinicalAdjunctFeature["conditionTarget"],
  right: HpsgClinicalAdjunctFeature["conditionTarget"]
): HpsgClinicalAdjunctFeature["conditionTarget"] {
  if (!left) return right;
  if (!right || equalStructuredValues(left, right)) return left;
  if (equalStructuredValues(conditionTargetMeaning(left), conditionTargetMeaning(right)))
    return mergeConditionTargetOccurrences(left, right);
  const members: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>[] = [];
  const append = (target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>) => {
    // An aggregate owns its shared restriction; its members name selectors.
    // Only a restriction-free container can be flattened into independent targets.
    if (target.members && !target.excludedDates?.length && !target.excludedWeekdays?.length) {
      for (const member of target.members) append(member);
    } else if (!members.some(member => equalStructuredValues(member, target))) {
      members.push(target);
    }
  };
  append(left);
  append(right);
  if (members.length === 1) return members[0];
  // Calendar restrictions belong to their individual selectors. Predicate
  // targets still require the existing single shared condition owner.
  return members.every(member => member.excludedDates?.length || member.excludedWeekdays?.length)
    ? { members } : undefined;
}

function mergeClinicalAdjunct(
  left: HpsgClinicalAdjunctFeature | undefined,
  right: HpsgClinicalAdjunctFeature | undefined
): HpsgClinicalAdjunctFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.condition && right.condition &&
      !equalStructuredValues(left.condition, right.condition)) {
    return undefined;
  }
  const conditionTarget = mergeConditionTargets(left.conditionTarget, right.conditionTarget);
  if (!conditionTarget && left.conditionTarget && right.conditionTarget) return undefined;
  if (left.calendarDayCondition && right.calendarDayCondition &&
      !equalStructuredValues(left.calendarDayCondition, right.calendarDayCondition)) return undefined;
  if (left.treatmentPause && right.treatmentPause &&
      !equalStructuredValues(left.treatmentPause, right.treatmentPause)) return undefined;
  if (left.courseStart && right.courseStart &&
      !equalStructuredValues(left.courseStart, right.courseStart)) return undefined;
  if (left.courseEnd && right.courseEnd &&
      !equalStructuredValues(left.courseEnd, right.courseEnd)) return undefined;
  return {
    courseStart: left.courseStart ?? right.courseStart,
    courseEnd: left.courseEnd ?? right.courseEnd,
    treatmentPause: left.treatmentPause ?? right.treatmentPause,
    condition: left.condition ?? right.condition,
    calendarDayCondition: left.calendarDayCondition ?? right.calendarDayCondition,
    conditionTarget,
    excludedDates: appendUnique(left.excludedDates, right.excludedDates),
    excludedWeekdays: appendUnique(left.excludedWeekdays, right.excludedWeekdays),
    unresolved: left.unresolved || right.unresolved ? true : undefined,
    unresolvedTiming: left.unresolvedTiming || right.unresolvedTiming ? true : undefined,
    localRanges: appendUniqueStructured(left.localRanges, right.localRanges) ?? [],
    evidence: appendUniqueStructured(left.evidence, right.evidence) ?? []
  };
}

function sameScopedAdministration(left: HpsgScopedAdministrationFeature, right: HpsgScopedAdministrationFeature): boolean {
  return sameCondition(left.condition, right.condition);
}

/** Lexical scope lists are unique by owner. Share them until a new scope is added. */
function mergeScopeLists<T>(
  left: T[] | undefined,
  right: T[] | undefined,
  sameScope: (left: T, right: T) => boolean
): T[] | undefined {
  if (!left?.length) return right?.length ? right : undefined;
  if (!right?.length || left === right) return left;
  let result = left;
  nextScope: for (const value of right) {
    for (const existing of result) if (sameScope(existing, value)) continue nextScope;
    if (result === left) result = left.slice();
    result.push(value);
  }
  return result;
}

function scopedInstruction(
  condition: HpsgConditionFeature,
  target: HpsgSynsem
): HpsgInstructionFeature[] | undefined {
  // The selected condition owns these action daughters regardless of their
  // surface normalization. Keep unrelated or unframed instructions separate.
  let hasOwnedInstruction = false;
  let evidence: HpsgInstructionFeature["evidence"];
  const targetInstructions = (target.valence.instructions ?? []).filter(instruction => {
    const owned = instruction.frames?.length && instruction.frames.every(frame =>
      condition.frames.some(selected =>
        selected.predicate.lemma === frame.predicate.lemma &&
        selected.polarity === frame.polarity &&
        selected.span.start <= frame.span.start && frame.span.end <= selected.span.end
      )
    );
    if (owned) {
      hasOwnedInstruction = true;
      if (instruction.evidence?.length)
        evidence = evidence ? evidence.concat(instruction.evidence) : instruction.evidence;
    }
    return !owned;
  });
  if (!condition.safety && !hasOwnedInstruction) return target.valence.instructions;
  return mergeInstructions(
    [{ text: condition.fullText, frames: condition.frames, evidence }],
    targetInstructions
  );
}

function scopeSynsem(conditionSign: HpsgSign, targetSign: HpsgSign): HpsgSynsem | undefined {
  const condition = conditionSign.synsem.cont.condition;
  if (!condition) return undefined;
  const target = targetSign.synsem;
  const targetRequirements = target.nonlocal?.scopeRequirements;
  if (!targetRequirements?.length) return undefined;
  let closedScope = false;
  let remainingRequirements: HpsgConditionFeature[] | undefined;
  for (const requirement of targetRequirements) {
    if (sameCondition(requirement, condition)) closedScope = true;
    else (remainingRequirements ??= []).push(requirement);
  }
  if (!closedScope) return undefined;
  const scoped: HpsgScopedAdministrationFeature = {
    condition,
    head: target.head,
    site: target.valence.site,
    prn: target.valence.prn,
    instructions: target.valence.instructions,
    patientInstruction: target.valence.patientInstruction
  };
  const existingScopes = mergeScopeLists(
    conditionSign.synsem.cont.scopedAdministrations,
    target.cont.scopedAdministrations,
    sameScopedAdministration
  );
  const scopes = mergeScopeLists(existingScopes, [scoped], sameScopedAdministration);
  const clinicalAdjunct = mergeClinicalAdjunct(
    conditionSign.synsem.cont.clinicalAdjunct,
    target.cont.clinicalAdjunct
  );
  if (clinicalAdjunct === undefined &&
      conditionSign.synsem.cont.clinicalAdjunct && target.cont.clinicalAdjunct) {
    return undefined;
  }
  // A complete postfix cadence can bridge the procedure to its condition.
  // Its selected administration ownership remains outside that procedure's scope.
  const schedule = target.head.schedule;
  const administrationCadence = schedule?.attachmentClass === "administration" &&
    condition.targetEnd <= condition.sourceStart && condition.frames.length > 0 &&
    condition.frames.every(frame => frame.span.end < condition.targetEnd);
  return {
    head: administrationCadence ? { schedule } : {},
    valence: {
      instructions: scopedInstruction(condition, target),
      patientInstruction: condition.safety ? target.valence.patientInstruction : { text: condition.fullText }
    },
    cont: {
      clauseKind: conditionSign.synsem.cont.clauseKind ?? target.cont.clauseKind,
      clinicalAdjunct,
      scopedAdministrations: scopes,
      scopeClosed: true
    },
    nonlocal: {
      scopeRequirements: mergeScopeLists(
        conditionSign.synsem.nonlocal?.scopeRequirements,
        remainingRequirements,
        sameCondition
      )
    }
  };
}

export function unifySynsem(
  left: HpsgSynsem,
  right: HpsgSynsem,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const method = mergeMethod(left.head.method, right.head.method);
  if (method === undefined && left.head.method && right.head.method) {
    return undefined;
  }
  const route = mergeRoute(left.head.route, right.head.route, context);
  if (route === undefined && left.head.route && right.head.route) {
    return undefined;
  }
  let dose = mergeDose(left.head.dose, right.head.dose);
  if (dose === undefined && left.head.dose && right.head.dose) {
    return undefined;
  }
  let schedule = mergeSchedule(left.head.schedule, right.head.schedule);
  if (schedule === undefined && left.head.schedule && right.head.schedule) return undefined;
  // A stated period total divided into N doses is not N repetitions of the
  // undivided amount. The division complement licenses a typed period total,
  // and the resulting schedule represents the individual administrations.
  // Ordinary "30 mg daily" has no division complement and stays untouched.
  // A resolved weight-based dose (mg/kg) needs the same projection when its
  // period is separate from the unit. Preserve its patient-mass denominator
  // and weight requirement; append only the already-selected schedule period.
  // Rates with a time denominator must never be divided here a second time.
  const quantity = dose?.clinicalQuantity;
  const hasDivisionPeriod = dose?.divisionCount !== undefined && schedule &&
    (schedule.frequency ?? 1) === 1 && schedule.period !== undefined && schedule.periodUnit;
  if (dose?.divisionCount !== undefined && quantity?.dividedDoseCount !== dose.divisionCount &&
      (!quantity || (quantity.representation === "dose" && quantity.status === "resolved" &&
        !quantity.denominators.some(term => term.dimension === "time"))) &&
      (dose.value !== undefined || dose.range !== undefined) && dose.unit &&
      schedule && (hasDivisionPeriod || schedule.administrationDurationRange)) {
    const divisionCount = dose.divisionCount;
    const periodTerms = hasDivisionPeriod ? [{
      value: schedule.period!, unit: schedule.periodUnit!, dimension: "time" as const
    }] : [];
    const category = getUnitCategory(dose.unit);
    const dimension: HpsgClinicalQuantityDimension = category === "other"
      ? (getDoseUnitKind(dose.unit) === "biologic_unit" ? "biologic-activity" : "administration-unit") : category;
    if (dose.value !== undefined) {
      const projectedDose = { value: dose.value / dose.divisionCount, unit: dose.unit,
        ...(dose.comparator ? { comparator: dose.comparator } : {}) };
      dose = { ...dose, value: projectedDose.value, clinicalQuantity: {
        ...quantity,
        representation: "dose", status: "resolved",
        numerator: quantity?.numerator ?? { value: dose.value, unit: dose.unit, dimension,
          ...(dose.comparator ? { comparator: dose.comparator } : {}) },
        denominators: [...(quantity?.denominators ?? []), ...periodTerms],
        ...(hasDivisionPeriod ? { dailyTotal: true } : {}),
        ...dividedCarrierVolumes(quantity, divisionCount),
        dividedDoseCount: divisionCount, projectedDose
      } };
    } else if (dose.range) {
      // The projected range and recurrence own the completed division.
      // Consume its complement before a later independent rate can attach.
      dose = { ...dose, range: divideDoseRange(dose.range, divisionCount), divisionCount: undefined,
        ...(quantity || schedule.administrationDurationRange ? { clinicalQuantity: {
          ...quantity, representation: "dose", status: "resolved",
          numerator: quantity?.numerator ?? { range: dose.range, unit: dose.unit, dimension },
          denominators: [...(quantity?.denominators ?? []), ...periodTerms],
          ...(hasDivisionPeriod ? { dailyTotal: true } : {}),
          ...dividedCarrierVolumes(quantity, divisionCount), dividedDoseCount: divisionCount
        } } : {})
      };
    }
    // A civil-day interval names treatment days; its divided total belongs
    // within each such day, not across the intervening untreated days.
    if (hasDivisionPeriod) schedule = dividedFrequency(schedule, divisionCount);
  }
  // A selected run-time range or independent rate may divide the dose
  // before its cadence arrives. Complete that cadence once; a previously
  // selected dose denominator or frequency already owns its division.
  if ((dose?.clinicalQuantity?.representation === "rate-quantity" ||
       dose?.clinicalQuantity?.representation === "dose-with-rate-ratio" ||
       dose?.clinicalQuantity?.representation === "dose" && dose.clinicalQuantity.status === "resolved" &&
         !dose.clinicalQuantity.denominators.some(term => term.dimension === "time")) &&
      dose.clinicalQuantity.dividedDoseCount !== undefined &&
      (dose.clinicalQuantity.projectedDose || dose.range) && schedule &&
      (schedule.frequency ?? 1) === 1 && schedule.period !== undefined && schedule.periodUnit) {
    schedule = dividedFrequency(schedule, dose.clinicalQuantity.dividedDoseCount);
  }
  // A divided total supplies its authored period. An independent rate
  // denominator belongs to the infusion and cannot create a recurrence.
  const dividedQuantity = dose?.clinicalQuantity;
  const periodTotal = dividedQuantity?.representation === "dose" ? dividedQuantity
    : left.head.dose?.clinicalQuantity?.representation === "dose" ? left.head.dose.clinicalQuantity
    : right.head.dose?.clinicalQuantity?.representation === "dose" ? right.head.dose.clinicalQuantity : undefined;
  if (dividedQuantity?.dividedDoseCount !== undefined && periodTotal) {
    const period = periodTotal.denominators.find(term => term.dimension === "time");
    if (period) {
      const dividedSchedule = {
        frequency: dividedQuantity.dividedDoseCount,
        period: period.value,
        periodUnit: period.unit as HpsgScheduleFeature["periodUnit"]
      };
      const combined = mergeSchedule(schedule, dividedSchedule);
      if (!combined && schedule) return undefined;
      schedule = combined;
    }
  }
  const site = mergeSite(left.valence.site, right.valence.site, context);
  if (site === undefined && left.valence.site && right.valence.site) {
    return undefined;
  }
  const prn = mergePrn(left.valence.prn, right.valence.prn);
  if (prn === undefined && left.valence.prn && right.valence.prn) {
    return undefined;
  }
  if (!sameOptionalScalar(left.cont.regimenAdjustment, right.cont.regimenAdjustment)) return undefined;
  const regimenAdjustment = mergeOptionalScalar(left.cont.regimenAdjustment, right.cont.regimenAdjustment);
  const condition = mergeCondition(left.cont.condition, right.cont.condition);
  if (condition === undefined && left.cont.condition && right.cont.condition) return undefined;
  const clinicalAdjunct = mergeClinicalAdjunct(
    left.cont.clinicalAdjunct,
    right.cont.clinicalAdjunct
  );
  if (clinicalAdjunct === undefined &&
      left.cont.clinicalAdjunct && right.cont.clinicalAdjunct) return undefined;
  const coordinationMarker = mergeCoordinationMarker(
    left.cont.coordinationMarker,
    right.cont.coordinationMarker
  );
  if (coordinationMarker === undefined &&
      left.cont.coordinationMarker && right.cont.coordinationMarker) return undefined;
  const siteRelativeMarker = left.cont.siteRelativeMarker || right.cont.siteRelativeMarker
    ? mergeStructuredFeature(left.cont.siteRelativeMarker, right.cont.siteRelativeMarker)
    : undefined;
  if (siteRelativeMarker === undefined &&
      left.cont.siteRelativeMarker && right.cont.siteRelativeMarker) return undefined;
  const sitePredicate = left.cont.sitePredicate || right.cont.sitePredicate
    ? mergeStructuredFeature(left.cont.sitePredicate, right.cont.sitePredicate)
    : undefined;
  if (sitePredicate === undefined && left.cont.sitePredicate && right.cont.sitePredicate) {
    return undefined;
  }
  const siteRestriction = left.cont.siteRestriction || right.cont.siteRestriction
    ? mergeStructuredFeature(left.cont.siteRestriction, right.cont.siteRestriction)
    : undefined;
  if (siteRestriction === undefined &&
      left.cont.siteRestriction && right.cont.siteRestriction) return undefined;

  const result: HpsgSynsem = {
    head: {
      method,
      route,
      dose,
      schedule
    },
    valence: {
      site,
      prn,
      instructions: mergeInstructions(left.valence.instructions, right.valence.instructions),
      patientInstruction: mergePatientInstruction(
        left.valence.patientInstruction,
        right.valence.patientInstruction
      )
    },
    cont: {
      clauseKind: left.cont.clauseKind ?? right.cont.clauseKind,
      regimenAdjustment,
      condition,
      clinicalAdjunct,
      scopedAdministrations: mergeScopeLists(
        left.cont.scopedAdministrations,
        right.cont.scopedAdministrations,
        sameScopedAdministration
      ),
      scopeClosed: left.cont.scopeClosed || right.cont.scopeClosed ? true : undefined,
      coordinationMarker
    },
    nonlocal: {
      scopeRequirements: mergeScopeLists(
        left.nonlocal?.scopeRequirements,
        right.nonlocal?.scopeRequirements,
        sameCondition
      )
    }
  };
  // Keep absent optional features absent. Otherwise every ordinary chart key
  // and semantic comparison pays to walk three unused site-relative fields.
  // This changes representation cost, never which licensed signs can combine.
  if (siteRelativeMarker) result.cont.siteRelativeMarker = siteRelativeMarker;
  if (sitePredicate) result.cont.sitePredicate = sitePredicate;
  if (siteRestriction) result.cont.siteRestriction = siteRestriction;
  return result;
}

function withoutSiteRelativeContent(synsem: HpsgSynsem): HpsgSynsem {
  return {
    ...synsem,
    cont: {
      ...synsem.cont,
      siteRelativeMarker: undefined,
      sitePredicate: undefined,
      siteRestriction: undefined
    }
  };
}

function siteRelativeSynsem(
  markerSign: HpsgSign,
  predicateSign: HpsgSign,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const marker = markerSign.synsem.cont.siteRelativeMarker;
  const predicate = predicateSign.synsem.cont.sitePredicate;
  if (!marker || !predicate) return undefined;
  const base = unifySynsem(
    withoutSiteRelativeContent(markerSign.synsem),
    withoutSiteRelativeContent(predicateSign.synsem),
    context
  );
  if (!base) return undefined;
  const range = {
    start: Math.min(marker.range.start, predicate.range.start),
    end: Math.max(marker.range.end, predicate.range.end)
  };
  return {
    ...base,
    cont: {
      ...base.cont,
      siteRestriction: formBodySiteRestriction(predicate, marker.range,
        context.sourceText?.(range.start, range.end))
    }
  };
}

function restrictedSiteSynsem(
  headSign: HpsgSign,
  relativeSign: HpsgSign,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const restriction = relativeSign.synsem.cont.siteRestriction;
  const headSite = headSign.synsem.valence.site;
  if (!restriction || !headSite) return undefined;
  const base = unifySynsem(
    headSign.synsem,
    withoutSiteRelativeContent(relativeSign.synsem),
    context
  );
  if (!base?.valence.site) return undefined;
  return {
    ...base,
    valence: {
      ...base.valence,
      site: {
        ...base.valence.site,
        restrictions: appendUniqueStructured(
          base.valence.site.restrictions,
          [restriction]
        )
      }
    }
  };
}

function siteCoordinationSynsem(
  left: HpsgSynsem,
  right: HpsgSynsem,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const leftSite = left.valence.site;
  const rightSite = right.valence.site;
  const marker = left.cont.coordinationMarker ?? right.cont.coordinationMarker;
  if (!leftSite || !rightSite || !marker) return undefined;
  const withoutSites = (synsem: HpsgSynsem): HpsgSynsem => ({
    ...synsem,
    valence: { ...synsem.valence, site: undefined },
    cont: { ...synsem.cont, coordinationMarker: undefined }
  });
  const base = unifySynsem(withoutSites(left), withoutSites(right), context);
  const site = coordinatedSite(leftSite, rightSite, marker.coordination, context);
  if (!base || !site) return undefined;
  return {
    ...base,
    valence: { ...base.valence, site },
    cont: { ...base.cont, coordinationMarker: undefined }
  };
}

function hasDailyFrequencyDefaultEvidence(sign: HpsgSign): boolean {
  // Only an inferred interval code can yield to a separate count.
  // Keep complete counted phrases such as "twice daily" intact.
  return sign.evidence.some(item => item.scheduleDefault === "daily-frequency" &&
    item.scheduleFields && item.scheduleFields.indexOf("timingCode") >= 0);
}

function schedulePeriodMatches(left: HpsgScheduleFeature, right: HpsgScheduleFeature): boolean {
  return left.period !== undefined && right.period !== undefined &&
    left.period === right.period && left.periodUnit !== undefined &&
    left.periodUnit === right.periodUnit;
}

function hasIndependentCadenceEvidence(sign: HpsgSign): boolean {
  return sign.evidence.some(item => item.scheduleDefault !== "weekday-recurrence" &&
    item.scheduleFields?.some(field => field === "frequency" || field === "frequencyMax" ||
      field === "period" || field === "periodMax" || field === "periodUnit" || field === "timingCode"));
}

function refinedDefaultCadenceSynsem(
  cadenceSign: HpsgSign,
  explicitSign: HpsgSign
): HpsgSynsem | undefined {
  const cadence = cadenceSign.synsem.head.schedule;
  const explicit = explicitSign.synsem.head.schedule;
  if (!cadence || !explicit || cadence.frequency !== 1) return undefined;
  if (cadence.period === 1 && cadence.periodUnit === FhirPeriodUnit.Week && cadence.dayOfWeek?.length &&
      explicit.period !== undefined && explicit.periodUnit !== undefined &&
      (explicit.frequency !== 1 || !schedulePeriodMatches(cadence, explicit)) &&
      cadenceSign.evidence.some(item => item.scheduleDefault === "weekday-recurrence") &&
      !hasIndependentCadenceEvidence(cadenceSign) && hasIndependentCadenceEvidence(explicitSign)) {
    // The weekday remains a restriction; only its inferred weekly cadence yields.
    // Once an authored cadence owns this sign, later cadence conflicts stay conflicts.
    return {
      ...cadenceSign.synsem,
      head: {
        ...cadenceSign.synsem.head,
        schedule: {
          ...cadence,
          frequency: undefined,
          period: undefined,
          periodUnit: undefined
        }
      }
    };
  }
  if (explicit.frequency === undefined || explicit.frequency === 1 || !hasDailyFrequencyDefaultEvidence(cadenceSign) ||
      !schedulePeriodMatches(cadence, explicit)) return undefined;
  return {
    ...cadenceSign.synsem,
    head: {
      ...cadenceSign.synsem.head,
      schedule: { ...cadence, frequency: undefined, timingCode: undefined }
    }
  };
}

/** A more specific registered event qualifies one broad daypart occurrence.
 * Coordinated anchors and separately quantified heads retain their occurrences. */
function daypartEventAdjunctSynsem(
  daypartSign: HpsgSign, eventSign: HpsgSign, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const daypart = daypartSign.synsem.head.schedule, event = eventSign.synsem.head.schedule;
  const isChoiceEvent = Boolean(!event?.when?.length && event?.eventAlternatives?.length);
  if (daypart?.when?.length !== 1 || (!event?.when?.length && !isChoiceEvent) ||
      !context.sourceText || daypart.offset !== undefined ||
      daypart.offsetMin !== undefined || daypart.offsetMax !== undefined ||
      (daypartSign.synsem.head.dose && eventSign.synsem.head.dose)) return undefined;
  // A generic meal qualifier can accompany one specific meal event.
  // Its existing meal normalization still owns that qualifier; it does not
  // prevent the specific event from refining this adjacent broad daypart.
  const broad = daypart.when[0];
  const refinesBroad = (values: readonly EventTiming[] | undefined): boolean => {
    if (!values?.length) return false;
    const specifics = values.filter(value => value !== EventTiming.Meal);
    if (specifics.length !== 1) return false;
    const specific = specifics[0];
    return broad !== specific &&
      (broad === EventTiming.Night && specific === EventTiming["Before Sleep"] ||
        (DOSE_TARGET_EVENT_MEMBERS.get(broad)?.indexOf(specific) ?? -1) >= 0);
  };
  const refinedByEvent = isChoiceEvent
    ? event!.eventAlternatives!.every(option => refinesBroad(option.when))
    : refinesBroad(event!.when);
  if (!refinedByEvent) return undefined;
  const eventRange = (sign: HpsgSign, allowChoiceConnector = false) => {
    const indices = new Set<number>();
    for (const evidence of sign.evidence)
      if ((evidence.scheduleFields?.indexOf("when") ?? -1) >= 0 ||
          allowChoiceConnector && (evidence.scheduleFields?.indexOf("eventAlternatives") ?? -1) >= 0)
        for (const index of evidence.tokenIndices) indices.add(index);
    let start = Infinity, end = -Infinity, coordinated = false;
    for (const token of sign.tokens) {
      if (!indices.has(token.index)) continue;
      start = Math.min(start, token.sourceStart);
      end = Math.max(end, token.sourceEnd);
      if (!allowChoiceConnector)
        coordinated ||= coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown";
    }
    if (allowChoiceConnector && start === Infinity && sign.synsem.head.schedule?.sourceRanges?.length) {
      for (const range of sign.synsem.head.schedule.sourceRanges) {
        start = Math.min(start, range.start);
        end = Math.max(end, range.end);
      }
    }
    return { start, end, coordinated };
  };
  const daypartRange = eventRange(daypartSign), specificRange = eventRange(eventSign, isChoiceEvent);
  if (daypartRange.start === Infinity || specificRange.start === Infinity ||
      daypartRange.coordinated || specificRange.coordinated) return undefined;
  const start = daypartRange.end <= specificRange.start ? daypartRange.end : specificRange.end;
  const end = daypartRange.end <= specificRange.start ? specificRange.start : daypartRange.start;
  if (start > end) return undefined;
  if (!/^\s*,?\s*$/u.test(context.sourceText(start, end))) {
    // A selected meal-state instruction can intervene within the same dose.
    // Its existing frame owns the words; grammar particles do not add an event.
    const mealStateSpans: AdviceFrame["span"][] = [];
    for (const sign of [daypartSign, eventSign])
      for (const instruction of sign.synsem.valence.instructions ?? [])
        for (const frame of instruction.frames ?? [])
          if (frame.args.some(argument => argument.role === AdviceArgumentRole.MealState))
            mealStateSpans.push(frame.span);
    if (!mealStateSpans.length) return undefined;
    let sawBridge = false;
    for (const sign of [daypartSign, eventSign]) {
      for (const token of sign.tokens) {
        if (!(token.sourceStart >= start && token.sourceEnd <= end)) continue;
        sawBridge = true;
        const lower = token.canonical;
        if (lower !== undefined && coordinationConnectorKind(lower) !== "unknown" ||
            !token.eventAdjunctParticle &&
            (!lower || !EVENT_PREPOSITIONS.has(lower) && !INSTRUCTION_NOMINAL_ARTICLES.has(lower)) &&
            !mealStateSpans.some(span => span.start <= token.sourceStart && token.sourceEnd <= span.end))
          return undefined;
      }
    }
    if (!sawBridge) return undefined;
  }
  return { ...daypartSign.synsem, head: { ...daypartSign.synsem.head,
    schedule: { ...daypart, when: undefined } } };
}

/** A meal relation or matching daypart qualifies the same fixed-clock administrations.
 * Explicit coordination or separate quantified heads retain their event union.
 * @param clockSign Daughter supplying exact clock anchors.
 * @param mealSign Daughter supplying a recognized meal or daypart modifier.
 * @param context Existing source ranges, used only for adjacency/coordination.
 */
function isMealTimingEvent(event: NonNullable<HpsgScheduleFeature["when"]>[number]): boolean {
  for (const values of MEAL_TIMING_BY_RELATION.values()) {
    for (const value of values.values()) if (value === event) return true;
  }
  return false;
}

function fixedClockEventAdjunctSynsem(
  clockSign: HpsgSign, mealSign: HpsgSign, context: HpsgUnificationContext,
  mealSynsem: HpsgSynsem = mealSign.synsem
): { synsem: HpsgSynsem; qualifiedDaypartTokens?: number[] } | undefined {
  const clock = clockSign.synsem.head.schedule;
  const meal = mealSynsem.head.schedule;
  if (!clock?.timeOfDay?.length || !meal?.when?.length ||
      !context.sourceText ||
      (clockSign.synsem.head.dose && mealSynsem.head.dose)) return undefined;
  const mealQualification = meal.when.every(isMealTimingEvent);
  let qualifiedDayparts: Set<EventTiming> | undefined;
  if (meal.offset === undefined && meal.offsetMin === undefined && meal.offsetMax === undefined) {
    for (const event of meal.when) {
      const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
      // A matching clock owns only its daypart qualifier. Other coordinated
      // events, such as bedtime, retain their independent occurrences.
      if (range && clock.timeOfDay.some(value => {
        const hour = Number(value.slice(0, 2));
        return clockHourInRange(hour, range);
      })) (qualifiedDayparts ??= new Set()).add(event);
    }
  }
  const daypartQualification = Boolean(qualifiedDayparts?.size);
  // A composed daypart daughter may already contain an independent clock.
  // Its local qualifier can still attach across this constituent boundary.
  // Meal counsel retains its existing clock-free daughter requirement.
  if (!daypartQualification && (!mealQualification || meal.timeOfDay?.length)) return undefined;
  const tokensFor = (sign: HpsgSign, field: "when" | "timeOfDay") => {
    const indices = new Set<number>();
    let qualifyingIndices: Set<number> | undefined;
    // When the complete typed event daughter qualifies, its evidence owns
    // the whole phrase, including registered multiword daypart expressions.
    if (field === "when" && qualifiedDayparts &&
        meal.when!.some(event => !qualifiedDayparts!.has(event))) {
      qualifyingIndices = new Set();
      const parts = sign.tokens.map(token => token.canonical ?? token.lower);
      for (let start = 0; start < parts.length; start++) {
        const event = resolveEventTimingExpression(parts, start);
        if (!event || !qualifiedDayparts.has(event.timing)) continue;
        for (let index = start; index < start + event.length; index++)
          qualifyingIndices.add(sign.tokens[index].index);
      }
    }
    for (const item of sign.evidence) {
      // A refined NEXT daypart still owns its onset tokens, not the
      // remaining meal modifier or a coordinator between them.
      if (item.scheduleFields?.indexOf(field) === -1 || !item.scheduleFields ||
          field === "when" && mealSynsem !== mealSign.synsem && isNextDayScheduleRule(item.rule)) continue;
      if (qualifyingIndices && !item.tokenIndices.some(index => qualifyingIndices!.has(index))) continue;
      for (const index of item.tokenIndices) indices.add(index);
    }
    return sign.tokens.filter(token => indices.has(token.index));
  };
  const clocks = tokensFor(clockSign, "timeOfDay"), meals = tokensFor(mealSign, "when");
  if (!clocks.length || !meals.length) return undefined;
  // The clock-list constituent can own its introductory comma. That
  // punctuation must not hide the following coordinator at its outer edge.
  const clockEdges = clocks.filter(token => token.original !== ",");
  const mealEdges = meals.filter(token => token.original !== ",");
  if (!clockEdges.length || !mealEdges.length) return undefined;
  const firstClock = clockEdges.reduce((a, b) => a.sourceStart < b.sourceStart ? a : b);
  const lastClock = clockEdges.reduce((a, b) => a.sourceEnd > b.sourceEnd ? a : b);
  const firstMeal = mealEdges.reduce((a, b) => a.sourceStart < b.sourceStart ? a : b);
  const lastMeal = mealEdges.reduce((a, b) => a.sourceEnd > b.sourceEnd ? a : b);
  const linked = (token: typeof firstClock) =>
    coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown";
  if (lastClock.sourceEnd <= firstMeal.sourceStart && (linked(lastClock) || linked(firstMeal)) ||
      lastMeal.sourceEnd <= firstClock.sourceStart && (linked(lastMeal) || linked(firstClock))) return undefined;
  const clockStart = Math.min(...clocks.map(token => token.sourceStart));
  const clockEnd = Math.max(...clocks.map(token => token.sourceEnd));
  const mealStart = Math.min(...meals.map(token => token.sourceStart));
  const mealEnd = Math.max(...meals.map(token => token.sourceEnd));
  const bridgeStart = clockEnd <= mealStart ? clockEnd : mealEnd;
  const bridgeEnd = clockEnd <= mealStart ? mealStart : clockStart;
  if (bridgeStart > bridgeEnd) return undefined;
  const gap = context.sourceText(bridgeStart, bridgeEnd);
  if (!/^[\s,;]*$/u.test(gap)) {
    // Other schedule daughters can intervene without introducing another
    // administration: the duration in "at 07:00 for 7 days before meals".
    // Their existing typed evidence must own every non-separator token.
    const allowed = new Set<number>();
    const fields = ["boundsDuration", "duration", "durationMax", "durationUnit", "durationMaxUnit", "frequency", "frequencyMax", "period", "periodMax", "periodUnit", "count", "countMax"];
    for (const sign of [clockSign, mealSign]) {
      for (const evidence of sign.evidence) {
        if (!evidence.scheduleFields?.length ||
            !(mealSynsem !== mealSign.synsem && isNextDayScheduleRule(evidence.rule)) &&
            !evidence.scheduleFields.every(field => fields.indexOf(field) >= 0)) continue;
        for (const index of evidence.tokenIndices) allowed.add(index);
      }
    }
    const bridge = [...clockSign.tokens, ...mealSign.tokens].filter(token =>
      token.sourceStart >= bridgeStart && token.sourceEnd <= bridgeEnd);
    if (!bridge.length || bridge.some(token =>
      coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown" ||
      (!/^[,;:]$/u.test(token.original) &&
        !CLOCK_LEAD_TOKENS.has(token.canonical ?? token.lower) && !allowed.has(token.index)))) return undefined;
  }
  const text = context.sourceText(mealStart, mealEnd).trim();
  if (!text) return undefined;
  // The typed qualifier modifies the existing clock, adding no separate
  // administration position. Retain its source evidence on this construction.
  if (daypartQualification) {
    const when = meal.when.filter(event => !qualifiedDayparts!.has(event));
    return { synsem: { ...mealSynsem, head: { ...mealSynsem.head,
      schedule: { ...meal, when: when.length ? when : undefined } } },
      qualifiedDaypartTokens: meals.map(token => token.index) };
  }
  const instruction: HpsgInstructionFeature =
    meal.offset === undefined && meal.offsetMin === undefined && meal.offsetMax === undefined
      ? mealInstructionWording(meal.when, text) : { text };
  instruction.evidence = [{ rule: "hpsg.cx.schedule.fixed-clock-meal-qualification",
    spans: [{ start: mealStart, end: mealEnd, text }] }];
  return { synsem: {
    ...mealSynsem,
    head: { ...mealSynsem.head, schedule: {
      ...meal, when: undefined, offset: undefined, offsetMin: undefined, offsetMax: undefined
    } },
    valence: { ...mealSynsem.valence,
      instructions: mergeInstructions(mealSynsem.valence.instructions, [instruction]) }
  } };
}

/** An exact clock refines the daypart of NEXT within one administration.
 * Its lexical evidence identifies only that inferred anchor; independently
 * coordinated events retain their own occurrence. */
function nextDayClockAdjunctSynsem(
  clockSign: HpsgSign, onsetSign: HpsgSign, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const clock = clockSign.synsem.head.schedule, onset = onsetSign.synsem.head.schedule;
  if (!clock?.timeOfDay?.length || !onset?.when?.length ||
      onset.phaseStartReference !== "treatment-day-start") return undefined;
  const nextDay = onsetSign.evidence.find(item => isNextDayScheduleRule(item.rule));
  if (!nextDay) return undefined;
  const onsetIndices = new Set(nextDay.tokenIndices), clockIndices = new Set<number>();
  for (const evidence of clockSign.evidence)
    if ((evidence.scheduleFields?.indexOf("timeOfDay") ?? -1) >= 0)
      for (const index of evidence.tokenIndices) clockIndices.add(index);
  let onsetStart = Infinity, onsetEnd = -Infinity, clockStart = Infinity, clockEnd = -Infinity;
  let daypart: EventTiming | undefined;
  for (const token of onsetSign.tokens) {
    if (!onsetIndices.has(token.index)) continue;
    onsetStart = Math.min(onsetStart, token.sourceStart);
    onsetEnd = Math.max(onsetEnd, token.sourceEnd);
    daypart ??= EVENT_TIMING_TOKENS[token.canonical ?? token.lower];
  }
  for (const token of clockSign.tokens) {
    // A clock-list daughter can own a trailing connector. It belongs to the
    // bridge, not the last clock, so it cannot hide explicit event coordination.
    if (!clockIndices.has(token.index) ||
        coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown") continue;
    clockStart = Math.min(clockStart, token.sourceStart);
    clockEnd = Math.max(clockEnd, token.sourceEnd);
  }
  if (!daypart || clockStart === Infinity) return undefined;
  const bridgeStart = onsetEnd <= clockStart ? onsetEnd : clockEnd;
  const bridgeEnd = onsetEnd <= clockStart ? clockStart : onsetStart;
  if (bridgeStart > bridgeEnd) return undefined;
  // A coordinator can still be an uncombined daughter. Its declared lexical
  // surface in this owned bridge retains both events in either word order.
  if (context.sourceText &&
      coordinationConnectorKind(context.sourceText(bridgeStart, bridgeEnd)) !== "unknown") return undefined;
  for (const sign of [clockSign, onsetSign])
    for (const token of sign.tokens)
      if (token.sourceStart >= bridgeStart && token.sourceEnd <= bridgeEnd &&
          coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown") return undefined;
  const when = onset.when.filter(event => event !== daypart);
  return { ...onsetSign.synsem, head: { ...onsetSign.synsem.head,
    schedule: { ...onset, when: when.length ? when : undefined } } };
}

function scheduleRefinementSynsems(
  left: HpsgSign,
  right: HpsgSign,
  context: HpsgUnificationContext
): { left: HpsgSynsem; right: HpsgSynsem; refined: boolean; qualifiedDaypartTokens?: number[] } {
  // Both refinements require a clock on one daughter and a typed event
  // on the other. Preserve next-day precedence in either direction.
  const ls = left.synsem.head.schedule, rs = right.synsem.head.schedule;
  if (ls?.timeOfDay?.length && rs?.when?.length || rs?.timeOfDay?.length && ls?.when?.length) {
    const nextDayRight = nextDayClockAdjunctSynsem(left, right, context);
    if (nextDayRight) {
      const qualified = fixedClockEventAdjunctSynsem(left, right, context, nextDayRight);
      return { left: left.synsem, right: qualified?.synsem ?? nextDayRight, refined: true,
        qualifiedDaypartTokens: qualified?.qualifiedDaypartTokens };
    }
    const nextDayLeft = nextDayClockAdjunctSynsem(right, left, context);
    if (nextDayLeft) {
      const qualified = fixedClockEventAdjunctSynsem(right, left, context, nextDayLeft);
      return { left: qualified?.synsem ?? nextDayLeft, right: right.synsem, refined: true,
        qualifiedDaypartTokens: qualified?.qualifiedDaypartTokens };
    }
    const qualifiedRight = fixedClockEventAdjunctSynsem(left, right, context);
    if (qualifiedRight) return { left: left.synsem, right: qualifiedRight.synsem, refined: true,
      qualifiedDaypartTokens: qualifiedRight.qualifiedDaypartTokens };
    const qualifiedLeft = fixedClockEventAdjunctSynsem(right, left, context);
    if (qualifiedLeft) return { left: qualifiedLeft.synsem, right: right.synsem, refined: true,
      qualifiedDaypartTokens: qualifiedLeft.qualifiedDaypartTokens };
  }
  const refinedLeft = daypartEventAdjunctSynsem(left, right, context) ?? refinedDefaultCadenceSynsem(left, right);
  if (refinedLeft) return { left: refinedLeft, right: right.synsem, refined: true };
  const refinedRight = daypartEventAdjunctSynsem(right, left, context) ?? refinedDefaultCadenceSynsem(right, left);
  if (refinedRight) return { left: left.synsem, right: refinedRight, refined: true };
  return { left: left.synsem, right: right.synsem, refined: false };
}

/** A bare daily interval repeats every independently coordinated position.
 * The lexical daughters own both the cadence and the connective. Adjacent
 * qualifiers contribute no link. A selected list comma joins positions. */
function bindDailyPositions(
  left: HpsgSign, right: HpsgSign, mother: HpsgSynsem, qualifyingTokens?: readonly number[]
): HpsgSynsem {
  const schedule = mother.head.schedule;
  if (!schedule || schedule.attachmentClass === "procedure" ||
      schedule.period !== 1 || schedule.periodUnit !== FhirPeriodUnit.Day ||
      schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return mother;
  const positions = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0);
  if (schedule.eventAlternatives?.length) {
    // Independent positions accompany every option of a choice, however the
    // two are punctuated. Only a bare daily interval yields to their count.
    const options = choiceAnchorCount(schedule.eventAlternatives);
    if (!options || !positions) return mother;
    if (schedule.timeOfDay?.length && !schedule.when?.length &&
        mother.cont.coordinationMarker?.coordination !== "conjunction" &&
        schedule.eventAlternatives.every(option =>
          option.when?.length && option.when.every(isMealTimingEvent))) {
      return mother;
    }
    let daily = false;
    for (const daughter of [left, right]) for (const item of daughter.evidence) {
      const fields = item.scheduleFields;
      if (!fields || fields.indexOf("frequency") < 0 && fields.indexOf("timingCode") < 0) continue;
      if (item.scheduleDefault !== "daily-frequency") return mother;
      daily = true;
    }
    return !daily || schedule.frequency === positions + options ? mother :
      { ...mother, head: { ...mother.head, schedule: dividedFrequency(schedule, positions + options) } };
  }
  const marker = mother.cont.coordinationMarker;
  const asNeeded = mother.valence.prn?.enabled === true;
  if (positions < 2 || schedule.frequency === positions && !asNeeded ||
      marker && marker.coordination !== "conjunction") return mother;

  // A selected later medication action owns its own position. The source
  // incidence distinguishes it from a clock qualifying the primary event.
  let methodStart: number | undefined;
  for (const daughter of [left, right]) for (const item of daughter.evidence) {
    if (item.lexicalCategory !== "method") continue;
    const token = daughter.tokens.find(token => token.index === item.tokenIndices[0]);
    if (token && (methodStart === undefined || token.sourceStart < methodStart)) methodStart = token.sourceStart;
  }
  const separateFrames: AdviceFrame[] = [];
  if (methodStart !== undefined) for (const instruction of mother.valence.instructions ?? []) {
    for (const frame of instruction.frames ?? []) {
      if (frame.force === AdviceForce.Sequence && frame.polarity !== AdvicePolarity.Negate &&
          frame.span.start > methodStart &&
          frame.args.some(argument => argument.role === AdviceArgumentRole.Theme)) separateFrames.push(frame);
    }
  }

  // A daypart that only qualifies a clock is that clock's wording, not a
  // position of its own, although its source evidence is still retained.
  let qualifiers: Set<number> | undefined;
  for (const tokens of [qualifyingTokens,
    ...left.evidence.concat(right.evidence).map(item =>
      item.rule === FIXED_CLOCK_DAYPART_QUALIFICATION_RULE ? item.tokenIndices : undefined)]) {
    for (const index of tokens ?? []) (qualifiers ??= new Set()).add(index);
  }
  let daily = false, selected = 0, separatelyGoverned = 0, joined = false, nextClock = -1;
  for (const daughter of [left, right]) {
    for (const item of daughter.evidence) {
      const fields = item.scheduleFields;
      if (fields && (fields.indexOf("frequency") >= 0 || fields.indexOf("timingCode") >= 0)) {
        if (item.scheduleDefault !== "daily-frequency") return mother;
        daily = true;
      }
      if (item.coordination === "conjunction") {
        joined = selected > 0;
      } else if (qualifiers && fields && fields.indexOf("timeOfDay") < 0 &&
          item.tokenIndices.every(index => qualifiers!.has(index))) {
        continue;
      } else if (fields && (schedule.when?.length && fields.indexOf("when") >= 0 ||
          schedule.timeOfDay?.length && fields.indexOf("timeOfDay") >= 0)) {
        // Complete adjacent clocks also form a list without punctuation.
        // A dose, event or qualifier between them breaks this adjacency.
        const clock = fields.indexOf("timeOfDay") >= 0;
        const lastToken = daughter.tokens.find(token => token.index === item.tokenIndices[item.tokenIndices.length - 1]);
        const governed = lastToken && separateFrames.some(frame => frame.args.some(argument =>
          argument.role === AdviceArgumentRole.Time && argument.span &&
          argument.span.start <= lastToken.sourceStart && lastToken.sourceEnd <= argument.span.end &&
          (schedule.when?.some(event => event === argument.normalized) ||
            schedule.timeOfDay?.some(time => time === argument.normalized))));
        const count = item.conjunctivePositionCount ?? 1;
        if (!selected || joined || clock && item.tokenIndices[0] === nextClock || governed && !asNeeded)
          selected += count;
        else if (governed) separatelyGoverned += count;
        nextClock = clock ? item.tokenIndices[item.tokenIndices.length - 1] + 1 : -1;
        joined = false;
      } else if (item.lexicalCategory === "dose" || item.lexicalCategory === "method") {
        nextClock = -1;
        joined = false;
      }
    }
  }
  // Coordinated Time positions keep their own count under a bare daily
  // interval. A later medication Action alone adds no PRN allowance. PRN can
  // attach late, so recompute only when every position has selected ownership.
  // The evidence check above preserves authored counts and codes.
  if (!daily || selected + separatelyGoverned !== positions) return mother;
  return schedule.frequency === selected ? mother :
    { ...mother, head: { ...mother.head, schedule: dividedFrequency(schedule, selected) } };
}

// Direct comparison avoids hashing short lexical constituents. For long
// phrases a Set keeps the union linear, with the same first-occurrence order.
function consumedTokenUnion(left: number[], right: number[]): number[] {
  if (left.length + right.length <= 24) return appendUnique(left, right) ?? [];
  const seen = new Set(left);
  for (let i = 0; i < right.length; i++) seen.add(right[i]);
  return Array.from(seen);
}

export function combineSigns(
  left: HpsgSign,
  right: HpsgSign,
  context: HpsgUnificationContext,
  rule: string,
  acceptMother?: HpsgMotherAcceptance
): HpsgSign | undefined {
  const selectedConstruction = selectHpsgConstruction(left, right);
  if (!selectedConstruction) return undefined;
  const leftHeads = selectedConstruction.construction.headSide === "left";
  const target = leftHeads ? left : right;
  const nonHead = leftHeads ? right : left;
  const refinement = scheduleRefinementSynsems(left, right, context);
  const combined = selectedConstruction.construction.operation === "scope"
    ? scopeSynsem(nonHead, target)
    : selectedConstruction.construction.operation === "form-site-relative"
      ? siteRelativeSynsem(left, right, context)
    : selectedConstruction.construction.operation === "restrict-site"
      ? restrictedSiteSynsem(target, nonHead, context)
    : selectedConstruction.motherType === "site-coordination-phrase"
      ? siteCoordinationSynsem(refinement.left, refinement.right, context)
    : unifySynsem(refinement.left, refinement.right, context);
  if (!combined) return undefined;
  const synsem = bindDailyPositions(left, right, combined, refinement.qualifiedDaypartTokens);
  const score = left.score + right.score +
    (selectedConstruction.motherType === "site-coordination-phrase" ? 6 : 1);
  // Some conditional daughters consume a later alternative marker outside
  // their span. Preserve the exact union rank even for adjacent sign spans.
  const tokenIndices = consumedTokenUnion(left.consumedTokenIndices, right.consumedTokenIndices);
  if (acceptMother && !acceptMother(selectedConstruction.motherType,
      Math.min(left.span.start, right.span.start), Math.max(left.span.end, right.span.end), synsem,
      tokenIndices.length, score,
      left.evidence.length + right.evidence.length + 1 +
        (refinement.qualifiedDaypartTokens ? 1 : 0))) return undefined;
  const fs = combineSignFeatureStructures(
    left.fs,
    right.fs,
    selectedConstruction.motherType,
    selectedConstruction.construction.headSide,
    selectedConstruction.construction.operation === "scope" ||
      selectedConstruction.construction.operation === "form-site-relative" ||
      selectedConstruction.construction.operation === "restrict-site" ||
      selectedConstruction.motherType === "site-coordination-phrase" ||
      refinement.refined || synsem !== combined
      ? synsem
      : undefined
  );
  if (!fs) {
    return undefined;
  }
  const evidence = left.evidence.concat(right.evidence);
  if (refinement.qualifiedDaypartTokens) {
    evidence.push({ rule: FIXED_CLOCK_DAYPART_QUALIFICATION_RULE,
      tokenIndices: refinement.qualifiedDaypartTokens });
  }
  evidence.push({ rule, tokenIndices });
  return {
    type: selectedConstruction.motherType,
    span: {
      start: Math.min(left.span.start, right.span.start),
      end: Math.max(left.span.end, right.span.end)
    },
    tokens: left.tokens.concat(right.tokens),
    synsem,
    fs,
    construction: selectedConstruction.construction,
    consumedTokenIndices: tokenIndices,
    siteTokenIndices: appendUnique(left.siteTokenIndices, right.siteTokenIndices),
    warnings: appendUnique(left.warnings, right.warnings),
    evidence,
    score
  };
}
