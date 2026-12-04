import {
  adviceTemplateRepresentedActions, buildAdditionalInstructionFramesFromCoding, composedCodedAdviceActions,
  correspondingAdviceArguments, findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording,
  preservesAdviceCoding
} from "../advice";
import { getPrimitiveTranslation } from "../fhir-translations";
import { getBodySiteText } from "../body-site-lookup";
import { bodySiteTextConflictsWithCoding } from "../body-site-target";
import { resolveMedicationInstructionActionForMethod } from "../instruction-action-terminology";
import { routeCodeFromCodings } from "../maps";
import { codingSystemWithSnomedDefault } from "../snomed";
import { equalStructuredValues } from "../stable-structure";
import { resolveSymptomDefinition } from "../symptom-terminology";
import {
  matchesDailyCodeCadence, TIMING_CODE_DAILY_FREQUENCIES, TIMING_CODE_HOURLY_PERIODS
} from "../timing-summary";
import { AdvicePolarity, FhirPeriodUnit, RouteCode } from "../types";
import type {
  AdviceArgument, AdviceFrame, BodySiteSpatialRelation, CanonicalAdditionalInstructionExpr, CanonicalInstructionCondition, FhirCodeableConcept, FhirCoding, MedicationCondition
} from "../types";
import { getQuantityDurationUnit } from "../unit-lexicon";
import { convertQuantityValue, getQuantityComparisonUnit, sameConvertedQuantityValue } from "../utils/units";
import type {
  CanonicalAdministration, CanonicalAmount, CanonicalBoundary, CanonicalConcept, CanonicalCourse,
  CanonicalDoseLimit, CanonicalMeasure, CanonicalRange, CanonicalRecurrence, CanonicalSafety,
  CanonicalStage, CanonicalTiming
} from "./course";

export interface DosageDifference {
  path: string;
  primary: unknown;
  other: unknown;
  reason: "different-meaning" | "unpaired-text" | "ambiguous-alignment";
}

type Comparison<T> = (left: T | undefined, right: T | undefined) => boolean;
type FieldRules<T> = { [K in keyof T]?: false | ((a: T[K], b: T[K]) => boolean) };

const empty = <T>(items: readonly T[] | undefined): readonly T[] => items ?? [];
const equivalent = <T>(left: T | undefined, right: T | undefined, equal: (a: T, b: T) => boolean): boolean =>
  left === right || (left !== undefined && right !== undefined && equal(left, right));

function ordered<T>(compare: Comparison<T>): Comparison<readonly T[]> {
  return (left, right) => {
    const before = empty(left), after = empty(right);
    return before.length === after.length && before.every((item, index) => compare(item, after[index]));
  };
}

function sameSet<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
  const before = new Set(left), after = new Set(right);
  return before.size === after.size && [...before].every(item => after.has(item));
}

function firstDifference<T extends object>(
  left: T, right: T, path: string, rules: FieldRules<T> = {}
): DosageDifference | undefined {
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)] as (keyof T)[])) {
    const compare = rules[key];
    if (compare === false || (typeof compare === "function" ? compare(left[key], right[key]) :
      equalStructuredValues(left[key], right[key]))) continue;
    return { path: path ? `${path}.${String(key)}` : String(key), primary: left[key], other: right[key], reason: "different-meaning" };
  }
  return undefined;
}

function codedIdentity(code: NonNullable<CanonicalConcept["coding"]>[number]): string {
  return `${codingSystemWithSnomedDefault(code) ?? ""}|${code.code ?? ""}|${code.version ?? ""}`;
}

function identities(concept: CanonicalConcept | undefined): string[] {
  return (concept?.coding ?? []).filter(entry => entry.code).map(codedIdentity);
}

function sameConcept(left: CanonicalConcept | undefined, right: CanonicalConcept | undefined): boolean {
  if (left === right) return true;
  const before = identities(left), after = identities(right);
  if (before.length || after.length) return sameSet(before, after);
  return (left?.text ?? left?.coding?.[0]?.display) === (right?.text ?? right?.coding?.[0]?.display);
}

function establishedSiteText(site: CanonicalConcept | undefined): string | undefined {
  if (!site?.text) return undefined;
  const text = site.text.trim();
  for (const coding of site.coding ?? []) {
    if (coding.code && !bodySiteTextConflictsWithCoding(text, coding) &&
        [coding.display, getBodySiteText({ ...coding, code: coding.code })].indexOf(text) >= 0)
      return undefined;
  }
  return text;
}

