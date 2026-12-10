/** Established EMA SPOR Quantity Operator representation for R5 quantities.
 *
 * R5 Dosage.doseAndRate.doseQuantity / rateQuantity use SimpleQuantity,
 * which has no comparator field. EMA's published comparator extension is
 * applicable to Element and preserves the qualifier without erasing the
 * numeric dose. General Quantity supports native comparators; SimpleQuantity
 * remains comparator-free in both R5 and R6.
 *
 * Sources:
 * EMA http://ema.europa.eu/fhir/extension/comparator
 * EMA http://spor.ema.europa.eu/v1/lists/100000000008
 * HL7 http://hl7.org/fhir/quantity-comparator
 */
/** Inactive retained wire data is shared by the version-boundary codecs.
 * Keep this identifier in the leaf codec so annotation conversion does not
 * initialize the course importer or clinical grammar. */
export const DOSAGE_RECONCILIATION_SOURCE_URL =
  "urn:ezmedicationinput:StructureDefinition:medication-course-reconciliation-source";
/** The same local R6-field carrier is valid on Dosage and nested Timing. */
export const DOSAGE_DETAILS_R5_URL =
  "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details";
export const TIMING_OFFSETS_BRIDGE_SHAPE = {
  startOffset: { value: "valueQuantity" },
  endOffset: { value: "valueQuantity" }
} as const;
const timingOffsetFields = Object.keys(TIMING_OFFSETS_BRIDGE_SHAPE) as Array<keyof typeof TIMING_OFFSETS_BRIDGE_SHAPE>;
import { equalStructuredValues } from "./stable-structure";
import type { FhirDosage, FhirExtension, FhirQuantity, FhirR6Quantity, FhirSimpleQuantity,
  FhirR6SimpleQuantity, FhirR6Dosage, FhirR6Period, FhirR6Range, FhirR6Timing, FhirR6TimingRepeat, FhirR6Coding, FhirR6CodeableConcept, FhirR6Reference, FhirR6Expression, FhirR6Extension, FhirPrimitiveElement, FhirR6PrimitiveElement } from "./types";

/** An authored range does not supply a single value for the FHIR
 * doseLimit choice. Carry its text alongside the corresponding empty
 * primitive, preserving the distinction between count and quantity. */
export function limitValueAsText(kind: "count" | "quantity") {
  const reason = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "as-text" }] };
  return kind === "count" ? { _valueInteger: reason } : { valueQuantity: { _value: reason } };
}

function declaredAsText(value: FhirPrimitiveElement | FhirR6PrimitiveElement | undefined) {
  return value?.extension?.some(item =>
    item.url === "http://hl7.org/fhir/StructureDefinition/data-absent-reason" && item.valueCode === "as-text");
}

/** Compact R5 rows need native limit rendering only for a retained text value. */
export function retainedTextLimit(field: FhirExtension) {
  return field.url === "safety" && field.extension?.some(limit => limit.url === "doseLimit" &&
    limit.extension?.some(part =>
      part.url === "valueInteger" && part.valueInteger === undefined && declaredAsText(part._valueInteger) ||
      part.url === "valueQuantity" && part.valueQuantity?.value === undefined && declaredAsText(part.valueQuantity?._value)));
}

export function textLimitKind(limit: import("./types").FhirR6DoseLimit) {
  if (!limit.text || limit.valueInteger !== undefined || limit.valueQuantity?.value !== undefined ||
      limit.valueQuantity?.unit || limit.valueQuantity?.code || limit.valueQuantity?.comparator) return;
  const empty = limit._valueInteger ?? limit.valueQuantity?._value;
  if (declaredAsText(empty)) return limit._valueInteger ? "count" as const : "quantity" as const;
}

export const EMA_QUANTITY_COMPARATOR_EXTENSION_URL =
  "http://ema.europa.eu/fhir/extension/comparator";
export const EMA_QUANTITY_OPERATOR_SYSTEM =
  "http://spor.ema.europa.eu/v1/lists/100000000008";
export const FHIR_QUANTITY_COMPARATOR_SYSTEM =
  "http://hl7.org/fhir/quantity-comparator";

const emaCodeByComparator = {
  "<": "100000000050",
  "<=": "100000000052",
  ">": "100000000051",
  ">=": "100000000053",
  "~": "100000000055",
  ad: "100000165006"
} as const satisfies Record<NonNullable<FhirR6Quantity["comparator"]>, string>;

// EMA exact equality is an active operator even without an HL7 comparator.
const EMA_EQUALITY_OPERATOR_CODE = "100000000049";

const comparatorByEmaCode: Record<string, NonNullable<FhirR6Quantity["comparator"]>> = {
  "100000000050": "<",
  "100000000052": "<=",
  "100000000051": ">",
  "100000000053": ">=",
  "100000000055": "~",
  "100000165006": "ad"
};

/** Published EMA Quantity Operator display labels (CodeSystem version 5.0.0).
 * When the clinician changes the code, a stale old display must not claim
 * that the new comparator is still approximate. */
const emaDisplayByComparator: Record<NonNullable<FhirR6Quantity["comparator"]>, string> = {
  "<": "less than",
  "<=": "less than or equal to",
  ">": "more than",
  ">=": "more than or equal to",
  "~": "approximately equal to",
  ad: "quantity sufficient"
};

const knownEmaDisplays = new Set<string>(["equal to"]);
for (const comparator of ["<", "<=", ">", ">=", "~", "ad"] as const)
  knownEmaDisplays.add(emaDisplayByComparator[comparator]);

/** Read the published EMA Coding without treating "average", "equivalent"
 * or "range" as invented HL7 comparator semantics. */
export function getEmaQuantityComparator(
  quantity: Pick<FhirR6Quantity, "extension"> | undefined
): FhirR6Quantity["comparator"] {
  let found: FhirR6Quantity["comparator"], equality = false;
  for (const ext of quantity?.extension ?? []) {
    if (ext.url !== EMA_QUANTITY_COMPARATOR_EXTENSION_URL ||
        ext.valueCoding?.system !== EMA_QUANTITY_OPERATOR_SYSTEM) continue;
    const code = ext.valueCoding.code;
    if (code === EMA_EQUALITY_OPERATOR_CODE) { equality = true; continue; }
    const comparator = code ? comparatorByEmaCode[code] : undefined;
    if (!comparator) continue;
    if (found && found !== comparator) return undefined;
    found = comparator;
  }
  return equality ? undefined : found;
}

