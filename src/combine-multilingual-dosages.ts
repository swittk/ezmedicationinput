import {
  courseToR6, importCanonicalCourse, R5_SOURCE_ONLY_MAXIMUM_URL, R6_DRAFT_STEPS_SOURCE_URL,
  R6_SCOPED_SAFETY_MODIFIER_URL, R6_SINGLE_STEP_SAFETY_SOURCE_URL
} from "./adapters/canonical-course";
import { normalizeEmittedSemanticMarkers, projectNativeR5Course } from "./adapters/r5-course";
import {
  administrationDifference, adviceUsesStockWording, comparableAdviceIndices, courseDifference,
  memberSiteIdentity, memberTimingIdentity, prnUsesStockWording, sameDuration, stageDifference
} from "./canonical/dosage-agreement";
import type { DosageDifference } from "./canonical/dosage-agreement";
import { administrationHasAmountFacts } from "./canonical/course";
import type { CanonicalAdministration, CanonicalCourse } from "./canonical/course";
import {
  COURSE_CYCLE_COUNT_EXTENSION_URL, COURSE_TRACK_CYCLE_EXTENSION_URL, DOSAGE_ALTERNATIVE_CHOICE_URL,
  DOSAGE_CONDITION_R5_URL, DOSAGE_DETAILS_R5_URL, DOSAGE_EXCLUDED_DATES_R5_URL,
  DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, DOSAGE_RECONCILIATION_SOURCE_URL, DOSAGE_RENDERED_INSTRUCTION_R5_URL,
  DOSAGE_RETAINED_R5_SEQUENCE_URL, getDosageCondition,
  PARALLEL_COMPONENT_PHASE_ORIGIN_URL
} from "./dosage-course";
import {
  ADMINISTRATION_OFFSET_EXTENSION_URL, ANCHORED_COURSE_DURATION_EXTENSION_URL, CYCLE_DAY_ELIGIBILITY_EXTENSION_URL,
  INFUSION_CARRIER_MATERIAL_EXTENSION_URL, INFUSION_CARRIER_VOLUME_EXTENSION_URL
} from "./fhir";
import {
  FHIR_LANGUAGE_EXTENSION_URL, FHIR_TRANSLATION_EXTENSION_URL, getPrimitiveLanguage, getPrimitiveTranslations,
  getTranslationParts, withPrimitiveLanguage, withPrimitiveTranslation
} from "./fhir-translations";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "./instruction-graph-fhir";
import { normalizeLocaleTag } from "./localization";
import { equalStructuredValues } from "./stable-structure";
import type {
  FhirDosage, FhirR6CodeableConcept, FhirR6Dosage, FhirR6DosageInstruction, FhirR6DosageInstructionInput,
  FhirR6Extension, FhirR6PrimitiveElement, ParseBatchResult
} from "./types";

export type MultilingualDosageInput = FhirDosage | readonly FhirDosage[] | FhirR6DosageInstructionInput | ParseBatchResult;

export interface CombineMultilingualDosagesOptions {
  /** Locale key whose authored clinical quantities and wording are retained as the originals. Defaults to the first key. */
  primaryLocale?: string;
  /** Zero-based canonical paths of clinician-paired free text, e.g. "stages[0].administrations[0].additionalInstructions[0]". */
  pairedText?: readonly string[];
}

export interface MultilingualDosageConflict {
  primaryLocale: string;
  locale: string;
  path: string;
  primary: unknown;
  other: unknown;
  reason: DosageDifference["reason"] | "input" | "different-translation" | "uncompared-modifier";
}

export type CombineMultilingualDosagesResult =
  | { ok: true; primaryLocale: string; fhir: FhirDosage[]; fhirNext: FhirR6DosageInstruction }
  | { ok: false; conflicts: MultilingualDosageConflict[] };

interface Source {
  locale: string;
  course: CanonicalCourse;
  parsed: boolean;
}

interface MemberPair {
  left: CanonicalAdministration;
  right: CanonicalAdministration;
  path: string;
}

