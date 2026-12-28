import {
  courseToR6, importCanonicalCourse, R5_SOURCE_ONLY_MAXIMUM_URL, R6_DRAFT_STEPS_SOURCE_URL,
  R6_SINGLE_STEP_SAFETY_SOURCE_URL
} from "./adapters/canonical-course";
import { normalizeEmittedSemanticMarkers, projectNativeR5Course } from "./adapters/r5-course";
import {
  agreeCanonicalCourses, adviceUsesStockWording, comparableAdviceIndices, prnUsesStockWording
} from "./canonical/dosage-agreement";
import type { DosageDifference, DosageMemberPair } from "./canonical/dosage-agreement";
import type { CanonicalAdministration, CanonicalCourse } from "./canonical/course";
import {
  DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, DOSAGE_RECONCILIATION_SOURCE_URL, DOSAGE_RENDERED_INSTRUCTION_R5_URL,
  DOSAGE_RETAINED_R5_SEQUENCE_URL
} from "./dosage-course";
import {
  INFUSION_CARRIER_MATERIAL_EXTENSION_URL, INFUSION_CARRIER_VOLUME_EXTENSION_URL
} from "./fhir";
import {
  FHIR_LANGUAGE_EXTENSION_URL, FHIR_TRANSLATION_EXTENSION_URL, getPrimitiveLanguage,
  getTranslationParts, primitiveWordingFor, visitIncomingTranslations, withPrimitiveLanguage, withPrimitiveTranslation
} from "./fhir-translations";
import { parseInstructionGraphExtension, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "./instruction-graph-fhir";
import { instructionSourceRange, opaqueWording } from "./instruction-graph";
import { normalizeLocaleTag } from "./localization";
import { equalStructuredValues } from "./stable-structure";
import type { IdenticalWording, PrimitiveWording as Wording } from "./fhir-translations";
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
  reason: DosageDifference["reason"];
}

export type CombineMultilingualDosagesResult =
  | { ok: true; primaryLocale: string; fhir: FhirDosage[]; fhirNext: FhirR6DosageInstruction }
  | { ok: false; conflicts: MultilingualDosageConflict[] };

interface Source {
  locale: string;
  course: CanonicalCourse;
  parsed: boolean;
}

const sourceOwnedExtensions = new Set([
  DOSAGE_RENDERED_INSTRUCTION_R5_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL,
  DOSAGE_RETAINED_R5_SEQUENCE_URL, DOSAGE_RECONCILIATION_SOURCE_URL, R5_SOURCE_ONLY_MAXIMUM_URL,
  R6_DRAFT_STEPS_SOURCE_URL, R6_SINGLE_STEP_SAFETY_SOURCE_URL, INFUSION_CARRIER_MATERIAL_EXTENSION_URL,
  INFUSION_CARRIER_VOLUME_EXTENSION_URL
]);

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

/** A row's string wording can supply a course's markdown header. Keep its
 * annotations with the translated primitive when changing that context. */
function markdownTranslation(annotation: FhirR6Extension): FhirR6Extension {
  if (annotation.url !== FHIR_TRANSLATION_EXTENSION_URL) return annotation;
  let changed = false;
  const extension = annotation.extension?.map(child => {
    if (child.url !== "content" || child.valueString === undefined) return child;
    changed = true;
    const { valueString, _valueString, ...metadata } = child;
    return { ...metadata, valueMarkdown: valueString,
      ...(_valueString !== undefined ? { _valueMarkdown: _valueString } : {}) };
  });
  return changed ? { ...annotation, extension } : annotation;
}