/** Read the active qualifier. A clinician-edited native Quantity comparator
 * wins over retained EMA metadata; SimpleQuantity falls back to EMA Coding.
 * Use this for meaning/display, not the extension-only inspection API. */
export function getQuantityComparator(
  quantity: Pick<FhirR6Quantity, "comparator" | "extension"> | undefined
): FhirR6Quantity["comparator"] {
  return quantity?.comparator ?? getEmaQuantityComparator(quantity);
}

function exactGeneratedComparatorExtension(
  ext: FhirR6Extension, comparator: NonNullable<FhirR6Quantity["comparator"]>
): boolean {
  const coding = ext.valueCoding;
  return ext.url === EMA_QUANTITY_COMPARATOR_EXTENSION_URL &&
    coding?.system === EMA_QUANTITY_OPERATOR_SYSTEM &&
    coding.code === emaCodeByComparator[comparator] &&
    Object.keys(ext).length === 2 && Object.keys(coding).length === 2;
}

/** Translations describe a particular code, not an operator slot. Preserve
 * superseded labels under their original Coding, outside the active operator. */
export const QUANTITY_OPERATOR_SOURCE_URL =
  "urn:ezmedicationinput:StructureDefinition:quantity-operator-source";
function editedOperator(
  extension: FhirR6Extension,
  comparator: FhirR6Quantity["comparator"],
  sources: FhirR6Extension[]
): FhirR6Extension {
  const coding = extension.valueCoding!;
  const code = comparator ? emaCodeByComparator[comparator] : EMA_EQUALITY_OPERATOR_CODE;
  const display = comparator ? emaDisplayByComparator[comparator] : "equal to";
  const { _code, _display, i18n, ...current } = coding;
  if (coding.code !== code || coding.display !== undefined ||
      _code !== undefined || _display !== undefined || i18n !== undefined)
    sources.push({ url: QUANTITY_OPERATOR_SOURCE_URL, valueCoding: coding });
  return { ...extension, valueCoding: {
    ...current, code,
    ...(coding.display !== undefined ? { display } : {})
  } };
}

/** Preserve an unfamiliar field as explicit typed extension content, never an
 * opaque JSON string. Known FHIR fields use their declared datatype schemas;
 * this escape hatch only retains future/unrecognized native fields verbatim.
 * @param url The enclosing field name.
 * @param value The actual source value; no clinical interpretation is inferred.
 */
export function retainField(url: string, value: unknown): FhirExtension {
  if (typeof value === "string") return { url, valueString: value };
  if (typeof value === "boolean") return { url, valueBoolean: value };
  if (typeof value === "number") return { url, valueDecimal: value };
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : "object";
  const children: FhirExtension[] = [{ url: "kind", valueCode: kind }];
  if (Array.isArray(value)) {
    for (const item of value) children.push(retainField("item", item));
  } else if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const part = (value as Record<string, unknown>)[key];
      if (part !== undefined) children.push({ url: "field", extension: [
        { url: "name", valueString: key }, retainField("value", part)
      ] });
    }
  }
  return { url, extension: children };
}

/** Restore one retained name/value pair as a literal enumerable field. */
export function restoreRetainedField(result: Record<string, unknown>, child: FhirR6Extension): void {
  const name = child.extension?.find(part => part.url === "name")?.valueString;
  const value = child.extension?.find(part => part.url === "value");
  if (name !== undefined && value) Object.defineProperty(result, name, {
    value: readRetainedField(value), enumerable: true, writable: true, configurable: true
  });
}

/** Read retained fields without evaluating them or reparsing serialized text.
 * @param node One preserved field extension.
 */
export function readRetainedField(node: FhirR6Extension): unknown {
  if (node.valueString !== undefined) return node.valueString;
  if (node.valueBoolean !== undefined) return node.valueBoolean;
  if (node.valueDecimal !== undefined) return node.valueDecimal;
  const children = node.extension ?? [];
  const kind = children.find(child => child.url === "kind")?.valueCode;
  if (kind === "null") return null;
  if (kind === "array") return children.filter(child => child.url === "item").map(readRetainedField);
  const result: Record<string, unknown> = {};
  for (const child of children) {
    if (child.url !== "field") continue;
    restoreRetainedField(result, child);
  }
  return result;
}

/** R5 has no Extension.valueVirtualServiceDetail choice. Keep its literal
 * current-R6 payload in the existing typed retention representation. */
const R6_VIRTUAL_SERVICE_DETAIL_R5_URL =
  "urn:ezmedicationinput:StructureDefinition:r6-virtual-service-detail";
const R6_DOSAGE_VALUE_R5_URL =
  "urn:ezmedicationinput:StructureDefinition:r6-dosage-value";
const R5_DOSAGE_VALUE_R6_URL =
  "urn:ezmedicationinput:StructureDefinition:r5-dosage-value";

/** A nested dosage is opaque annotation content, never a second clinical
 * course. Retain it when its R6-specific fields cannot stay active in R5. */
function dosageNeedsR5Retention(dosage: FhirR6Dosage): boolean {
  if (dosage.condition !== undefined || dosage.safety !== undefined ||
      dosage.site?.concept !== undefined || dosage.site?.reference !== undefined) return true;
  if (quantityTimingForWire(dosage.timing, "r5") !== dosage.timing) return true;
  for (const field of ["_text", "_patientInstruction", "_asNeeded"] as const)
    if (quantityPrimitiveForWire(dosage[field], "r5") !== dosage[field]) return true;
  for (const field of ["route", "method"] as const)
    if (quantityConceptForWire(dosage[field], "r5") !== dosage[field]) return true;
  for (const field of ["additionalInstruction", "asNeededFor"] as const)
    for (const concept of dosage[field] ?? [])
      if (quantityConceptForWire(concept, "r5") !== concept) return true;
  for (const amount of dosage.doseAndRate ?? []) {
    if (quantityConceptForWire(amount.type, "r5") !== amount.type ||
        amount.doseExpression !== undefined || amount.rateExpression !== undefined ||
        simpleQuantityForR5(amount.doseQuantity) !== amount.doseQuantity ||
        quantityRangeForWire(amount.doseRange, "r5") !== amount.doseRange ||
        simpleQuantityForR5(amount.rateQuantity) !== amount.rateQuantity ||
        quantityRangeForWire(amount.rateRange, "r5") !== amount.rateRange) return true;
    if (amount.rateRatio && (
        quantityForR5(amount.rateRatio.numerator) !== amount.rateRatio.numerator ||
        simpleQuantityForR5(amount.rateRatio.denominator) !== amount.rateRatio.denominator ||
        amount.rateRatio.extension && quantityAnnotationExtensions(amount.rateRatio.extension, "r5") !== amount.rateRatio.extension)) return true;
    if (amount.extension && quantityAnnotationExtensions(amount.extension, "r5") !== amount.extension) return true;
  }
  for (const annotations of [dosage.extension, dosage.modifierExtension, dosage.site?.extension])
    if (annotations && quantityAnnotationExtensions(annotations, "r5") !== annotations) return true;
  return false;
}