const comparedModifiers = new Set([
  COURSE_CYCLE_COUNT_EXTENSION_URL, COURSE_TRACK_CYCLE_EXTENSION_URL, DOSAGE_ALTERNATIVE_CHOICE_URL,
  DOSAGE_CONDITION_R5_URL, DOSAGE_DETAILS_R5_URL, DOSAGE_EXCLUDED_DATES_R5_URL, PARALLEL_COMPONENT_PHASE_ORIGIN_URL,
  ADMINISTRATION_OFFSET_EXTENSION_URL, ANCHORED_COURSE_DURATION_EXTENSION_URL,
  CYCLE_DAY_ELIGIBILITY_EXTENSION_URL, R6_SCOPED_SAFETY_MODIFIER_URL
]);
const sourceOwnedExtensions = new Set([
  DOSAGE_RENDERED_INSTRUCTION_R5_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL,
  DOSAGE_RETAINED_R5_SEQUENCE_URL, DOSAGE_RECONCILIATION_SOURCE_URL, R5_SOURCE_ONLY_MAXIMUM_URL,
  R6_DRAFT_STEPS_SOURCE_URL, R6_SINGLE_STEP_SAFETY_SOURCE_URL, INFUSION_CARRIER_MATERIAL_EXTENSION_URL,
  INFUSION_CARRIER_VOLUME_EXTENSION_URL
]);

type WireMetadata = Pick<FhirR6Dosage, "extension" | "modifierExtension">;
function opaqueModifiers(owner: WireMetadata | undefined): FhirR6Extension[] | undefined {
  return owner?.modifierExtension?.filter(entry => !comparedModifiers.has(entry.url));
}

function compareModifiers(
  left: WireMetadata | undefined, right: WireMetadata | undefined, path: string
): Omit<MultilingualDosageConflict, "locale" | "primaryLocale"> | undefined {
  const primary = opaqueModifiers(left) ?? [], other = opaqueModifiers(right) ?? [];
  if (!equalStructuredValues(primary, other))
    return { path: path + "modifierExtension", primary, other, reason: "uncompared-modifier" };
  return undefined;
}

/** The native text fallback is a display value, not the identity of an unknown R6 condition choice. */
function unmodeledConditions(a: CanonicalAdministration) {
  const source = a.provenance?.retained?.condition ?? (a.provenance?.data as FhirR6Dosage | undefined)?.condition;
  return (source ?? []).filter(condition => {
    const native = getDosageCondition({ condition: [condition] });
    const details = condition.details;
    if (native?.kind === "text" || condition.modifierExtension?.length) return true;
    if (!details?.coding?.length) return false;
    return native?.kind !== "state" || details.coding.length !== 1 ||
      !equalStructuredValues(details.coding[0], native.finding) ||
      Object.keys(details).some(key => key !== "text" && key !== "coding");
  });
}

/** Keep concurrency order from the primary. Different sites give a stable member identity across independently supplied wire order. */
function alignMembers(left: CanonicalAdministration[], right: CanonicalAdministration[],
  identity: (member: CanonicalAdministration) => string | undefined
): CanonicalAdministration[] | undefined {
  if (left.length !== right.length) return undefined;
  if (left.length <= 1) return right;
  const bySite = new Map<string, CanonicalAdministration>();
  for (const member of right) {
    const key = identity(member);
    if (key === undefined || bySite.has(key)) return undefined;
    bySite.set(key, member);
  }
  const aligned: CanonicalAdministration[] = [];
  for (const member of left) {
    const key = identity(member);
    const corresponding = key === undefined ? undefined : bySite.get(key);
    if (!corresponding) return undefined;
    aligned.push(corresponding);
    bySite.delete(key!);
  }
  return aligned;
}

function bindIdentity<T>(forward: Map<T, T>, reverse: Set<T>, left: T, right: T): boolean {
  if (forward.has(left)) return forward.get(left) === right;
  if (reverse.has(right)) return false;
  forward.set(left, right);
  reverse.add(right);
  return true;
}