function sameSite(left: CanonicalConcept | undefined, right: CanonicalConcept | undefined): boolean {
  return sameConcept(left, right) && establishedSiteText(left) === establishedSiteText(right);
}

function sameSpatial(left: BodySiteSpatialRelation | undefined, right: BodySiteSpatialRelation | undefined): boolean {
  return equivalent(left, right, (a, b) =>
    sameConcept({ text: a.relationText, coding: a.relationCoding && [a.relationCoding] },
      { text: b.relationText, coding: b.relationCoding && [b.relationCoding] }) &&
    sameSite(a.targetConcept ?? { text: a.targetText, coding: a.targetCoding && [a.targetCoding] },
      b.targetConcept ?? { text: b.targetText, coding: b.targetCoding && [b.targetCoding] }));
}

function sameMeasure(left: CanonicalMeasure | undefined, right: CanonicalMeasure | undefined): boolean {
  return equivalent(left, right, (a, b) => {
    if (a.comparator !== b.comparator) return false;
    if (a.value === b.value && a.unit === b.unit && a.code === b.code && a.system === b.system) return true;
    // Distinct explicit codes need registered dimensions or count identities.
    // A coincidentally identical display label cannot reconcile opaque codes.
    const distinctCoding = Boolean(a.code && b.code && (a.code !== b.code || a.system !== b.system));
    const from = distinctCoding ? { code: a.code, system: a.system } : a;
    const to = distinctCoding ? { code: b.code, system: b.system } : b;
    if (distinctCoding && (!getQuantityComparisonUnit(from) || !getQuantityComparisonUnit(to))) return false;
    const result = convertQuantityValue(a.value ?? 1, from, to);
    return (a.value === undefined) === (b.value === undefined) &&
      sameConvertedQuantityValue(result, b.value ?? 1, from, to);
  });
}

function sameDuration(left: CanonicalMeasure | undefined, right: CanonicalMeasure | undefined): boolean {
  const unit = getQuantityDurationUnit(left);
  return sameMeasure(left, right) || Boolean(left && right && unit && unit === getQuantityDurationUnit(right) &&
    left.value === right.value && left.comparator === right.comparator);
}

function rangeComparison(compare: Comparison<CanonicalMeasure>): Comparison<CanonicalRange> {
  return (left, right) => equivalent(left, right, (a, b) => compare(a.low, b.low) && compare(a.high, b.high));
}

const sameRange = rangeComparison(sameMeasure);
const sameDurationRange = rangeComparison(sameDuration);

function sameAmount(left: CanonicalAmount | undefined, right: CanonicalAmount | undefined): boolean {
  return equivalent(left, right, (a, b) => !firstDifference(a, b, "", {
    provenance: false, quantity: sameMeasure, range: sameRange, rate: sameMeasure, rateRange: sameRange,
    role: sameConcept, rateRatio: (before, after) => equivalent(before, after,
      (x, y) => sameMeasure(x.numerator, y.numerator) && sameMeasure(x.denominator, y.denominator))
  }));
}

function sameLimit(left: CanonicalDoseLimit | undefined, right: CanonicalDoseLimit | undefined): boolean {
  return equivalent(left, right, (a, b) => !firstDifference(a, b, "", {
    provenance: false, amount: sameMeasure, period: sameDuration,
    text: (before, after) => before === after || (before === undefined || after === undefined) &&
      (a.amount?.value !== undefined && b.amount?.value !== undefined)
  }));
}

function sameSafety(left: CanonicalSafety | undefined, right: CanonicalSafety | undefined): boolean {
  return !firstDifference(left ?? {}, right ?? {}, "", {
    maximaDeclared: (a, b) => Boolean(a) === Boolean(b),
    requiresReview: (a, b) => Boolean(a) === Boolean(b), limits: ordered(sameLimit)
  });
}

function sameBoundary(left: CanonicalBoundary | undefined, right: CanonicalBoundary | undefined): boolean {
  return equivalent(left, right, (a, b) => !firstDifference(a, b, "", {
    provenance: false, displacement: sameDuration, displacementRange: sameDurationRange,
    contextCode: sameConcept,
    description: (before, after) => before === after || (a.anchor !== "unresolved" && a.anchor !== "coded-event")
  }));
}