/** The inverse boundary retains R5-only dosage fields by the same mechanism. */
function dosageNeedsR6Retention(dosage: FhirR6Dosage): boolean {
  const r5 = dosage as FhirDosage;
  return r5.sequence !== undefined || r5._sequence !== undefined ||
    r5.maxDosePerPeriod !== undefined || r5.maxDosePerAdministration !== undefined ||
    r5.maxDosePerLifetime !== undefined || r5.site?.coding !== undefined ||
    r5.site?.text !== undefined || r5.site?._text !== undefined;
}

/** Quantity/Duration, Ratio/Range/RatioRange, Period, Reference/CodeableReference, Identifier,
 * Expression, Coding/Concept and their declared primitive annotations share the operator bridge.
 * Other Extension value choices remain opaque. */
const codingPrimitiveFields = ["_system", "_version", "_code", "_display", "_userSelected"] as const;
const extensionPrimitiveFields = [
  "_valueCode", "_valueString", "_valueMarkdown", "_valueDecimal", "_valueDate", "_valueTime",
  "_valueInteger", "_valueBoolean", "_valueUri", "_valueUrl", "_valueCanonical", "_valueDateTime", "_valueInstant",
  "_valuePositiveInt", "_valueUnsignedInt", "_valueBase64Binary", "_valueId",
  "_valueInteger64", "_valueOid", "_valueUuid"
] as const;
export function quantityAnnotationExtensions(
  source: FhirR6Extension[], target: "r5"
): FhirExtension[];
export function quantityAnnotationExtensions(
  source: FhirR6Extension[], target: "r5" | "r6"
): FhirR6Extension[];
export function quantityAnnotationExtensions(
  source: FhirR6Extension[], target: "r5" | "r6"
): FhirR6Extension[] {
  let result: FhirR6Extension[] | undefined;
  for (let index = 0; index < source.length; index++) {
    const original = source[index];
    // Retired wire values remain literal source, not current annotations.
    if (original.url === DOSAGE_RECONCILIATION_SOURCE_URL) {
      result?.push(original);
      continue;
    }
    let item = original;
    if (target === "r5" && item.valueVirtualServiceDetail !== undefined) {
      const { valueVirtualServiceDetail, ...annotation } = item;
      item = { ...annotation, extension: [retainField(R6_VIRTUAL_SERVICE_DETAIL_R5_URL, valueVirtualServiceDetail)] };
    } else if (target === "r6" && item.extension?.length === 1 &&
        item.extension[0].url === R6_VIRTUAL_SERVICE_DETAIL_R5_URL) {
      const { extension, ...annotation } = item;
      item = { ...annotation, valueVirtualServiceDetail: readRetainedField(extension[0]) };
    } else if (target === "r5" && item.valueDosage && dosageNeedsR5Retention(item.valueDosage)) {
      const { valueDosage, ...annotation } = item;
      item = { ...annotation, extension: [retainField(R6_DOSAGE_VALUE_R5_URL, valueDosage)] };
    } else if (target === "r6" && item.extension?.length === 1 &&
        item.extension[0].url === R6_DOSAGE_VALUE_R5_URL) {
      const { extension, ...annotation } = item;
      item = { ...annotation, valueDosage: readRetainedField(extension[0]) as FhirR6Dosage };
    } else if (target === "r6" && item.valueDosage && dosageNeedsR6Retention(item.valueDosage)) {
      const { valueDosage, ...annotation } = item;
      item = { ...annotation, extension: [retainField(R5_DOSAGE_VALUE_R6_URL, valueDosage)] };
    } else if (target === "r5" && item.extension?.length === 1 &&
        item.extension[0].url === R5_DOSAGE_VALUE_R6_URL) {
      const { extension, ...annotation } = item;
      item = { ...annotation, valueDosage: readRetainedField(extension[0]) as FhirR6Dosage };
    }
    const quantity = target === "r5" ? quantityForR5(item.valueQuantity) : quantityFromWire(item.valueQuantity);
    const duration = target === "r5" ? quantityForR5(item.valueDuration) : quantityFromWire(item.valueDuration);
    const age = target === "r5" ? quantityForR5(item.valueAge) : quantityFromWire(item.valueAge);
    const count = target === "r5" ? quantityForR5(item.valueCount) : quantityFromWire(item.valueCount);
    const distance = target === "r5" ? quantityForR5(item.valueDistance) : quantityFromWire(item.valueDistance);
    let ratio = item.valueRatio;
    if (ratio) {
      const numerator = target === "r5" ? quantityForR5(ratio.numerator) : quantityFromWire(ratio.numerator);
      const denominator = target === "r5" ? simpleQuantityForR5(ratio.denominator) : simpleQuantityForR6(ratio.denominator);
      const extension = ratio.extension ? quantityAnnotationExtensions(ratio.extension, target) : undefined;
      if (numerator !== ratio.numerator || denominator !== ratio.denominator || extension !== ratio.extension) ratio = {
        ...ratio,
        ...(numerator !== ratio.numerator ? { numerator } : {}),
        ...(denominator !== ratio.denominator ? { denominator } : {}),
        ...(extension !== ratio.extension ? { extension } : {})
      };
    }
    const range = quantityRangeForWire(item.valueRange, target);
    const ratioRange = quantityRatioRangeForWire(item.valueRatioRange, target);
    const timing = item.valueTiming && quantityTimingForWire(item.valueTiming, target);
    const period = quantityPeriodForWire(item.valuePeriod, target);
    const coding = quantityCodingForWire(item.valueCoding, target);
    const concept = quantityConceptForWire(item.valueCodeableConcept, target);
    const directReference = quantityReferenceForWire(item.valueReference, target);
    const identifier = item.valueIdentifier && quantityIdentifierForWire(item.valueIdentifier, target);
    const expression = item.valueExpression && quantityExpressionForWire(item.valueExpression, target);
    let reference = item.valueCodeableReference;
    if (reference) {
      const concept = quantityConceptForWire(reference.concept, target);
      const nestedReference = quantityReferenceForWire(reference.reference, target);
      const extension = reference.extension ? quantityAnnotationExtensions(reference.extension, target) : undefined;
      if (concept !== reference.concept || nestedReference !== reference.reference || extension !== reference.extension) reference = {
        ...reference,
        ...(concept !== reference.concept ? { concept } : {}),
        ...(nestedReference !== reference.reference ? { reference: nestedReference } : {}),
        ...(extension !== reference.extension ? { extension } : {}),
      };
    }
    const children = item.extension ? item.url === DOSAGE_DETAILS_R5_URL
      ? retainedTimingOffsetAnnotations(item.extension, target)
      : quantityAnnotationExtensions(item.extension, target) : undefined;
    let current = quantity === item.valueQuantity && duration === item.valueDuration &&
      age === item.valueAge && count === item.valueCount && distance === item.valueDistance && ratio === item.valueRatio &&
      range === item.valueRange && ratioRange === item.valueRatioRange && timing === item.valueTiming && period === item.valuePeriod && coding === item.valueCoding && concept === item.valueCodeableConcept &&
      directReference === item.valueReference && identifier === item.valueIdentifier && expression === item.valueExpression &&
      reference === item.valueCodeableReference && children === item.extension ? item : {
      ...item, ...(quantity !== item.valueQuantity ? { valueQuantity: quantity } : {}),
      ...(duration !== item.valueDuration ? { valueDuration: duration } : {}),
      ...(age !== item.valueAge ? { valueAge: age } : {}),
      ...(count !== item.valueCount ? { valueCount: count } : {}),
      ...(distance !== item.valueDistance ? { valueDistance: distance } : {}),
      ...(ratio !== item.valueRatio ? { valueRatio: ratio } : {}),
      ...(range !== item.valueRange ? { valueRange: range } : {}),
      ...(ratioRange !== item.valueRatioRange ? { valueRatioRange: ratioRange } : {}),
      ...(timing !== item.valueTiming ? { valueTiming: timing } : {}),
      ...(period !== item.valuePeriod ? { valuePeriod: period } : {}),
      ...(coding !== item.valueCoding ? { valueCoding: coding } : {}),
      ...(concept !== item.valueCodeableConcept ? { valueCodeableConcept: concept } : {}),
      ...(directReference !== item.valueReference ? { valueReference: directReference } : {}),
      ...(identifier !== item.valueIdentifier ? { valueIdentifier: identifier } : {}),
      ...(expression !== item.valueExpression ? { valueExpression: expression } : {}),
      ...(reference !== item.valueCodeableReference ? { valueCodeableReference: reference } : {}),
      ...(children !== item.extension ? { extension: children } : {}),
    };
    for (const key of Object.keys(item)) {
      if (key[0] !== "_") continue;
      const field = key as typeof extensionPrimitiveFields[number];
      if (extensionPrimitiveFields.indexOf(field) < 0) continue;
      const primitive = quantityPrimitiveForWire(item[field], target);
      if (primitive === item[field]) continue;
      if (current === item) current = { ...item };
      current[field] = primitive;
    }
    if (current !== original) result ??= source.slice(0, index);
    result?.push(current);
  }
  return result ?? source;
}
/** RatioRange endpoints are SimpleQuantity; their annotations use the same
 * version codec as Range, while unrecognized supplied fields remain literal. */