function sameBindings(
  pairs: readonly MemberPair[], before: CanonicalCourse, after: CanonicalCourse
): DosageDifference | undefined {
  const members = new Map<number, number>();
  const reverse = new Set<number>();
  const groups = new Map<string, string>();
  const reverseGroups = new Set<string>();
  const branches = new Map<string, { forward: Map<string, string>; reverse: Set<string> }>();
  const allowances = new Map<string, string>();
  const reverseAllowances = new Set<string>();
  for (const pair of pairs) {
    const a = pair.left.sourceMember, b = pair.right.sourceMember;
    if (a === undefined && b === undefined) continue;
    if (a === undefined || b === undefined || !bindIdentity(members, reverse, a, b))
      return { path: pair.path + ".sourceMember", primary: a, other: b, reason: "ambiguous-alignment" };
  }
  for (const pair of pairs) {
    const a = pair.left, b = pair.right;
    const primary = a.phasePredecessors?.map(member => members.get(member));
    if (!equalStructuredValues(primary, b.phasePredecessors))
      return { path: pair.path + ".phasePredecessors", primary: a.phasePredecessors,
        other: b.phasePredecessors, reason: "different-meaning" };
    const allowance = a.schedule?.recurrence?.sharedCount, otherAllowance = b.schedule?.recurrence?.sharedCount;
    if (allowance && otherAllowance && !bindIdentity(allowances, reverseAllowances, allowance.groupId, otherAllowance.groupId))
      return { path: pair.path + ".schedule.recurrence.sharedCount", primary: allowance, other: otherAllowance,
        reason: "different-meaning" };
    if (!a.choice && !b.choice) continue;
    const x = a.choice, y = b.choice;
    if (!x || !y || !bindIdentity(groups, reverseGroups, x.groupId, y.groupId))
      return { path: pair.path + ".choice", primary: x, other: y, reason: "different-meaning" };
    let group = branches.get(x.groupId);
    if (!group) branches.set(x.groupId, group = { forward: new Map(), reverse: new Set() });
    if (!bindIdentity(group.forward, group.reverse, x.branchId, y.branchId))
      return { path: pair.path + ".choice", primary: x, other: y, reason: "different-meaning" };
  }
  const tracks = before.trackCycles ?? [], other = after.trackCycles ?? [];
  const byMember = new Map(other.map(track => [track.members[0], track]));
  if (tracks.length !== other.length || tracks.some(track => {
    const ids = track.members.map(member => members.get(member));
    const target = byMember.get(ids[0]!);
    return !target || !equalStructuredValues(ids, target.members) || !sameDuration(track.interval, target.interval) ||
      track.count !== target.count || track.countUnresolved !== target.countUnresolved;
  })) return { path: "trackCycles", primary: tracks, other, reason: "different-meaning" };
  return undefined;
}

function addExtensions(
  base: FhirR6Extension[] | undefined, source: FhirR6Extension[] | undefined,
  skip: ReadonlySet<string>
): FhirR6Extension[] | undefined {
  let result = base;
  for (const extension of source ?? []) {
    if (skip.has(extension.url) || result?.some(item => item.url === extension.url && equalStructuredValues(item, extension))) continue;
    if (result === base) result = [...(base ?? [])];
    result!.push(extension);
  }
  return result;
}

function mergeAnnotations<T extends object>(primary: T | undefined, other: T | undefined): T | undefined {
  if (!primary || !other) return primary;
  const left = primary as FhirR6PrimitiveElement, right = other as FhirR6PrimitiveElement;
  const extension = addExtensions(left.extension, right.extension, sourceOwnedExtensions);
  const id = left.id ?? right.id;
  return extension === left.extension && id === left.id ? primary :
    { ...primary, ...(id !== undefined ? { id } : {}), ...(extension ? { extension } : {}) };
}

const textExtensions = new Set([FHIR_TRANSLATION_EXTENSION_URL, FHIR_LANGUAGE_EXTENSION_URL]);
interface Wording {
  value?: string;
  element?: FhirR6PrimitiveElement;
  locale?: string;
}