function sameCondition(left: MedicationCondition | undefined, right: MedicationCondition | undefined): boolean {
  return equivalent(left, right, (a, b) => {
    switch (a.kind) {
      case "measurement": return b.kind === a.kind && a.name === b.name && a.operation === b.operation &&
        sameMeasure({ value: a.value, unit: a.unit }, { value: b.value, unit: b.unit });
      case "state": {
        if (b.kind !== a.kind || b.expected !== a.expected) return false;
        return a.finding || b.finding
          ? equivalent(a.finding, b.finding, (first, second) => codedIdentity(first) === codedIdentity(second))
          : a.name === b.name;
      }
      case "not": return b.kind === a.kind && sameCondition(a.condition, b.condition);
      case "all":
      case "any": return b.kind === a.kind && ordered(sameCondition)(a.conditions, b.conditions);
      case "text": return b.kind === a.kind && a.text === b.text;
    }
  });
}

function sameCycleDays(left: CanonicalAdministration["cycleDays"], right: CanonicalAdministration["cycleDays"]): boolean {
  return equivalent(left, right, (a, b) => {
    const domain = a.cycleConcept, other = b.cycleConcept;
    if (!domain?.system || !domain.code || !other?.system || !other.code) return equalStructuredValues(a, b);
    const matchingDayOne = equivalent(a.dayOneEvent, b.dayOneEvent, (first, second) =>
      first.system === second.system && first.code === second.code && first.version === second.version &&
      (Boolean(first.system && first.code) || equalStructuredValues(first, second)));
    return domain.system === other.system && domain.code === other.code && domain.version === other.version &&
      sameSet(a.days, b.days) && a.periodDays === b.periodDays && a.cycles === b.cycles && a.anchor === b.anchor &&
      a.startDay === b.startDay && a.maxTreatmentDays === b.maxTreatmentDays && a.reason === b.reason &&
      matchingDayOne && (Boolean(a.dayOneEvent?.system && a.dayOneEvent?.code) || a.dayOneSourceText === b.dayOneSourceText);
  });
}

function methodImpliedByRoute(administration: CanonicalAdministration): boolean {
  const method = administration.method;
  const action = resolveMedicationInstructionActionForMethod({ text: method?.text, coding: method?.coding?.[0] });
  const route = routeCodeFromCodings(administration.route?.coding);
  // These conventional methods already follow from the corresponding route.
  return action?.code === "take" && route === RouteCode["Oral route"] ||
    action?.code === "instill" && (route === RouteCode["Ophthalmic route"] || route === RouteCode["Otic route"]);
}

function sameMethod(left: CanonicalAdministration, right: CanonicalAdministration): boolean {
  const a = left.method, b = right.method;
  if (!a || !b) return !a && !b || (a ? methodImpliedByRoute(left) : methodImpliedByRoute(right));
  if (!sameConcept(a, b)) return false;
  if (!a.text || !b.text || a.text === b.text) return true;
  const method = resolveMedicationInstructionActionForMethod({ text: a.text, coding: a.coding?.[0] });
  return method !== undefined &&
    method.code === resolveMedicationInstructionActionForMethod({ text: b.text, coding: b.coding?.[0] })?.code;
}

function sameTimingCode(left: CanonicalTiming, right: CanonicalTiming): boolean {
  if (sameConcept(left.code, right.code)) return true;
  const code = left.code ?? right.code;
  const repeat = left.recurrence;
  if (left.code && right.code || !repeat || code?.coding?.length !== 1) return false;
  const entry = code.coding[0];
  if (entry.system !== "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" || !entry.code ||
      (code.text && code.text !== entry.code)) return false;
  const daily = TIMING_CODE_DAILY_FREQUENCIES[entry.code], hours = TIMING_CODE_HOURLY_PERIODS[entry.code];
  return repeat.frequencyMax === undefined && repeat.periodMax === undefined && (
    Boolean(daily && matchesDailyCodeCadence(daily, { ...repeat, frequency: repeat.frequency ?? 1 })) ||
    Boolean(hours && repeat.periodUnit === FhirPeriodUnit.Hour && repeat.period === hours && (repeat.frequency ?? 1) === 1)
  );
}