function quantityRatioRangeForWire(
  range: FhirR6Extension["valueRatioRange"], target: "r5" | "r6"
): FhirR6Extension["valueRatioRange"] {
  if (!range) return range;
  const record = range as Record<string, unknown>;
  let result = record;
  for (const field of ["lowNumerator", "highNumerator", "denominator"] as const) {
    const source = record[field] as FhirR6SimpleQuantity | undefined;
    const quantity = target === "r5" ? simpleQuantityForR5(source) : simpleQuantityForR6(source);
    if (quantity === source) continue;
    if (result === record) result = { ...record };
    result[field] = quantity;
  }
  const source = record.extension as FhirR6Extension[] | undefined;
  const extension = source ? quantityAnnotationExtensions(source, target) : undefined;
  if (extension !== source) {
    if (result === record) result = { ...record };
    result.extension = extension;
  }
  return result;
}
function quantityRangeForWire(range: FhirR6Range | undefined, target: "r5" | "r6"): FhirR6Range | undefined {
  if (!range) return range;
  const low = target === "r5" ? simpleQuantityForR5(range.low) : simpleQuantityForR6(range.low);
  const high = target === "r5" ? simpleQuantityForR5(range.high) : simpleQuantityForR6(range.high);
  const extension = range.extension ? quantityAnnotationExtensions(range.extension, target) : undefined;
  return low === range.low && high === range.high && extension === range.extension ? range : {
    ...range, ...(low !== range.low ? { low } : {}), ...(high !== range.high ? { high } : {}),
    ...(extension !== range.extension ? { extension } : {})
  };
}
function quantityPrimitiveArrayForWire(
  source: Array<FhirR6PrimitiveElement | null> | undefined, target: "r5" | "r6"
): Array<FhirR6PrimitiveElement | null> | undefined {
  let result: Array<FhirR6PrimitiveElement | null> | undefined;
  for (let index = 0; index < (source?.length ?? 0); index++) {
    const value = source![index];
    const current = value ? quantityPrimitiveForWire(value, target)! : value;
    if (current !== value) result ??= source!.slice(0, index);
    result?.push(current);
  }
  return result ?? source;
}
/** Retained Timing offsets have SimpleQuantity semantics even though the
 * extension uses valueQuantity. Keep the ordinary annotation walk for every
 * other child and preserve annotations on the two typed fields themselves. */