function composeWording(
  primary: Wording, other: Wording, path: string, conflicts: MultilingualDosageConflict[],
  primaryLocale: string, otherLocale: string, type: "string" | "markdown" = "string"
): Wording {
  const original = primary.value === undefined ? other : primary;
  const incoming = original === primary ? other : primary;
  const originalTag = normalizeLocaleTag(getPrimitiveLanguage(original.element)) ?? original.locale;
  const base = original.element;
  let element = base;
  const id = base?.id ?? incoming.element?.id;
  const extension = addExtensions(base?.extension, incoming.element?.extension, textExtensions);
  if (extension !== base?.extension || id !== base?.id)
    element = { ...base, ...(id !== undefined ? { id } : {}), ...(extension ? { extension } : {}) };
  const translations = getPrimitiveTranslations(element) ?? {};
  const addVariant = (locale: string, value: string, annotation?: FhirR6Extension) => {
    const previous = (locale === originalTag ? original.value : undefined) ?? translations[locale];
    if (previous !== undefined && previous.trim() !== value.trim()) {
      conflicts.push({ primaryLocale, locale: otherLocale, path: `${path}[${locale}]`,
        primary: previous, other: value, reason: "different-translation" });
    } else if (previous === undefined) {
      translations[locale] = value;
      element = annotation ? { ...element, extension: [...(element?.extension ?? []), annotation] } :
        withPrimitiveTranslation(element, locale, value, type);
    }
  };
  for (const annotation of incoming.element?.extension ?? []) {
    if (annotation.url !== FHIR_TRANSLATION_EXTENSION_URL) continue;
    const { locale, content } = getTranslationParts(annotation);
    if (locale && content) addVariant(locale, content, annotation);
  }
  if (incoming.value && incoming.locale && incoming.value !== original.value)
    addVariant(normalizeLocaleTag(getPrimitiveLanguage(incoming.element)) ?? incoming.locale, incoming.value);
  if (originalTag && original.value && element?.extension?.some(item => item.url === FHIR_TRANSLATION_EXTENSION_URL))
    element = withPrimitiveLanguage(element, originalTag);
  return { value: original.value, element };
}

function composeConceptWording(a: FhirR6CodeableConcept, b: FhirR6CodeableConcept, path: string,
  before: Source, after: Source, conflicts: MultilingualDosageConflict[], usesStockWording: (concept: FhirR6CodeableConcept) => boolean
): FhirR6CodeableConcept {
  const wording = composeWording({ value: a.text, element: a._text, locale: usesStockWording(a) ? undefined : before.locale },
    { value: b.text, element: b._text, locale: usesStockWording(b) ? undefined : after.locale },
    path, conflicts, before.locale, after.locale);
  return { ...mergeAnnotations(a, b), ...(wording.value !== undefined ? { text: wording.value } : {}),
    ...(wording.element ? { _text: wording.element } : {}) };
}

function mergeMember(original: CanonicalAdministration, left: CanonicalAdministration, right: CanonicalAdministration, path: string,
  before: Source, after: Source, conflicts: MultilingualDosageConflict[]): CanonicalAdministration {
  const raw = left.provenance?.data as FhirR6Dosage | undefined;
  const other = right.provenance?.data as FhirR6Dosage | undefined;
  const extension = addExtensions(raw?.extension, other?.extension, sourceOwnedExtensions);
  const text = composeWording({ value: left.text, element: raw?._text, locale: before.parsed ? undefined : before.locale },
    { value: right.text, element: other?._text, locale: after.parsed ? undefined : after.locale },
    path + ".text", conflicts, before.locale, after.locale);
  const patient = composeWording({ value: left.patientInstruction, element: raw?._patientInstruction,
    locale: before.locale },
    { value: original.patientInstruction !== undefined ? right.patientInstruction : undefined,
      element: other?._patientInstruction, locale: after.locale },
    path + ".patientInstruction", conflicts, before.locale, after.locale);
  const reasons = raw?.asNeededFor?.map((a, index) => {
    const b = other?.asNeededFor?.[index];
    return b ? composeConceptWording(a, b, `${path}.asNeededFor[${index}]`, before, after, conflicts, prnUsesStockWording) : a;
  });
  const data = { ...left.provenance?.data, ...(other?.id && !raw?.id ? { id: other.id } : {}),
    ...(extension ? { extension } : {}), ...(text.element ? { _text: text.element } : {}),
    ...(patient.element ? { _patientInstruction: patient.element } : {}), ...(reasons ? { asNeededFor: reasons } : {}) };
  const beforeRows = comparableAdviceIndices(original), afterRows = comparableAdviceIndices(right);
  const rowMap = new Map(beforeRows.map((index, position) => [index, afterRows[position]]));
  const additionalInstructions = left.additionalInstructions?.map((concept, index) => {
    const a = concept as FhirR6CodeableConcept;
    const otherIndex = rowMap.get(index);
    if (otherIndex === undefined) return a;
    const b = right.additionalInstructions![otherIndex] as FhirR6CodeableConcept;
    return composeConceptWording(a, b, `${path}.additionalInstructions[${index}]`, before, after, conflicts, adviceUsesStockWording);
  });
  const amounts = left.amounts?.map((amount, index) => {
    const provenance = mergeAnnotations(amount.provenance ?? {}, right.amounts?.[index].provenance);
    return provenance === amount.provenance ? amount : { ...amount, provenance };
  });
  const timing = left.schedule;
  const schedule = timing && { ...timing, provenance: mergeAnnotations(timing.provenance ?? {}, right.schedule?.provenance) };
  return { ...left, text: text.value, patientInstruction: patient.value, additionalInstructions,
    amounts, schedule, route: mergeAnnotations(left.route, right.route), target: mergeAnnotations(left.target, right.target),
    method: mergeAnnotations(left.method, right.method) ?? right.method,
    provenance: { ...left.provenance, format: left.provenance?.format ?? "r6", data } };
}