function recurrenceDifference(left: CanonicalRecurrence, right: CanonicalRecurrence, path: string): DosageDifference | undefined {
  return firstDifference(left, right, path, {
    provenance: false,
    frequency: (a, b) => a === b || (a ?? 1) === (b ?? 1) &&
      left.period !== undefined && right.period !== undefined,
    frequencyWithinDay: (a, b) => Boolean(a) === Boolean(b),
    sharedCount: (a, b) => equivalent(a, b, (x, y) => x.count === y.count && x.countMax === y.countMax),
    courseLength: sameDuration, courseLengthRange: sameDurationRange, occurrenceDurationRange: sameDurationRange,
    startOffset: sameDuration, endOffset: sameDuration,
    clocks: sameSet, anchors: sameSet, monthDays: sameSet, dayOfWeek: sameSet,
    activityTiming: ordered((a, b) => equivalent(a, b, (x, y) => x.relation === y.relation &&
      sameConcept({ text: x.activity.text, coding: x.activity.coding && [x.activity.coding] },
        { text: y.activity.text, coding: y.activity.coding && [y.activity.coding] }) &&
      x.offset === y.offset && x.offsetMin === y.offsetMin && x.offsetMax === y.offsetMax))
  });
}

function timingDifference(left: CanonicalTiming, right: CanonicalTiming, path: string): DosageDifference | undefined {
  return recurrenceDifference(left.recurrence ?? {}, right.recurrence ?? {}, `${path}.recurrence`) ??
    firstDifference(left, right, path, {
      provenance: false, recurrence: false, explicitEvents: sameSet, code: () => sameTimingCode(left, right)
    });
}

interface WordingAgreement {
  primaryLocale: string;
  otherLocale: string;
  pairedText: ReadonlySet<string>;
}

function wordingAgrees(
  left: string | undefined, right: string | undefined, path: string, wording: WordingAgreement,
  leftElement?: FhirCodeableConcept["_text"], rightElement?: FhirCodeableConcept["_text"]
): boolean {
  return left === right || Boolean(left && right && (wording.pairedText.has(path) ||
    getPrimitiveTranslation(leftElement, wording.otherLocale) === right ||
    getPrimitiveTranslation(rightElement, wording.primaryLocale) === left));
}

function sameArgumentMeaning(left: AdviceArgument, right: AdviceArgument): boolean {
  return left.relation === right.relation && left.administrationTargetCount === right.administrationTargetCount &&
    left.conceptId === right.conceptId &&
    preservesAdviceCoding(left.coding, right.coding) && preservesAdviceCoding(right.coding, left.coding) &&
    equalStructuredValues(left.components, right.components) &&
    sameMeasure(left.quantity, right.quantity) && equalStructuredValues(left.quantity?.range, right.quantity?.range) &&
    (left.conceptId || left.coding?.code || left.quantity ? true : (left.normalized ?? left.text) === (right.normalized ?? right.text));
}

function sameFrame(left: AdviceFrame | undefined, right: AdviceFrame | undefined): boolean {
  return equivalent(left, right, (a, b) => a.predicate.lemma === b.predicate.lemma &&
    a.predicate.semanticClass === b.predicate.semanticClass && a.force === b.force &&
    (a.polarity ?? AdvicePolarity.Affirm) === (b.polarity ?? AdvicePolarity.Affirm) && a.modality === b.modality && a.relation === b.relation &&
    a.polaritySource === b.polaritySource &&
    preservesAdviceCoding(a.coding, b.coding) && preservesAdviceCoding(b.coding, a.coding) &&
    ordered<FhirCoding>((x, y) => preservesAdviceCoding(x, y) && preservesAdviceCoding(y, x))(a.predicate.codings, b.predicate.codings) &&
    equalStructuredValues(a.predicate.semanticComponents, b.predicate.semanticComponents) &&
    correspondingAdviceArguments(a.args, b.args, sameArgumentMeaning));
}