function retainedTimingOffsetAnnotations(source: FhirR6Extension[], target: "r5" | "r6"): FhirR6Extension[] {
  if (!source.some(item => item.url === "timingOffsets"))
    return quantityAnnotationExtensions(source, target);
  return source.map(item => {
    if (item.url !== "timingOffsets" || !item.extension)
      return quantityAnnotationExtensions([item], target)[0];
    const { extension, ...metadata } = item;
    const current = quantityAnnotationExtensions([metadata], target)[0];
    const fields = extension.map(field => {
      if (!timingOffsetFields.some(key => key === field.url))
        return quantityAnnotationExtensions([field], target)[0];
      // Decode the typed value before generic valueQuantity recursion, so an
      // EMA SimpleQuantity operator never becomes a native comparator.
      const { valueQuantity, ...annotations } = field;
      const converted = quantityAnnotationExtensions([annotations], target)[0];
      const quantity = target === "r5" ? simpleQuantityForR5(valueQuantity) : simpleQuantityForR6(valueQuantity);
      return converted === annotations && quantity === valueQuantity ? field :
        { ...converted, ...(quantity !== undefined ? { valueQuantity: quantity } : {}) };
    });
    return current === metadata && fields.every((field, index) => field === extension[index]) ? item :
      { ...current, extension: fields };
  });
}
/** Read the two declared carrier values without requiring a wire cadence.
 * Native import consumes these facts even when R6 core promotion is ineligible. */
export function readRetainedTimingOffsets(
  timing: FhirR6Timing
): Pick<FhirR6TimingRepeat, "startOffset" | "endOffset"> | undefined {
  const marker = timing.modifierExtension?.find(item => item.url === DOSAGE_DETAILS_R5_URL);
  const fields = marker?.extension?.find(item => item.url === "timingOffsets")?.extension;
  if (!fields) return undefined;
  let result: Pick<FhirR6TimingRepeat, "startOffset" | "endOffset"> | undefined;
  for (const key of timingOffsetFields) {
    const value = simpleQuantityForR6(fields.find(item => item.url === key)?.valueQuantity);
    if (value !== undefined) (result ??= {})[key] = value;
  }
  return result;
}
/** The supported R6 Timing contract permits offsets on a repeated cadence. */
export function canUseCoreTimingOffsets(
  repeat: Pick<FhirR6TimingRepeat, "frequency" | "period"> | undefined
): boolean {
  return (repeat?.frequency ?? 0) > 1 && repeat?.period !== undefined;
}
export function withRetainedTimingOffsets(
  modifiers: FhirR6Extension[] | undefined, repeat: Pick<FhirR6TimingRepeat, "startOffset" | "endOffset">
): FhirR6Extension[] {
  const result = modifiers?.slice() ?? [];
  const markerIndex = result.findIndex(item => item.url === DOSAGE_DETAILS_R5_URL);
  const marker = result[markerIndex], children = marker?.extension?.slice() ?? [];
  const offsetsIndex = children.findIndex(item => item.url === "timingOffsets");
  const offsets = children[offsetsIndex], fields = offsets?.extension?.slice() ?? [];
  for (const key of timingOffsetFields) {
    const valueQuantity = simpleQuantityForR5(repeat[key]);
    if (valueQuantity === undefined) continue;
    const index = fields.findIndex(item => item.url === key);
    const field = { ...(index < 0 ? {} : fields[index]), url: key, valueQuantity };
    if (index < 0) fields.push(field); else fields[index] = field;
  }
  const retained = { ...offsets, url: "timingOffsets", extension: fields };
  if (offsetsIndex < 0) children.push(retained); else children[offsetsIndex] = retained;
  const replacement = { ...marker, url: DOSAGE_DETAILS_R5_URL, extension: children };
  if (markerIndex < 0) result.push(replacement); else result[markerIndex] = replacement;
  return result;
}
/** Follow declared Timing annotation carriers, without interpreting its schedule
 * or walking opaque application payloads. Unchanged branches retain identity. */