function combinePair(before: Source, after: Source, current: CanonicalCourse, pairedText: ReadonlySet<string>,
  conflicts: MultilingualDosageConflict[]): CanonicalCourse {
  const left = before.course, right = after.course;
  const report = (conflict: Omit<MultilingualDosageConflict, "primaryLocale" | "locale">) => {
    conflicts.push({ ...conflict, primaryLocale: before.locale, locale: after.locale });
    return current;
  };
  const headerConflict = courseDifference(left, right) ?? compareModifiers(left.provenance?.data, right.provenance?.data, "");
  if (headerConflict) return report(headerConflict);
  if (left.stages.length !== right.stages.length)
    return report({ path: "stages.length", primary: left.stages.length, other: right.stages.length, reason: "different-meaning" });

  const pairs: MemberPair[] = [];
  let hasTypedAdministration = false;
  const stages = [];
  const wording = { primaryLocale: before.locale, otherLocale: after.locale, pairedText };
  for (let i = 0; i < left.stages.length; i++) {
    const a = left.stages[i], b = right.stages[i], path = `stages[${i}]`;
    const difference = stageDifference(a, b, path) ?? compareModifiers(a.provenance, b.provenance, path + ".");
    if (difference) return report(difference);
    const aligned = alignMembers(a.administrations, b.administrations, memberSiteIdentity) ??
      alignMembers(a.administrations, b.administrations, member => {
        const timing = memberTimingIdentity(member);
        return timing && `${memberSiteIdentity(member) ?? ""}/${timing}`;
      });
    if (!aligned) {
      if (a.administrations.length !== b.administrations.length)
        return report({ path: path + ".administrations.length", primary: a.administrations.length,
          other: b.administrations.length, reason: "different-meaning" });
      const mismatch = a.administrations.map((member, index) => administrationDifference(member, b.administrations[index],
        `${path}.administrations[${index}]`, wording)).find(Boolean);
      if (mismatch) return report(mismatch);
      return report({ path: path + ".administrations", primary: a.administrations.map(memberSiteIdentity),
        other: b.administrations.map(memberSiteIdentity), reason: "ambiguous-alignment" });
    }
    const administrations = [];
    for (let j = 0; j < aligned.length; j++) {
      const first = a.administrations[j], translated = aligned[j], memberPath = `${path}.administrations[${j}]`;
      const conflict = administrationDifference(first, translated, memberPath, wording) ??
        compareModifiers(first.provenance?.data, translated.provenance?.data, memberPath + ".") ??
        compareModifiers(first.schedule?.provenance, translated.schedule?.provenance, memberPath + ".schedule.");
      if (conflict) return report(conflict);
      const primaryConditions = unmodeledConditions(first), otherConditions = unmodeledConditions(translated);
      if (!equalStructuredValues(primaryConditions, otherConditions))
        return report({ path: memberPath + ".condition", primary: primaryConditions, other: otherConditions,
          reason: "different-meaning" });
      hasTypedAdministration ||= Boolean(administrationHasAmountFacts(first) || first.schedule?.recurrence?.period !== undefined ||
        first.schedule?.recurrence?.clocks?.length || first.schedule?.recurrence?.anchors?.length || first.schedule?.explicitEvents?.length ||
        first.route?.coding?.length || first.method?.coding?.length || first.target?.coding?.length);
      pairs.push({ left: first, right: translated, path: memberPath });
      administrations.push(mergeMember(first, current.stages[i].administrations[j], translated, memberPath, before, after, conflicts));
    }
    const step = current.stages[i];
    stages.push({ ...step, administrations, provenance: mergeAnnotations(step.provenance ?? {}, b.provenance) });
  }
  if (!hasTypedAdministration)
    return report({ path: "stages", primary: left.instruction, other: right.instruction, reason: "ambiguous-alignment" });
  const dependency = sameBindings(pairs, left, right);
  if (dependency) return report(dependency);
  const header = (source: Source, clinicalCourse: CanonicalCourse): Wording => {
    const only = clinicalCourse.stages.length === 1 && clinicalCourse.stages[0].administrations.length === 1
      ? clinicalCourse.stages[0].administrations[0] : undefined;
    return { value: clinicalCourse.instruction ?? only?.text, locale: source.locale,
      element: (clinicalCourse.instruction !== undefined ? clinicalCourse.provenance?.data._renderedInstruction :
        only?.provenance?.data._text) as FhirR6PrimitiveElement | undefined };
  };
  const rendered = composeWording(header(before, current), header(after, right), "instruction",
    conflicts, before.locale, after.locale, "markdown");
  return { ...current, stages, instruction: rendered.value, provenance: {
    ...current.provenance, format: current.provenance?.format ?? "r6", data: {
      ...mergeAnnotations(current.provenance?.data ?? {}, right.provenance?.data),
      ...(rendered.element ? { _renderedInstruction: rendered.element } : {})
    }
  } };
}