/** An exact stock warning may be expressed by more than one registered action form. */
function actionsCoveredByAdvice(actions: readonly AdviceFrame[], coding: FhirCoding | undefined): AdviceFrame[] {
  const system = codingSystemWithSnomedDefault(coding);
  if (!coding?.code || system === undefined) return [];
  const selected = composedCodedAdviceActions(actions, coding);
  if (!selected.length) return selected;
  const exact = adviceTemplateRepresentedActions(selected, coding);
  if (exact.length === selected.length) return exact;
  if (selected.length !== 1) return [];
  const template = buildAdditionalInstructionFramesFromCoding(
    system, coding.code, "", { start: 0, end: 0 });
  const [frame] = selected;
  if (template?.length !== 1 || frame.modality !== template[0].modality ||
      frame.relation !== template[0].relation || frame.predicate.semanticComponents?.length ||
      !correspondingAdviceArguments(template[0].args, frame.args, (a, b) =>
        Boolean(a.conceptId && a.conceptId === b.conceptId && !b.quantity && !b.relation &&
          !b.components?.length && !b.administrationTargetCount))) return [];
  return selected;
}

/** A stock coded warning may also appear as an action and as authored patient wording. */
function adviceEvidence(a: CanonicalAdministration) {
  const graph = a.syntax?.instructionGraph;
  const actions = graph?.actions ?? [];
  const represented = new Set<AdviceFrame>();
  if (!graph?.relations?.length) for (const instruction of a.additionalInstructions ?? []) {
    const coding = instruction.coding?.[0];
    for (const frame of actionsCoveredByAdvice(actions, coding)) represented.add(frame);
  }
  const extraRows = new Set<number>();
  for (let i = 0; i < (a.syntax?.additionalInstructions?.length ?? 0); i++) {
    const item = a.syntax!.additionalInstructions![i];
    if (!item.coding?.code && item.frames?.length && item.frames.every(frame =>
      [...represented].some(candidate => sameFrame(frame, candidate)))) extraRows.add(i);
  }
  const patient = [...represented].some(action => action.sourceText === a.patientInstruction)
    ? undefined : a.patientInstruction;
  return { actions: actions.filter(action => !represented.has(action)), extraRows, patient };
}

export function comparableAdviceIndices(a: CanonicalAdministration): number[] {
  const { extraRows } = adviceEvidence(a);
  const indices: number[] = [];
  for (let index = 0; index < (a.additionalInstructions?.length ?? 0); index++)
    if (!extraRows.has(index)) indices.push(index);
  return indices;
}

function prnReasons(a: CanonicalAdministration) {
  const reason = a.syntax?.prn;
  return reason?.reasons ?? (reason?.reason ? [reason.reason] : []);
}

function symptomTextCoding(text: string | undefined) {
  return text ? resolveSymptomDefinition(text)?.coding : undefined;
}

/** A broad finding code does not account for an independently authored qualifier. */
export function prnUsesStockWording(row: CanonicalConcept, registered = symptomTextCoding(row.text)): boolean {
  return Boolean(row.coding?.some(coding => coding.code && (!row.text?.trim() || registered?.code === coding.code &&
    codingSystemWithSnomedDefault(registered) === codingSystemWithSnomedDefault(coding))));
}

function prnDifference(left: CanonicalAdministration, right: CanonicalAdministration, path: string,
  wording: WordingAgreement): DosageDifference | undefined {
  const primary = prnReasons(left), other = prnReasons(right);
  if (primary.length !== other.length) return { path, primary, other, reason: "different-meaning" };
  const leftRows = left.provenance?.data.asNeededFor as FhirCodeableConcept[] | undefined;
  const rightRows = right.provenance?.data.asNeededFor as FhirCodeableConcept[] | undefined;
  for (let index = 0; index < primary.length; index++) {
    const a = primary[index], b = other[index], slot = `${path}[${index}]`;
    if (a.triggerPhase !== b.triggerPhase)
      return { path: `${slot}.triggerPhase`, primary: a.triggerPhase, other: b.triggerPhase, reason: "different-meaning" };
    const aRow = leftRows?.[index] ?? { text: a.text, coding: a.coding && [a.coding] };
    const bRow = rightRows?.[index] ?? { text: b.text, coding: b.coding && [b.coding] };
    if (!sameSet(identities(aRow), identities(bRow)) || !sameSpatial(a.spatialRelation, b.spatialRelation))
      return { path, primary, other, reason: "different-meaning" };
    if (a.text === b.text) continue;
    const aLabel = symptomTextCoding(a.text), bLabel = symptomTextCoding(b.text);
    const aStock = prnUsesStockWording(aRow, aLabel), bStock = prnUsesStockWording(bRow, bLabel);
    if (aLabel?.code && bLabel?.code && codedIdentity(aLabel) !== codedIdentity(bLabel))
      return { path: slot, primary: a.text, other: b.text, reason: "different-meaning" };
    if (aStock && bStock) continue;
    if (!a.text || !b.text || aStock !== bStock)
      return { path: slot, primary: a.text, other: b.text, reason: "different-meaning" };
    if (!wordingAgrees(a.text, b.text, slot, wording, aRow._text, bRow._text))
      return { path: slot, primary: a.text, other: b.text, reason: "unpaired-text" };
  }
  return undefined;
}