export function quantityTimingForWire(timing: FhirR6Timing | undefined, target: "r5" | "r6"): FhirR6Timing | undefined {
  if (!timing) return timing;
  const repeat = timing.repeat;
  // Plain cadence fields contain no Quantity or annotation carriers.
  if (!timing.extension && !timing.modifierExtension && !timing.code && !timing._event &&
      (!repeat || !repeat.extension && !repeat.boundsDuration && !repeat.boundsRange && !repeat.boundsPeriod &&
        !repeat.startOffset && !repeat.endOffset && !repeat._count && !repeat._countMax &&
        !repeat._frequency && !repeat._frequencyMax && !repeat._duration && !repeat._durationMax &&
        !repeat._durationUnit && !repeat._period && !repeat._periodMax && !repeat._periodUnit &&
        !repeat._offset && !repeat._dayOfWeek && !repeat._timeOfDay && !repeat._when)) return timing;
  let result = timing;
  const set = <K extends keyof FhirR6Timing>(key: K, value: FhirR6Timing[K]) => {
    if (value === timing[key]) return;
    if (result === timing) result = { ...timing };
    result[key] = value;
  };
  for (const key of ["extension", "modifierExtension"] as const)
    if (timing[key]) set(key, quantityAnnotationExtensions(timing[key]!, target));
  set("code", quantityConceptForWire(timing.code, target));
  set("_event", quantityPrimitiveArrayForWire(timing._event, target));
  const marker = result.modifierExtension?.find(item => item.url === DOSAGE_DETAILS_R5_URL);
  const retainedOffsets = marker?.extension?.find(item => item.url === "timingOffsets");
  if (repeat) {
    const source = repeat;
    // The pinned R6 Timing contract permits core offsets only with a
    // repeated cadence. Keep other supplied offsets in their active carrier.
    const promoteOffsets = target === "r6" && canUseCoreTimingOffsets(source);
    const suppliedOffsets = promoteOffsets ? readRetainedTimingOffsets(result) : undefined;
    let current = source;
    const setRepeat = <K extends keyof FhirR6TimingRepeat>(key: K, value: FhirR6TimingRepeat[K]) => {
      if (value === source[key]) return;
      if (current === source) current = { ...source };
      if (value === undefined) delete current[key]; else current[key] = value;
    };
    if (source.extension) setRepeat("extension", quantityAnnotationExtensions(source.extension!, target));
    setRepeat("boundsDuration", target === "r5" ? quantityForR5(source.boundsDuration) : quantityFromWire(source.boundsDuration));
    setRepeat("boundsRange", quantityRangeForWire(source.boundsRange, target));
    setRepeat("boundsPeriod", quantityPeriodForWire(source.boundsPeriod, target));
    if (target === "r5" && timingOffsetFields.some(key => source[key] !== undefined))
      set("modifierExtension", withRetainedTimingOffsets(result.modifierExtension, source));
    for (const key of timingOffsetFields)
      setRepeat(key, target === "r5" ? undefined : simpleQuantityForR6(source[key] ?? suppliedOffsets?.[key]));
    for (const key of ["_count", "_countMax", "_frequency", "_frequencyMax", "_duration", "_durationMax",
      "_durationUnit", "_period", "_periodMax", "_periodUnit", "_offset"] as const)
      if (source[key]) setRepeat(key, quantityPrimitiveForWire(source[key], target));
    for (const key of ["_dayOfWeek", "_timeOfDay", "_when"] as const)
      if (source[key]) setRepeat(key, quantityPrimitiveArrayForWire(source[key], target));
    set("repeat", target === "r5" && Object.keys(current).length === 0 ? undefined : current);
    if (promoteOffsets && marker?.extension?.length === 1 && retainedOffsets?.extension?.length &&
        retainedOffsets.extension.every(field => timingOffsetFields.some(key => field.url === key &&
          field.valueQuantity !== undefined &&
          equalStructuredValues(current[key], simpleQuantityForR6(field.valueQuantity))))) {
      // This offsets-only modifier is fully represented by native fields.
      // Unknown siblings, incomplete values, and conflicting native offsets
      // keep the modifier active instead of being silently consumed.
      const kept = result.modifierExtension!.filter(item => item !== marker);
      set("modifierExtension", kept.length ? kept : undefined);
      const generated = { url: DOSAGE_DETAILS_R5_URL, extension: [{
        url: "timingOffsets", extension: retainedOffsets.extension.map(field => ({
          url: field.url, valueQuantity: field.valueQuantity
        }))
      }] };
      if (!equalStructuredValues(marker, generated)) {
        // Wrapper/field annotations remain inert source; Quantity annotations
        // have already travelled with the native SimpleQuantity itself.
        const sourceMarker = timing.modifierExtension!.find(item => item.url === DOSAGE_DETAILS_R5_URL)!;
        const source = { url: DOSAGE_RECONCILIATION_SOURCE_URL, extension: [sourceMarker] };
        if (!result.extension?.some(item => equalStructuredValues(item, source)))
          set("extension", [...(result.extension ?? []), source]);
      }
    }
  }
  return result;
}
function quantityPeriodForWire(
  period: FhirR6Period | undefined, target: "r5" | "r6"
): FhirR6Period | undefined {
  if (!period) return period;
  const extension = period.extension ? quantityAnnotationExtensions(period.extension, target) : undefined;
  const start = quantityPrimitiveForWire(period._start, target);
  const end = quantityPrimitiveForWire(period._end, target);
  return extension === period.extension && start === period._start && end === period._end ? period : {
    ...period,
    ...(extension !== period.extension ? { extension } : {}),
    ...(start !== period._start ? { _start: start } : {}),
    ...(end !== period._end ? { _end: end } : {})
  };
}
function quantityReferenceForWire(
  reference: FhirR6Reference | undefined, target: "r5" | "r6"
): FhirR6Reference | undefined {
  if (!reference) return reference;
  const extension = reference.extension ? quantityAnnotationExtensions(reference.extension, target) : undefined;
  let result = extension === reference.extension ? reference : { ...reference, extension };
  for (const field of ["_reference", "_type", "_display"] as const) {
    const primitive = quantityPrimitiveForWire(reference[field], target);
    if (primitive === reference[field]) continue;
    if (result === reference) result = { ...reference };
    result[field] = primitive;
  }
  const identifier = quantityIdentifierForWire(reference.identifier, target);
  if (identifier !== reference.identifier) {
    if (result === reference) result = { ...reference };
    result.identifier = identifier;
  }
  return result;
}
/** Standalone and Reference-owned Identifiers share their declared carriers. */
function quantityIdentifierForWire(
  identifier: FhirR6Reference["identifier"], target: "r5" | "r6"
): FhirR6Reference["identifier"] {
  if (!identifier || !identifier.extension && !identifier.type && !identifier.assigner && !identifier.period &&
      !identifier._use && !identifier._system && !identifier._value) return identifier;
  const extension = identifier.extension ? quantityAnnotationExtensions(identifier.extension, target) : undefined;
  const type = quantityConceptForWire(identifier.type, target);
  const assigner = quantityReferenceForWire(identifier.assigner, target);
  const period = quantityPeriodForWire(identifier.period, target);
  let result = extension === identifier.extension && type === identifier.type &&
    assigner === identifier.assigner && period === identifier.period ? identifier : {
    ...identifier,
    ...(extension !== identifier.extension ? { extension } : {}),
    ...(type !== identifier.type ? { type } : {}),
    ...(assigner !== identifier.assigner ? { assigner } : {}),
    ...(period !== identifier.period ? { period } : {})
  };
  for (const field of ["_use", "_system", "_value"] as const) {
    const primitive = quantityPrimitiveForWire(identifier[field], target);
    if (primitive === identifier[field]) continue;
    if (result === identifier) result = { ...identifier };
    result[field] = primitive;
  }
  return result;
}
export function quantityExpressionForWire(
  expression: FhirR6Expression, target: "r5" | "r6"
): FhirR6Expression {
  if (!expression.extension && !expression._description && !expression._name && !expression._language &&
      !expression._expression && !expression._reference) return expression;
  const extension = expression.extension ? quantityAnnotationExtensions(expression.extension, target) : undefined;
  let result = extension === expression.extension ? expression : { ...expression, extension };
  for (const field of ["_description", "_name", "_language", "_expression", "_reference"] as const) {
    const primitive = quantityPrimitiveForWire(expression[field], target);
    if (primitive === expression[field]) continue;
    if (result === expression) result = { ...expression };
    result[field] = primitive;
  }
  return result;
}
export function quantityConceptForWire(
  concept: FhirR6CodeableConcept | undefined, target: "r5" | "r6"
): FhirR6CodeableConcept | undefined {
  if (!concept) return concept;
  const extension = concept.extension ? quantityAnnotationExtensions(concept.extension, target) : undefined;
  const text = quantityPrimitiveForWire(concept._text, target);
  let codings: FhirR6Coding[] | undefined;
  for (let index = 0; index < (concept.coding?.length ?? 0); index++) {
    const current = quantityCodingForWire(concept.coding![index], target)!;
    if (current !== concept.coding![index]) codings ??= concept.coding!.slice(0, index);
    codings?.push(current);
  }
  return extension !== concept.extension || text !== concept._text || codings ? {
    ...concept,
    ...(extension !== concept.extension ? { extension } : {}),
    ...(text !== concept._text ? { _text: text } : {}),
    ...(codings ? { coding: codings } : {})
  } : concept;
}
export function quantityCodingForWire(
  coding: FhirR6Coding | undefined, target: "r5" | "r6"
): FhirR6Coding | undefined {
  if (!coding) return coding;
  const extension = coding.extension ? quantityAnnotationExtensions(coding.extension, target) : undefined;
  let result = extension === coding.extension ? coding : { ...coding, extension };
  for (const key of Object.keys(coding)) {
    if (key[0] !== "_") continue;
    const field = key as typeof codingPrimitiveFields[number];
    if (codingPrimitiveFields.indexOf(field) < 0) continue;
    const primitive = quantityPrimitiveForWire(coding[field], target);
    if (primitive === coding[field]) continue;
    if (result === coding) result = { ...coding };
    result[field] = primitive;
  }
  return result;
}
export function quantityPrimitiveForWire(
  primitive: FhirR6PrimitiveElement | undefined, target: "r5" | "r6"
): FhirR6PrimitiveElement | undefined {
  if (!primitive?.extension?.length) return primitive;
  const extension = quantityAnnotationExtensions(primitive.extension, target);
  return extension === primitive.extension ? primitive : { ...primitive, extension };
}
/** The known Quantity choice is projected; all unrelated opaque annotations
 * retain their original datatype and fields at this version boundary. */