/**
 * Compose independently supplied versions of one dosage course. Locale keys
 * associate the authored SIGs. Use pairedText to also associate independently
 * supplied opaque advice or PRN wording at explicitly aligned native positions.
 */
export function combineMultilingualDosages(
  inputs: Readonly<Record<string, MultilingualDosageInput>>,
  options?: CombineMultilingualDosagesOptions
): CombineMultilingualDosagesResult {
  const supplied = new Map<string, MultilingualDosageInput>();
  for (const key of Object.keys(inputs)) {
    const tag = normalizeLocaleTag(key);
    if (!tag || supplied.has(tag))
      return { ok: false, conflicts: [{ primaryLocale: options?.primaryLocale ?? "", locale: key, path: "locale",
        primary: tag, other: key, reason: "input" }] };
    supplied.set(tag, inputs[key]);
  }
  const primaryLocale = normalizeLocaleTag(options?.primaryLocale) ?? supplied.keys().next().value;
  if (!primaryLocale || !supplied.has(primaryLocale))
    return { ok: false, conflicts: [{ primaryLocale: primaryLocale ?? "", locale: primaryLocale ?? "",
      path: "primaryLocale", primary: options?.primaryLocale, other: [...supplied.keys()], reason: "input" }] };
  const sources: Source[] = [];
  for (const [locale, input] of supplied) {
    const parsed = "items" in input;
    const course = importCanonicalCourse(parsed ? input.fhirNext : input);
    sources.push({ course, locale, parsed });
  }
  const primary = sources.find(source => source.locale === primaryLocale)!;
  const pairedText = new Set(options?.pairedText);
  const conflicts: MultilingualDosageConflict[] = [];
  let course = primary.course;
  for (const source of sources) {
    if (source !== primary) course = combinePair(primary, source, course, pairedText, conflicts);
  }
  if (conflicts.length) return { ok: false, conflicts };
  const rows = projectNativeR5Course(course, undefined, false, false, true, true).strictDosages!;
  return { ok: true, primaryLocale, fhir: normalizeEmittedSemanticMarkers(rows), fhirNext: courseToR6(course) };
}