function adviceFrames(item: CanonicalAdditionalInstructionExpr | undefined, row: FhirCodeableConcept) {
  if (row.coding?.some(coding => coding.code)) {
    const supporting = actionsCoveredByAdvice(item?.frames ?? [], row.coding[0]);
    if (supporting.length === item?.frames?.length) return undefined;
  }
  return item?.frames;
}

export function adviceUsesStockWording(row: CanonicalConcept): boolean {
  const coding = row.coding?.[0];
  const system = codingSystemWithSnomedDefault(coding);
  const definition = coding?.code && system !== undefined && findAdditionalInstructionDefinitionByCoding(system, coding.code);
  if (!definition) return false;
  const text = row.text?.trim();
  if (isStockAdditionalInstructionWording(text, definition)) return true;
  const translations = definition.i18n;
  if (!translations) return false;
  for (const locale in translations) {
    if (translations[locale] === text) return true;
  }
  return false;
}

function sameInstructionCondition(left: CanonicalInstructionCondition, right: CanonicalInstructionCondition): boolean {
  if ("operator" in left || "operator" in right) {
    if (!("operator" in left) || !("operator" in right) || left.operator !== right.operator ||
        left.operands.length !== right.operands.length) return false;
    for (let index = 0; index < left.operands.length; index++)
      if (!sameInstructionCondition(left.operands[index], right.operands[index])) return false;
    return true;
  }
  return left.aspect === right.aspect && sameArgumentMeaning(left, right);
}