export function quantityPrimitiveForR5(
  primitive: FhirR6PrimitiveElement | undefined
): FhirPrimitiveElement | undefined {
  return quantityPrimitiveForWire(primitive, "r5") as FhirPrimitiveElement | undefined;
}
const quantityPrimitiveFields = ["_value", "_unit", "_system", "_code", "_comparator"] as const;
function quantityMetadataForWire(
  quantity: FhirR6Quantity, target: "r5" | "r6"
): FhirR6Quantity {
  if (!quantity.extension?.length && !quantity._value && !quantity._unit && !quantity._system &&
      !quantity._code && !quantity._comparator) return quantity;
  const extension = quantity.extension?.length
    ? quantityAnnotationExtensions(quantity.extension, target) : quantity.extension;
  let result = extension === quantity.extension ? quantity : { ...quantity, extension };
  for (const field of quantityPrimitiveFields) {
    const primitive = quantityPrimitiveForWire(quantity[field], target);
    if (primitive === quantity[field]) continue;
    if (result === quantity) result = { ...quantity };
    result[field] = primitive;
  }
  return result;
}

function recognizedEmaOperatorCoding(extension: FhirR6Extension): FhirR6Extension["valueCoding"] {
  const coding = extension.valueCoding;
  return extension.url === EMA_QUANTITY_COMPARATOR_EXTENSION_URL &&
    coding?.system === EMA_QUANTITY_OPERATOR_SYSTEM && coding.code &&
    (comparatorByEmaCode[coding.code] || coding.code === EMA_EQUALITY_OPERATOR_CODE)
      ? coding : undefined;
}

/** Both scalar wire versions use comparator-free SimpleQuantity and the
 * existing EMA operator. Primitive annotations keep their target version. */
function simpleQuantityForWire(quantity: FhirR6Quantity | undefined, target: "r5" | "r6"):
  FhirR6SimpleQuantity | undefined {
  if (!quantity) return undefined;
  quantity = quantityMetadataForWire(quantity, target);
  const comparator = quantity.comparator;
  if (!comparator && quantity._comparator === undefined) return quantity as FhirR6SimpleQuantity;
  const { comparator: _r6Comparator, _comparator, ...numeric } = quantity;
  const existing = numeric.extension ?? [];
  const sources: FhirR6Extension[] = _comparator ? [{
    url: QUANTITY_OPERATOR_SOURCE_URL,
    ...(comparator ? { valueCode: comparator } : {}),
    _valueCode: target === "r5" ? quantityPrimitiveForR5(_comparator) : _comparator,
  }] : [];
  if (!comparator) return { ...numeric, extension: [...existing, ...sources] };
  const code = emaCodeByComparator[comparator];
  let found = false;
  // An imported extension may carry id, display, or other authored metadata.
  // If the native comparator was edited, replace its recognized EMA code in
  // place. Appending a second active operator makes both interpretations fail.
  const extensions = existing.map(ext => {
    const coding = recognizedEmaOperatorCoding(ext);
    if (!coding) return ext;
    found = true;
    const staleDisplay = coding.display !== undefined &&
      coding.display !== emaDisplayByComparator[comparator] && knownEmaDisplays.has(coding.display);
    return coding.code === code && !staleDisplay ? ext : editedOperator(ext, comparator, sources);
  });
  extensions.push(...sources);
  if (!found) extensions.push({
    url: EMA_QUANTITY_COMPARATOR_EXTENSION_URL,
    valueCoding: { system: EMA_QUANTITY_OPERATOR_SYSTEM, code }
  });
  return { ...numeric, extension: extensions };
}

export function simpleQuantityForR5(quantity: FhirR6Quantity | undefined): FhirSimpleQuantity | undefined {
  // Quantity primitive values are projected above. Unrelated opaque
  // annotation choices retain their supplied wire fields.
  return simpleQuantityForWire(quantity, "r5") as FhirSimpleQuantity | undefined;
}
/** R6 SimpleQuantity keeps native primitive annotations while using the same
 * comparator-free scalar representation as R5. */