function composeWording(
  primary: Wording, other: Wording, path: string, conflicts: MultilingualDosageConflict[],
  primaryLocale: string, otherLocale: string, type: "string" | "markdown" = "string", identical: IdenticalWording = "skip"
): Wording {
  const original = primary.value === undefined ? other : primary;
  const incoming = original === primary ? other : primary;
  const originalTag = normalizeLocaleTag(getPrimitiveLanguage(original.element)) ?? original.locale;
  const base = original.element;
  let element = base;
  if (type === "markdown" && base?.extension) {
    const extension = base.extension.map(markdownTranslation);
    if (extension.some((annotation, index) => annotation !== base.extension![index]))
      element = { ...base, extension };
  }
  const id = base?.id ?? incoming.element?.id;
  const extension = addExtensions(element?.extension, incoming.element?.extension, textExtensions);
  if (extension !== element?.extension || id !== element?.id)
    element = { ...element, ...(id !== undefined ? { id } : {}), ...(extension ? { extension } : {}) };
  visitIncomingTranslations(original, incoming, identical, (locale, value, previous, conflict, annotation) => {
    if (conflict) {
      conflicts.push({ primaryLocale, locale: otherLocale, path: `${path}[${locale}]`,
        primary: previous, other: value, reason: "different-translation" });
    } else if (previous === undefined) {
      element = annotation ? { ...element, extension: [...(element?.extension ?? []),
        type === "markdown" ? markdownTranslation(annotation) : annotation] } :
        withPrimitiveTranslation(element, locale, value, type);
    } else if (annotation?.id !== undefined) {
      // The retained translation owns its ID; a matching annotation can fill
      // an absent ID without adding a duplicate or replacing a primary ID.
      const index = element?.extension?.findIndex(item => item.url === FHIR_TRANSLATION_EXTENSION_URL &&
        getTranslationParts(item).locale === locale && item.id === undefined) ?? -1;
      if (index >= 0) {
        const extension = element!.extension!.slice();
        extension[index] = { ...extension[index], id: annotation.id };
        element = { ...element, extension };
      }
    }
  });
  if (originalTag && original.value && (original !== primary ||
      element?.extension?.some(item => item.url === FHIR_TRANSLATION_EXTENSION_URL)))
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

/** Attach the wording of fragments the clinical agreement matched, keeping
 * the original text and offsets. Only a pair matched by its confirmed path can certify
 * identical text as its own translation; a translated course header never does. */
function mergeOpaqueWording(left: CanonicalAdministration, pair: DosageMemberPair, before: Source, after: Source,
  conflicts: MultilingualDosageConflict[], extensions: FhirR6Extension[] | undefined) {
  const graph = left.syntax?.instructionGraph, spans = graph?.opaqueSpans;
  if (!spans?.length) return extensions;
  const other = pair.right.syntax?.instructionGraph;
  const slot = pair.path + ".instructionGraph.opaqueSpans";
  const wordings = spans.map(span => opaqueWording(graph!, span, before.locale));
  for (const [i, j, confirmed] of pair.opaque) {
    wordings[i] = composeWording(wordings[i], opaqueWording(other!, other!.opaqueSpans![j], after.locale),
      slot + "[" + i + "]", conflicts, before.locale, after.locale, "string", confirmed ? "add" : "skip");
  }
  if (conflicts.length) return extensions;
  let matched = 0;
  const result = extensions?.map(graph => {
    if (graph.url !== MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL) return graph;
    return { ...graph, extension: graph.extension?.map(field => {
      if (field.url !== "opaque") return field;
      const parts = field.extension;
      // Spans are read in stored order, so entries for the same source range stay distinct.
      const span = spans[matched];
      if (!span || span.start !== parts?.find(x => x.url === "start")?.valueInteger ||
        span.end !== parts?.find(x => x.url === "end")?.valueInteger ||
        span.text !== parts?.find(x => x.url === "text")?.valueString) return field;
      const { element } = wordings[matched++];
      return { ...field, extension: parts?.map(x => x.url === "text" && x.valueString === span.text
        ? { ...x, ...(element ? { _valueString: element } : {}) } : x) };
    }) };
  });
  if (matched !== spans.length) conflicts.push({ primaryLocale: before.locale, locale: after.locale,
    path: slot, primary: spans.length, other: matched, reason: "input" });
  return result;
}

/** Once every translation is in place, each input must still read as authored in its own language. */
function checkMergedOpaqueWording(course: CanonicalCourse, primary: Source, source: Source,
  pairs: readonly DosageMemberPair[], conflicts: MultilingualDosageConflict[]) {
  let index = 0;
  for (const stage of course.stages) for (const member of stage.administrations) {
    const { right, path, opaque } = pairs[index++];
    for (const [i, j] of opaque) {
      const graph = member.syntax!.instructionGraph!, incoming = right.syntax!.instructionGraph!;
      const { value, locale } = opaqueWording(incoming, incoming.opaqueSpans![j], source.locale);
      const shown = locale && primitiveWordingFor(opaqueWording(graph, graph.opaqueSpans![i], primary.locale), locale);
      if (shown && shown.trim() !== value!.trim())
        conflicts.push({ primaryLocale: primary.locale, locale: source.locale, reason: "different-translation",
          path: `${path}.instructionGraph.opaqueSpans[${i}][${locale}]`, primary: shown, other: value });
    }
  }
}

/** A label prints a complete advice row instead of the fragment that fills it. Each input agreed
 * with the primary alone, so two inputs can still supply different translations of that wording. */
function checkMergedAdvice(member: CanonicalAdministration, path: string, before: Source, after: Source,
  conflicts: MultilingualDosageConflict[]) {
  const graph = member.syntax?.instructionGraph, spans = graph?.opaqueSpans;
  if (!spans?.length) return;
  for (const concept of member.additionalInstructions ?? []) {
    const row = concept as FhirR6CodeableConcept, range = instructionSourceRange(graph!, row.text);
    const index = range ? spans.findIndex(span => span.start === range.start && span.end === range.end) : -1;
    if (index < 0) continue;
    visitIncomingTranslations(opaqueWording(graph!, spans[index], before.locale),
      { value: row.text, element: row._text, locale: before.locale }, "skip", (locale, value, previous, conflict) => {
        if (conflict) conflicts.push({ primaryLocale: before.locale, locale: after.locale, reason: "different-translation",
          path: `${path}.instructionGraph.opaqueSpans[${index}][${locale}]`, primary: previous, other: value });
      });
  }
}

function mergeMember(left: CanonicalAdministration, pair: DosageMemberPair,
  before: Source, after: Source, conflicts: MultilingualDosageConflict[]): CanonicalAdministration {
  const { left: original, right, path } = pair;
  const raw = left.provenance?.data as FhirR6Dosage | undefined;
  const other = right.provenance?.data as FhirR6Dosage | undefined;
  const base = addExtensions(raw?.extension, other?.extension, sourceOwnedExtensions);
  const extension = mergeOpaqueWording(left, pair, before, after, conflicts, base);
  // Only wording changed. Preserve inferred round ownership absent from the wire graph.
  const graph = left.syntax?.instructionGraph;
  const syntax = extension !== base && graph && left.syntax ? { ...left.syntax,
    instructionGraph: { ...graph, opaqueSpans: parseInstructionGraphExtension(extension)?.opaqueSpans } } : left.syntax;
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
  const merged = { ...left, syntax, text: text.value, patientInstruction: patient.value, additionalInstructions,
    amounts, schedule, route: mergeAnnotations(left.route, right.route), target: mergeAnnotations(left.target, right.target),
    method: mergeAnnotations(left.method, right.method) ?? right.method,
    provenance: { ...left.provenance, format: left.provenance?.format ?? "r6", data } };
  checkMergedAdvice(merged, path, before, after, conflicts);
  return merged;
}

function combinePair(before: Source, after: Source, current: CanonicalCourse, pairs: readonly DosageMemberPair[],
  conflicts: MultilingualDosageConflict[]): CanonicalCourse {
  const left = before.course, right = after.course;
  const stages = [];
  let pairIndex = 0;
  for (let i = 0; i < left.stages.length; i++) {
    const step = current.stages[i], administrations = [];
    for (let j = 0; j < left.stages[i].administrations.length; j++) {
      const pair = pairs[pairIndex++];
      administrations.push(mergeMember(step.administrations[j], pair, before, after, conflicts));
    }
    stages.push({ ...step, administrations, provenance: mergeAnnotations(step.provenance ?? {}, right.stages[i].provenance) });
  }
  const header = (source: Source, clinicalCourse: CanonicalCourse): Wording => {
    const only = clinicalCourse.stages.length === 1 && clinicalCourse.stages[0].administrations.length === 1
      ? clinicalCourse.stages[0].administrations[0] : undefined;
    const value = clinicalCourse.instruction ?? only?.text;
    const headerElement = clinicalCourse.provenance?.data._renderedInstruction;
    // A fresh single R5 row supplies its text as the imported course header,
    // while the text companion remains on that same administration.
    const rowElement = clinicalCourse.instruction === undefined ||
      clinicalCourse.provenance?.format === "r5" && value === only?.text
      ? only?.provenance?.data._text : undefined;
    return { value, locale: source.locale,
      element: (headerElement ?? rowElement) as FhirR6PrimitiveElement | undefined };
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
 * supplied opaque advice, PRN or unparsed wording at explicitly aligned native positions.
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
  const agreed: Array<[source: Source, pairs: readonly DosageMemberPair[]]> = [];
  let course = primary.course;
  for (const source of sources) {
    if (source === primary) continue;
    const { pairs, difference } = agreeCanonicalCourses(primary.course, source.course,
      { primaryLocale: primary.locale, otherLocale: source.locale, pairedText });
    if (difference) {
      conflicts.push({ ...difference, primaryLocale: primary.locale, locale: source.locale });
      continue;
    }
    course = combinePair(primary, source, course, pairs, conflicts);
    agreed.push([source, pairs]);
  }
  if (!conflicts.length)
    for (const [source, pairs] of agreed) checkMergedOpaqueWording(course, primary, source, pairs, conflicts);
  if (conflicts.length) return { ok: false, conflicts };
  const rows = projectNativeR5Course(course, undefined, false, false, true, true).strictDosages!;
  return { ok: true, primaryLocale, fhir: normalizeEmittedSemanticMarkers(rows), fhirNext: courseToR6(course) };
}