export function administrationDifference(
  left: CanonicalAdministration, right: CanonicalAdministration, path: string, wording: WordingAgreement
): DosageDifference | undefined {
  const difference = firstDifference(left, right, path, {
    kind: false, syntax: false, provenance: false, text: false, stageOrdinal: false,
    sourceMember: false, phasePredecessors: false, choice: false,
    schedule: false, additionalInstructions: false, patientInstruction: false,
    asNeeded: (a, b) => Boolean(a) === Boolean(b),
    choiceIssue: (a, b) => Boolean(a) === Boolean(b),
    phaseOriginIssue: (a, b) => Boolean(a) === Boolean(b),
    amounts: ordered(sameAmount), carrierVolume: sameMeasure, target: sameSite, route: sameConcept,
    method: () => sameMethod(left, right), siteSpatialRelation: sameSpatial,
    predicate: sameCondition, calendarPredicate: sameCondition, safety: sameSafety, limits: ordered(sameLimit),
    cycleDays: sameCycleDays,
    excludedDates: sameSet, excludedWeekdays: sameSet,
    phaseStart: sameBoundary, phaseEnd: sameBoundary, phaseOrigin: sameDuration,
    siteReference: (a, b) => equivalent(a, b, (x, y) => x.reference === y.reference && x.type === y.type &&
      equalStructuredValues(x.identifier, y.identifier) && (x.reference || x.identifier ? true : x.display === y.display)),
    anchoredLength: (a, b) => equivalent(a, b, (x, y) => sameDuration(x.quantity, y.quantity) && sameDurationRange(x.range, y.range))
  }) ?? timingDifference(left.schedule ?? {}, right.schedule ?? {}, `${path}.schedule`);
  if (difference) return difference;
  const restrictions = (a: CanonicalAdministration) => a.syntax?.site?.restrictions?.map(({ relation, predicate }) =>
    ({ relation, form: predicate.form, lemma: predicate.lemma, focus: predicate.focusText ?? predicate.text }));
  if (!equalStructuredValues(restrictions(left), restrictions(right)))
    return { path: `${path}.target.restrictions`, primary: restrictions(left), other: restrictions(right),
      reason: "different-meaning" };
  const prn = prnDifference(left, right, `${path}.asNeededFor`, wording);
  if (prn) return prn;

  const before = adviceEvidence(left), after = adviceEvidence(right);
  const leftGraph = left.syntax?.instructionGraph, rightGraph = right.syntax?.instructionGraph;
  if (!ordered(sameFrame)(before.actions, after.actions) ||
      !equivalent(leftGraph?.relations, rightGraph?.relations, (left, right) =>
        left.length === right.length && left.every((relation, index) => {
          const other = right[index];
          return relation.kind === other.kind && relation.fromActionIndex === other.fromActionIndex &&
            relation.toActionIndex === other.toActionIndex &&
            equivalent(relation.condition, other.condition, sameInstructionCondition) &&
            equivalent(relation.conditionTiming, other.conditionTiming, sameArgumentMeaning);
        })))
    return { path: `${path}.instructionGraph`, primary: leftGraph, other: rightGraph, reason: "different-meaning" };

  const patientPath = `${path}.patientInstruction`;
  if (!wordingAgrees(before.patient, after.patient, patientPath, wording,
    left.provenance?.data._patientInstruction as FhirCodeableConcept["_text"],
    right.provenance?.data._patientInstruction as FhirCodeableConcept["_text"]))
    return { path: patientPath, primary: before.patient, other: after.patient,
      reason: before.patient && after.patient ? "unpaired-text" : "different-meaning" };

  const beforeRows = (left.additionalInstructions ?? []).map((row, index) => ({ row: row as FhirCodeableConcept, index }))
    .filter(item => !before.extraRows.has(item.index));
  const afterRows = (right.additionalInstructions ?? []).map((row, index) => ({ row: row as FhirCodeableConcept, index }))
    .filter(item => !after.extraRows.has(item.index));
  const rowsPath = `${path}.additionalInstructions`;
  if (beforeRows.length !== afterRows.length)
    return { path: rowsPath, primary: beforeRows.map(item => item.row), other: afterRows.map(item => item.row), reason: "different-meaning" };
  for (let i = 0; i < beforeRows.length; i++) {
    const { row: a, index } = beforeRows[i], { row: b, index: otherIndex } = afterRows[i];
    const rowPath = `${rowsPath}[${index}]`;
    if (!sameSet(identities(a), identities(b)) || !ordered(sameFrame)(
      adviceFrames(left.syntax?.additionalInstructions?.[index], a),
      adviceFrames(right.syntax?.additionalInstructions?.[otherIndex], b)))
      return { path: rowPath, primary: a, other: b, reason: "different-meaning" };
    if (adviceUsesStockWording(a) && adviceUsesStockWording(b)) continue;
    if (!wordingAgrees(a.text, b.text, rowPath, wording, a._text, b._text))
      return { path: rowPath, primary: a.text, other: b.text, reason: "unpaired-text" };
  }
  return undefined;
}

export function stageDifference(left: CanonicalStage, right: CanonicalStage, path: string): DosageDifference | undefined {
  return firstDifference(left, right, path, {
    administrations: false, provenance: false, start: sameBoundary, end: sameBoundary, safety: sameSafety,
    count: (a, b) => (a ?? 1) === (b ?? 1)
  });
}

export function courseDifference(left: CanonicalCourse, right: CanonicalCourse): DosageDifference | undefined {
  return firstDifference(left, right, "", {
    instruction: false, kind: false, stages: false, provenance: false, trackCycles: false,
    safety: sameSafety, cycleInterval: sameDuration
  });
}

export function memberSiteIdentity(a: CanonicalAdministration): string | undefined {
  const codes = identities(a.target);
  return codes.length ? codes.sort().join(",") : undefined;
}

/** Independent members can also be fixed to different authored clocks or calendar anchors. */
export function memberTimingIdentity(a: CanonicalAdministration): string | undefined {
  const repeat = a.schedule?.recurrence;
  const fields = [a.schedule?.explicitEvents, repeat?.clocks, repeat?.anchors, repeat?.dayOfWeek, repeat?.monthDays];
  if (fields.every(field => !field?.length)) return undefined;
  return fields.map(field => field?.slice().sort().join(",") ?? "").join("|");
}

export { sameDuration };