export function simpleQuantityForR6(quantity: FhirR6Quantity | undefined): FhirR6SimpleQuantity | undefined {
  return simpleQuantityForWire(quantity, "r6");
}

/** A general R5 Quantity supports older native comparators. Its only
 * missing R6 comparator is "~"; use the EMA extension for that case. */
export function quantityForR5(quantity: FhirR6Quantity | undefined):
  FhirQuantity | undefined {
  if (!quantity) return undefined;
  if (quantity.comparator === "~") return simpleQuantityForR5(quantity);
  quantity = quantityMetadataForWire(quantity, "r5");
  if (!quantity.comparator) return quantity as FhirQuantity;
  return quantityForR6(quantity) as FhirQuantity;
}

/** A native Quantity operator has one active owner. Retain authored EMA
 * annotations as inert source when writing that owner, so a subsequent edit
 * of the external native comparator cannot revive a hidden duplicate. EMA-only
 * input still owns its qualifier, and SimpleQuantity still writes active EMA. */
export function quantityForR6(quantity: FhirR6Quantity | undefined): FhirR6Quantity | undefined {
  if (!quantity?.comparator || !quantity.extension?.length) return quantity;
  let changed = false;
  const extension: FhirR6Extension[] = [];
  for (const item of quantity.extension) {
    if (!recognizedEmaOperatorCoding(item)) {
      extension.push(item);
      continue;
    }
    changed = true;
    if (!exactGeneratedComparatorExtension(item, quantity.comparator))
      extension.push({ url: QUANTITY_OPERATOR_SOURCE_URL, extension: [item] });
  }
  return changed ? { ...quantity, extension: extension.length ? extension : undefined } : quantity;
}

/** Read the current quantity operator at either FHIR boundary. The same EMA
 * coding owns a SimpleQuantity in R5 and R6; native comparators take priority.
 * Authored annotations and superseded labels remain recoverable source. */
export function quantityFromWire(quantity: FhirQuantity | FhirR6Quantity | FhirSimpleQuantity | undefined):
  FhirR6Quantity | undefined {
  if (!quantity) return undefined;
  quantity = quantityMetadataForWire(quantity, "r6");
  if (quantity.comparator !== undefined) return quantity;
  if (!quantity.extension?.length) return quantity;
  let comparator: FhirR6Quantity["comparator"], conflict = false, hasOperator = false, equalityActive = false;
  let corrected: FhirR6Extension[] | undefined, equalitySources: FhirR6Extension[] | undefined;
  let metadataOnly: FhirR6Extension | undefined, ambiguousMetadata = false;
  let operatorPrimitives: Map<string, FhirR6Extension> | undefined;
  let primitiveSources: Set<FhirR6Extension> | undefined;
  // Classify the current operator and metadata-only source in one walk. Ordinary
  // exact annotated quantities do not pay a second scan for a rare source marker.
  for (let index = 0; index < quantity.extension.length; index++) {
    const item = quantity.extension[index];
    let currentItem = item;
    if (item.url === EMA_QUANTITY_COMPARATOR_EXTENSION_URL && item.valueCoding) {
      hasOperator = true;
      const coding = item.valueCoding;
      if (coding.system !== EMA_QUANTITY_OPERATOR_SYSTEM || !coding.code) {
        corrected?.push(item);
        continue;
      }
      const current = comparatorByEmaCode[coding.code];
      if (coding.code === EMA_EQUALITY_OPERATOR_CODE && coding.display !== undefined &&
          coding.display !== "equal to" && knownEmaDisplays.has(coding.display)) {
        corrected ??= quantity.extension.slice(0, index);
        currentItem = editedOperator(item, undefined, equalitySources ??= []);
      }
      if (coding.code === EMA_EQUALITY_OPERATOR_CODE) {
        if (comparator) conflict = true;
        equalityActive = true;
      } else if (current) {
        if (equalityActive || comparator && comparator !== current) conflict = true;
        comparator = current;
      }
    } else if (item.url === QUANTITY_OPERATOR_SOURCE_URL && item.valueCode === undefined &&
        item._valueCode && Object.keys(item).length === 2) {
      if (metadataOnly) ambiguousMetadata = true;
      metadataOnly = item;
      (primitiveSources ??= new Set()).add(item);
    } else if (item.url === QUANTITY_OPERATOR_SOURCE_URL && item.valueCode !== undefined &&
        item._valueCode && Object.keys(item).length === 3) {
      // A later external edit appends its current primitive after prior source.
      // Only the latest marker for the active operator can regain authority.
      (operatorPrimitives ??= new Map()).set(item.valueCode, item);
      (primitiveSources ??= new Set()).add(item);
    }
    corrected?.push(currentItem);
  }
  if (corrected) quantity = { ...quantity, extension: [...corrected, ...equalitySources!] };
  if (conflict) comparator = undefined;
  if (!comparator && (!primitiveSources || !hasOperator && !operatorPrimitives && ambiguousMetadata))
    return quantity;
  const remaining: FhirR6Extension[] = [];
  const primitiveSource = quantity._comparator === undefined
    ? comparator ? operatorPrimitives?.get(comparator) : !hasOperator ? metadataOnly : undefined
    : undefined;
  const primitive = quantityPrimitiveForWire(quantity._comparator ?? primitiveSource?._valueCode, "r6");
  for (const ext of quantity.extension ?? []) {
    if (comparator && exactGeneratedComparatorExtension(ext, comparator)) continue;
    // The primitive annotation belongs to this exact operator. A live EMA
    // edit must not inherit the prior operator's ID or extensions.
    if (ext !== primitiveSource) remaining.push(primitiveSources?.has(ext)
      ? { url: QUANTITY_OPERATOR_SOURCE_URL, extension: [ext] } : ext);
  }
  return {
    ...quantity,
    ...(comparator ? { comparator } : {}),
    ...(primitive ? { _comparator: primitive } : {}),
    ...(remaining.length ? { extension: remaining } : { extension: undefined })
  };
}

// Existing R5 adapter name shares the boundary owner without a wrapper.
export { quantityFromWire as quantityFromR5 };
