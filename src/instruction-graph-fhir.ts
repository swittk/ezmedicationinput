import {buildOccurrenceCapExtension,readOccurrenceCapExtension,TIMING_OCCURRENCE_CAP_EXTENSION_URL} from "./fhir-occurrence-cap";
import { importLegacyInstructionRelations } from "./adapters/instruction-relations";
import { argumentEventTiming } from "./instruction-graph-ownership";
import { equalStructuredValues } from "./stable-structure";
import { DOSAGE_RECONCILIATION_SOURCE_URL, getEmaQuantityComparator, QUANTITY_OPERATOR_SOURCE_URL, quantityCodingForWire, quantityFromWire, quantityAnnotationExtensions, quantityPrimitiveForR5, simpleQuantityForR5 } from "./fhir-quantity-operator";
import {
  AdviceClockLimit,
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdviceFrame,
  AdviceModality,
  AdvicePolarity,
  AdviceRelation,
  CanonicalInstructionCondition,
  CanonicalInstructionConnector,
  CanonicalInstructionCoverage,
  CanonicalInstructionGraph,
  CanonicalInstructionRelation,
  CanonicalSourceSpan,
  FhirCoding,
  FhirR6Coding,
  FhirExtension,
  FhirR6Extension
} from "./types";
import {
  FHIR_TRANSLATION_EXTENSION_URL, getTranslationParts, getPrimitiveTranslations,
  mergeTranslationPrimitiveElement, withPrimitiveTranslation
} from "./fhir-translations";
import relationTerms from "./relation-terminology.json";

/** Reuse declarative relation terminology, compiling only its exact codings
 * once for FHIR graph projection/import. Grammar uses the same JSON lexicon.
 */
const RELATION_CODE_BY_KIND = new Map<AdviceRelation, FhirCoding>();
const RELATION_KIND_BY_CODE = new Map<string, AdviceRelation>();
for (const value of relationTerms.adviceRelations as Array<{ relation: string; coding?: FhirCoding }>) {
  const coding = value.coding;
  if (coding?.system && coding.code) {
    const kind = value.relation as AdviceRelation;
    RELATION_CODE_BY_KIND.set(kind, coding);
    RELATION_KIND_BY_CODE.set(`${coding.system}|${coding.code}`, kind);
  }
}

function getAdviceRelationCoding(relation: AdviceRelation): FhirCoding | undefined {
  return RELATION_CODE_BY_KIND.get(relation);
}
function getAdviceRelationByCoding(coding: FhirCoding | undefined): AdviceRelation | undefined {
  return coding?.system && coding.code
    ? RELATION_KIND_BY_CODE.get(`${coding.system}|${coding.code}`)
    : undefined;
}
function getGraphRelationByCoding(coding: FhirCoding | undefined): AdviceRelation | undefined {
  return coding?.system === "http://hl7.org/fhir/action-relationship-type" &&
    (coding.code === "before" || coding.code === "after")
    ? coding.code as AdviceRelation : getAdviceRelationByCoding(coding);
}

export const MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL =
  "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph";

function add(target: FhirExtension[], value: FhirExtension | undefined): void {
  if (value) target.push(value);
}
function valueString(url: string, value: string | undefined): FhirExtension | undefined {
  return value === undefined ? undefined : { url, valueString: value };
}
function valueCode(url: string, value: string | undefined): FhirExtension | undefined {
  return value === undefined ? undefined : { url, valueCode: value };
}
function valueInteger(url: string, value: number | undefined): FhirExtension | undefined {
  return value === undefined ? undefined : { url, valueInteger: value };
}
function valueDecimal(url: string, value: number | undefined): FhirExtension | undefined {
  return value === undefined ? undefined : { url, valueDecimal: value };
}
function valueBoolean(url: string, value: boolean | undefined): FhirExtension | undefined {
  return value === undefined ? undefined : { url, valueBoolean: value };
}
/** FHIR Coding has no i18n member. Preserve internal translations as the
 * standard _display translation primitive, and omit optional undefined
 * members: strict nested Extension unions validate the in-memory FHIR shape.
 */
export function wireCoding(value: FhirCoding): FhirCoding {
  let displayPrimitive = value._display;
  if (value.i18n) displayPrimitive = mergeTranslationPrimitiveElement(displayPrimitive, value.i18n);
  // Keep supplied Coding fields, including unknown wire annotations, while
  // translations and known Quantity annotations use their existing codecs.
  const source = value as FhirCoding & Record<string, unknown>;
  const result: FhirCoding & Record<string, unknown> = {};
  for (const key in source) {
    if (key === "i18n" || key === "_display" || (key === "extension" && !value.extension?.length)) continue;
    if (source[key] !== undefined) result[key] = source[key];
  }
  if (displayPrimitive) result._display = displayPrimitive;
  return quantityCodingForWire(result, "r5") as FhirCoding;
}

function readCoding(value: FhirCoding | undefined): FhirCoding | undefined {
  if (!value) return undefined;
  const translations = getPrimitiveTranslations(value._display);
  if (!translations) return value;
  const coding = { ...value };
  coding.i18n = value.i18n ? { ...value.i18n, ...translations } : translations;
  return coding;
}

function valueCoding(url: string, value: FhirCoding | undefined): FhirExtension | undefined {
  return value ? { url, valueCoding: wireCoding(value) } : undefined;
}

/** Keep the graph's role-specific relation while emitting standard SNOMED
 * dosing-fragment codes instead of proprietary identifiers when exact.
 * @param extensions Destination within the existing instruction graph.
 * @param name Relation child name (relation or kind).
 * @param relation Resolved typed relation, not a free-text guess.
 */
function addRelation(
  extensions: FhirExtension[], name: string, relation: AdviceRelation | undefined,
  sourceCoding?: FhirCoding
): FhirExtension | undefined {
  const currentCoding = sourceCoding && (relation === undefined ||
    getAdviceRelationByCoding(sourceCoding) === relation);
  if (relation || currentCoding) {
    const coding = currentCoding ? sourceCoding : relation && getAdviceRelationCoding(relation);
    if (coding) add(extensions, valueCoding(`${name}Coding`, coding));
    else add(extensions, valueCode(name, relation));
  }
  return sourceCoding && !currentCoding ? valueCoding("sourceRelationCoding", sourceCoding) : undefined;
}

/** Merge annotations on component fields while current typed values stay active. */
function addFieldSources(parts: FhirExtension[], sources: FhirExtension[] | undefined): void {
  if (!sources?.length) return;
  const activeFields = parts.length;
  let codingIndex = 0;
  for (const source of quantityAnnotationExtensions(sources, "r5")) {
    // Uninterpreted repeated components retain their own occurrence; they do
    // not annotate the first independently understood component.
    if (source.url === "component" || source.url === "predicateComponent") { parts.push(source); continue; }
    let index = -1;
    const optionalField = source.url === "normalized" || source.url === "conceptId" || source.url === "quantity";
    const translation = source.url === "translation" || source.url === "predicateTranslation";
    const locale = translation ? parseTranslationNode(source).locale : undefined;
    const repeatedCoding = source.url === "predicateCoding" || source.url === "argumentCoding";
    for (let i = repeatedCoding ? codingIndex : 0; i < activeFields; i++) {
      if (parts[i].url !== source.url || source.url === "tokenIndex" &&
          parts[i].valueInteger !== source.valueInteger ||
          translation && parseTranslationNode(parts[i]).locale !== locale ||
          source.url === "relationAlternative" && parts[i].valueCode !== source.valueCode) continue;
      index = i;
      break;
    }
    if (source.url === "coding" && source.valueCoding) {
      const current = index >= 0 ? parts[index].valueCoding : undefined, old = wireCoding(source.valueCoding);
      // A replacement may retain code identity while changing its display or
      // primitive metadata. Preserve the full displaced Coding as inactive source.
      if (!current || !equalStructuredValues(current, old)) {
        parts.push({ ...source, url: "sourceCoding", valueCoding: old });
        continue;
      }
    }
    if (index >= 0) {
      if (repeatedCoding) codingIndex = index + 1;
      if (translation) addFieldSources(parts[index].extension!, source.extension);
      parts[index] = { ...source, ...parts[index] };
    }
    // An extension-only primitive remains active even without a scalar slot.
    else if (optionalField && !(source.valueString === undefined && source._valueString))
      parts.push({ url: DOSAGE_RECONCILIATION_SOURCE_URL, extension: [source] });
    else parts.push(source);
  }
}

function clockLimitExtension(limit: AdviceClockLimit): FhirExtension {
  const url = limit.relation === AdviceRelation.Before ? "beforeClockOption" : "afterClockOption";
  return { ...limit.source, url, valueTime: limit.time };
}

/** A withholding target has a single boundary. Preserve the selected
 * quantity with the same encoding as that boundary on an instruction. */
export function clockTargetExtension(limit: AdviceClockLimit): FhirExtension {
  const extension = [clockLimitExtension(limit)];
  if (limit.quantity) appendArgumentQuantity(extension, limit);
  return { url: "targetClockLimit", extension };
}

export function readClockTarget(entry: FhirR6Extension): AdviceClockLimit | undefined {
  // The graph codec reads the same Time and nested value/unit fields
  // in both versions. It does not decode an R6 valueQuantity as R5.
  const parts = entry.extension as FhirExtension[] | undefined;
  if (!parts?.length || parts.length > 2) return;
  const limit = parseClockLimit(parts[0]);
  if (!limit || parts.length === 1) return limit;
  if (parts[1].url !== "quantity") return;
  const quantity = parseArgumentQuantity(parts[1]);
  if (quantity) return { ...limit, quantity };
}

function appendArgumentQuantity(nested: FhirExtension[], argument: Pick<AdviceArgument, "quantity">): void {
  if (argument.quantity) {
    const quantity: FhirExtension[] = [];
    let displacedFields: FhirExtension[] | undefined;
    if (argument.quantity.fieldMetadata) {
      for (const [name, value] of [
        ["value", argument.quantity.value], ["low", argument.quantity.range?.low],
        ["high", argument.quantity.range?.high], ["unit", argument.quantity.unit]
      ] as const) {
        let metadata = argument.quantity.fieldMetadata[name];
        if (metadata) {
          const field = name === "unit" ? "_valueString" : "_valueDecimal";
          const primitive = quantityPrimitiveForR5(metadata[field]);
          const extension = metadata.extension ? quantityAnnotationExtensions(metadata.extension, "r5") : undefined;
          if (primitive !== metadata[field] || extension !== metadata.extension)
            metadata = { ...metadata, ...(primitive !== metadata[field] ? { [field]: primitive } : {}),
              ...(extension ? { extension } : {}) };
        }
        if (value === undefined) {
          if (metadata) {
            const { _valueDecimal, _valueString, extension, ...annotations } = metadata;
            const primitive = name === "unit" ? _valueString : _valueDecimal;
            // A supplied extension-only primitive is an active unknown value,
            // not a missing field. Preserve its annotation at the same owner.
            if (primitive) {
              quantity.push({ ...metadata, url: name });
              continue;
            }
            // A cleared active field cannot be an id-only Extension. Retain
            // its annotations on a valid, inert source field identifier.
            (displacedFields ??= []).push({ ...annotations, url: "sourceQuantityField", extension: [
              { url: "field", valueCode: name, ...(primitive ? { _valueCode: primitive } : {}) },
              ...(extension ?? [])
            ] });
          }
          continue;
        }
        const field: FhirExtension = { ...metadata, url: name };
        if (name === "unit") field.valueString = value;
        else field.valueDecimal = value;
        quantity.push(field);
      }
    } else {
      add(quantity, valueDecimal("value", argument.quantity.value));
      add(quantity, valueDecimal("low", argument.quantity.range?.low));
      add(quantity, valueDecimal("high", argument.quantity.range?.high));
      add(quantity, valueString("unit", argument.quantity.unit));
    }
    if (displacedFields) quantity.push(...displacedFields);
    // Use the published EMA Coding for an operator, not a private graph code.
    // Exact graph quantities keep their existing wire shape.
    if (argument.quantity.comparator || argument.quantity.comparatorElement || argument.quantity.comparatorExtensions?.length) {
      // The public graph quantity owns its current comparator. A cleared
      // comparator must not reactivate an annotated carrier retained at import.
      const extensions = argument.quantity.comparator ? argument.quantity.comparatorExtensions :
        argument.quantity.comparatorExtensions?.map(extension =>
          getEmaQuantityComparator({ extension: [extension] })
            ? { url: QUANTITY_OPERATOR_SOURCE_URL, extension: [extension] } : extension);
      quantity.push(...(simpleQuantityForR5({ comparator: argument.quantity.comparator,
        _comparator: argument.quantity.comparatorElement, extension: extensions })?.extension ?? []));
    }
    const wrapper: FhirExtension = { url: "quantity", extension: quantity };
    if (argument.quantity.id !== undefined) wrapper.id = argument.quantity.id;
    nested.push(wrapper);
  }
}

function buildArgumentExtension(argument: AdviceArgument): FhirExtension {
  const nested: FhirExtension[] = [];
  add(nested, valueCode("role", argument.role));
  if(argument.occurrenceCap)nested.push(buildOccurrenceCapExtension(argument.occurrenceCap));
  const sourceRelation = addRelation(nested, "relation", argument.relation, argument.sourceRelationCoding);
  for (const relation of argument.relationAlternatives ?? [])
    add(nested, valueCode("relationAlternative", relation));
  add(nested, valueString("text", argument.text || undefined));
  add(nested, valueBoolean("authoredPhrase", argument.authoredPhrase));
  if (argument.role === AdviceArgumentRole.Duration) add(nested,valueBoolean("activityOffset",argument.activityOffset));
  if (argument.role === AdviceArgumentRole.Manner) add(nested, valueBoolean("asNeeded", argument.asNeeded));
  add(nested, valueString("normalized", argument.normalized));
  if (argument.clockAlternatives) for (const option of argument.clockAlternatives) {
    const first = clockLimitExtension(option);
    if (!option.quantity && !option.and?.length && !option.windowId && !option.windowExtensions) nested.push(first);
    else {
      const extension = [first];
      if (option.quantity) appendArgumentQuantity(extension, option);
      for (const limit of option.and ?? []) {
        extension.push(clockLimitExtension(limit));
        if (limit.quantity) appendArgumentQuantity(extension, limit);
      }
      if (option.windowExtensions) extension.push(...option.windowExtensions);
      const field: FhirExtension = { url: "clockWindowOption", extension };
      if (option.windowId) field.id = option.windowId;
      nested.push(field);
    }
  }
  add(nested, valueString("conceptId", argument.conceptId));
  add(nested, valueInteger("administrationTargetCount", argument.administrationTargetCount));
  add(nested, valueCoding("coding", argument.coding));
  for (const coding of argument.codings ?? []) {
    nested.push({ url: "argumentCoding", valueCoding: wireCoding(coding) });
  }
  for (const component of argument.components ?? []) {
    const parts: FhirExtension[] = [
      { url: "role", valueCode: component.role },
      { url: "text", valueString: component.text }
    ];
    add(parts, valueCoding("coding", component.coding));
    addFieldSources(parts, component.sourceExtensions);
    nested.push({ ...(component.sourceId ? { id: component.sourceId } : {}), url: "component", extension: parts });
  }
  if (argument.span) {
    add(nested, valueInteger("spanStart", argument.span.start));
    add(nested, valueInteger("spanEnd", argument.span.end));
  }
  if (argument.quantity) appendArgumentQuantity(nested, argument);
  for (const locale of Object.keys(argument.i18n ?? {})) {
    const translated = argument.i18n?.[locale];
    if (!translated) continue;
    nested.push({
      url: "translation",
      extension: [
        { url: "locale", valueCode: locale },
        { url: "text", valueString: translated }
      ]
    });
  }
  add(nested, sourceRelation);
  // Field annotations travel with a displaced Coding, not its replacement.
  const fieldSources = sourceRelation ? argument.sourceExtensions?.map(field =>
    field.url === "relationCoding" ? { ...field, url: "sourceRelationCoding" } : field) : argument.sourceExtensions;
  addFieldSources(nested, fieldSources);
  const result: FhirExtension = { url: "argument", extension: nested };
  if (argument.sourceId !== undefined) result.id = argument.sourceId;
  return result;
}

export function buildActionExtension(frame: AdviceFrame): FhirExtension {
  const nested: FhirExtension[] = [];
  add(nested, valueInteger("sequenceIndex", frame.sequenceIndex));
  add(nested, valueCode("origin", frame.origin));
  add(nested, valueString("authoredOccurrenceId", frame.authoredOccurrenceId));
  add(nested, valueDecimal("confidence", frame.confidence));
  add(nested, valueCode("force", frame.force));
  add(nested, valueCode("polarity", frame.polarity));
  add(nested, valueCode("polaritySource", frame.polaritySource));
  add(nested, valueCode("modality", frame.modality));
  const sourceRelation = addRelation(nested, "relation", frame.relation, frame.sourceRelationCoding);
  add(nested, valueString("predicateLemma", frame.predicate.lemma));
  add(nested, valueString("predicateDisplay", frame.predicate.display));
  add(nested, valueString("semanticClass", frame.predicate.semanticClass));
  for (const locale of Object.keys(frame.predicate.i18n ?? {})) {
    const text = frame.predicate.i18n?.[locale];
    if (!text) continue;
    nested.push({
      url: "predicateTranslation",
      extension: [
        { url: "locale", valueCode: locale },
        { url: "text", valueString: text }
      ]
    });
  }
  add(nested, valueCode("predicateRealizer", frame.predicate.realizer));
  for (const locale of Object.keys(frame.predicate.realizerConfig?.locales ?? {})) {
    const config = frame.predicate.realizerConfig?.locales?.[locale];
    if (!config) continue;
    const localized: FhirExtension[] = [{ url: "locale", valueCode: locale }];
    add(localized, valueString("finiteUnmodalLabel", config.finiteUnmodalLabel));
    add(localized, valueString("fallbackObject", config.fallbackObject));
    add(localized, valueBoolean("implicitMedicationObject", config.implicitMedicationObject));
    add(localized, valueBoolean("directSiteObject", config.directSiteObject));
    add(localized, valueBoolean("directDose", config.directDose));
    add(localized, valueString("administrationDurationPrefix", config.administrationDurationPrefix));
    add(localized, valueString("proceduralDurationPrefix", config.proceduralDurationPrefix));
    if (config.routePhrases) for (const route of Object.keys(config.routePhrases)) {
      localized.push({ url: "routePhrase", extension: [
        { url: "route", valueCode: route },
        { url: "text", valueString: config.routePhrases[route] }
      ] });
    }
    for (const conceptId of config.suppressActivityConcepts ?? []) {
      add(localized, valueString("suppressActivityConcept", conceptId));
    }
    for (const conceptId of config.suppressSiteConcepts ?? []) {
      add(localized, valueString("suppressSiteConcept", conceptId));
    }
    nested.push({ url: "predicateRealizerLocale", extension: localized });
  }
  for (const coding of frame.predicate.codings ?? []) nested.push({ url: "predicateCoding", valueCoding: wireCoding(coding) });
  for (const part of frame.predicate.semanticComponents ?? []) {
    const parts: FhirExtension[] = [
      { url: "role", valueCode: part.role },
      { url: "coding", valueCoding: wireCoding(part.coding) }
    ];
    addFieldSources(parts, part.sourceExtensions);
    nested.push({ ...(part.sourceId ? { id: part.sourceId } : {}), url: "predicateComponent", extension: parts });
  }
  add(nested, valueInteger("spanStart", frame.span.start));
  add(nested, valueInteger("spanEnd", frame.span.end));
  const sourceTextIndex = nested.length;
  add(nested, valueString("sourceText", frame.sourceText));
  for (const argument of frame.args) nested.push(buildArgumentExtension(argument));
  add(nested, sourceRelation);
  let fieldSources: FhirExtension[] | undefined;
  if (frame.sourceExtensions) for (const field of quantityAnnotationExtensions(frame.sourceExtensions, "r5")) {
    if (field.url === "sourceText") {
      const { valueString: _sourceText, ...annotations } = field;
      nested[sourceTextIndex] = { ...annotations, ...(frame.sourceText ? { valueString: frame.sourceText } : {}) };
    } else if (field.url === "predicateRealizerLocale") {
      const locale = field.extension?.find(part => part.url === "locale")?.valueCode;
      const current = locale === undefined ? -1 : nested.findIndex(part =>
        part.url === field.url && part.extension?.some(child => child.url === "locale" && child.valueCode === locale));
      if (current >= 0) {
        const active = nested[current], children = active.extension!;
        const activeFields = children.length;
        for (const source of field.extension ?? []) {
          let index = -1;
          for (let i = 0; i < activeFields; i++) {
            const child = children[i];
            if (child.url !== source.url) continue;
            if (source.url === "routePhrase" &&
                child.extension?.find(part => part.url === "route")?.valueCode !==
                source.extension?.find(part => part.url === "route")?.valueCode) continue;
            if ((source.url === "suppressActivityConcept" || source.url === "suppressSiteConcept") &&
                child.valueString !== source.valueString) continue;
            index = i;
            break;
          }
          if (index < 0) children.push(source);
          else {
            const child = children[index];
            if (child.extension && source.extension) addFieldSources(child.extension, source.extension);
            children[index] = { ...source, ...child };
          }
        }
        nested[current] = { ...field, ...active };
      } else nested.push(field);
    } else (fieldSources ??= []).push(sourceRelation && field.url === "relationCoding"
      ? { ...field, url: "sourceRelationCoding" } : field);
  }
  addFieldSources(nested, fieldSources);
  const result: FhirExtension = { url: "action", extension: nested };
  if (frame.sourceId !== undefined) result.id = frame.sourceId;
  return result;
}

export function buildInstructionCoverageExtension(coverage: CanonicalInstructionCoverage): FhirExtension {
  const fields: FhirExtension[] = [];
  add(fields, valueInteger("understoodCharacters", coverage.understoodCharacters));
  add(fields, valueInteger("opaqueCharacters", coverage.opaqueCharacters));
  add(fields, valueDecimal("ratio", coverage.ratio));
  add(fields, valueBoolean("complete", coverage.complete));
  addFieldSources(fields, coverage.sourceExtensions);
  return { url: "coverage", ...(coverage.sourceId !== undefined ? { id: coverage.sourceId } : {}),
    extension: fields };
}

function appendGraphSourceSpans(
  nested: FhirExtension[], url: "opaque" | "connector", spans: readonly CanonicalInstructionConnector[] | undefined
): void {
  for (const span of spans ?? []) {
    const fields: FhirExtension[] = [
      { url: "start", valueInteger: span.start },
      { url: "end", valueInteger: span.end },
      { url: "text", valueString: span.text }
    ];
    for (const tokenIndex of span.tokenIndices ?? []) fields.push({ url: "tokenIndex", valueInteger: tokenIndex });
    if (url === "opaque" && span.administrationModifier) add(fields, valueCode("administrationModifier", span.administrationModifier));
    if (span.coordination) add(fields, valueCode("coordination", span.coordination));
    if (url === "connector" && span.coordination === "conjunction" && span.cadenceActivityArgumentIndex !== undefined)
      add(fields, valueInteger("cadenceActivityArgumentIndex", span.cadenceActivityArgumentIndex));
    if (url === "connector" && span.coordination && span.opaqueEndpoints) {
      add(fields, valueInteger("opaqueLeftActionIndex", span.opaqueEndpoints.leftActionIndex));
      add(fields, valueInteger("rightInstructionIndex", span.opaqueEndpoints.rightInstructionIndex));
    }
    if (url === "connector" && span.coordination && span.actionEndpoints) {
      add(fields, valueInteger("leftActionIndex", span.actionEndpoints.leftActionIndex));
      add(fields, valueInteger("rightActionIndex", span.actionEndpoints.rightActionIndex));
      add(fields, valueBoolean("explicitRight", span.actionEndpoints.explicitRight));
    }
    addFieldSources(fields, span.sourceExtensions);
    nested.push({ url, ...(span.sourceId !== undefined ? { id: span.sourceId } : {}), extension: fields });
  }
}

export function buildInstructionGraphExtension(
  graph: CanonicalInstructionGraph | undefined
): FhirExtension | undefined {
  if (!graph || (!graph.actions.length && !graph.opaqueSpans?.length &&
      (graph.primaryAdministrationSpan?.start === undefined || graph.primaryAdministrationSpan.end === undefined))) return undefined;
  const nested: FhirExtension[] = [];
  if (graph.sourceText) add(nested, valueString("sourceText", graph.sourceText));
  add(nested,valueInteger("sourceOffset",graph.sourceOffset));
  for(const p of graph.sourceParts??[]){
    const fields:FhirExtension[]=[{url:"start",valueInteger:p.start},{url:"end",valueInteger:p.end},
      {url:"textOffset",valueInteger:p.textOffset}];
    addFieldSources(fields,p.sourceExtensions);
    nested.push({url:"sourcePart",...(p.sourceId===undefined?{}:{id:p.sourceId}),extension:fields});
  }
  add(nested, valueCode("sourceLocale", graph.sourceLocale));
  if (graph.sourceProjectionVerified === false)
    nested.push({ url: "sourceProjectionVerified", valueBoolean: false });
  add(nested, valueInteger("primaryAdministrationStart", graph.primaryAdministrationSpan?.start));
  add(nested, valueInteger("primaryAdministrationEnd", graph.primaryAdministrationSpan?.end));
  if (graph.primaryOwnership) {
    const ownership: FhirExtension[] = [{ url: "resolved", valueBoolean: true }];
    if (graph.primaryOwnership.unresolvedFollowUpDose !== undefined)
      ownership.push({ url: "unresolvedFollowUpDose", valueBoolean: graph.primaryOwnership.unresolvedFollowUpDose });
    add(ownership, valueBoolean("instructionOnly", graph.primaryOwnership.instructionOnly));
    add(ownership, valueInteger("administrationActionIndex", graph.primaryOwnership.administrationActionIndex));
    add(ownership, valueInteger("doseActionIndex", graph.primaryOwnership.dose?.actionIndex));
    add(ownership, valueInteger("doseArgumentIndex", graph.primaryOwnership.dose?.argumentIndex));
    add(ownership, valueCode("dosePreparation", graph.primaryOwnership.dose?.preparation));
    add(ownership, valueInteger("clockDaypartArgumentIndex", graph.primaryOwnership.dose?.clockDaypartArgumentIndex));
    const activeFields = ownership.length;
    for (const field of quantityAnnotationExtensions(graph.primaryOwnership.sourceExtensions ?? [], "r5")) {
      let index = -1;
      for (let i = 0; i < activeFields; i++) if (ownership[i].url === field.url) { index = i; break; }
      if (index >= 0) ownership[index] = { ...field, ...ownership[index] };
      else if (field.url === "resolved" || field.url === "unresolvedFollowUpDose" ||
          field.url === "instructionOnly" || field.url === "administrationActionIndex" ||
          field.url === "doseActionIndex" || field.url === "doseArgumentIndex" || field.url === "dosePreparation" ||
          field.url === "clockDaypartArgumentIndex")
        ownership.push({ url: DOSAGE_RECONCILIATION_SOURCE_URL, extension: [field] });
      else ownership.push(field);
    }
    const marker: FhirExtension = { url: "primaryOwnership", extension: ownership };
    if (graph.primaryOwnership.sourceId !== undefined) marker.id = graph.primaryOwnership.sourceId;
    nested.push(marker);
  }
  for (const action of graph.actions) nested.push(buildActionExtension(action));
  for (const relation of graph.relations ?? []) {
    const relationNested: FhirExtension[] = [];
    const sourceCoding = relation.sourceKindCoding;
    const linkedActions = (relation.kind === AdviceRelation.Before || relation.kind === AdviceRelation.After) &&
      relation.fromActionIndex !== undefined;
    const currentCoding = sourceCoding && getGraphRelationByCoding(sourceCoding) === relation.kind &&
      (sourceCoding.system === "http://hl7.org/fhir/action-relationship-type") === linkedActions;
    // Formal before/after codes apply to explicitly linked actions, not
    // "before food", "after a symptom", or other unlinked textual adjuncts.
    if (currentCoding) add(relationNested, valueCoding("kindCoding", sourceCoding));
    else if (linkedActions) {
      add(relationNested, valueCoding("kindCoding", {
        system: "http://hl7.org/fhir/action-relationship-type",
        code: relation.kind,
        display: relation.kind === AdviceRelation.Before ? "Before" : "After"
      }));
    } else {
      addRelation(relationNested, "kind", relation.kind);
    }
    add(relationNested, valueBoolean("implicit", relation.implicit));
    add(relationNested, valueInteger("fromActionIndex", relation.fromActionIndex));
    add(relationNested, valueInteger("toActionIndex", relation.toActionIndex));
    add(relationNested, valueBoolean("administrationTarget", relation.administrationTarget));
    add(relationNested, valueBoolean("administrationSource", relation.administrationSource));
    add(relationNested, valueString("text", relation.text));
    if (relation.restrictive) add(relationNested, valueBoolean("restrictive", true));
    if (relation.alternativeCue) add(relationNested, valueBoolean("alternativeCue", true));
    if (relation.condition) relationNested.push(buildConditionExtension(relation.condition));
    if (relation.conditionTiming) relationNested.push({ ...buildArgumentExtension(relation.conditionTiming), url: "conditionTiming" });
    add(relationNested, valueBoolean("targetBindingComplete", relation.targetBindingComplete));
    if (relation.span) {
      add(relationNested, valueInteger("spanStart", relation.span.start));
      add(relationNested, valueInteger("spanEnd", relation.span.end));
    }
    if (sourceCoding && !currentCoding) add(relationNested, valueCoding("sourceKindCoding", sourceCoding));
    // Field identity follows the displaced Coding, never its generated replacement.
    const fieldSources = sourceCoding && !currentCoding ? relation.sourceExtensions?.map(field =>
      field.url === "kindCoding" ? { ...field, url: "sourceKindCoding" } : field) : relation.sourceExtensions;
    addFieldSources(relationNested, fieldSources);
    nested.push({ url: "graphRelation", ...(relation.sourceId !== undefined ? { id: relation.sourceId } : {}),
      extension: relationNested });
  }
  if (graph.coverage) nested.push(buildInstructionCoverageExtension(graph.coverage));
  appendGraphSourceSpans(nested, "opaque", graph.opaqueSpans);
  appendGraphSourceSpans(nested, "connector", graph.connectorSpans);
  let fieldSources: FhirExtension[] | undefined;
  if (graph.sourceExtensions) for (const field of quantityAnnotationExtensions(graph.sourceExtensions, "r5")) {
    if (field.url === "sourceText") {
      const { valueString: _sourceText, ...annotations } = field;
      const current = { ...annotations, ...(graph.sourceText ? { valueString: graph.sourceText } : {}) };
      if (graph.sourceText) nested[0] = current;
      else nested.push(current);
    } else if (field.url === "graphRelation" || field.url === "opaque" || field.url === "connector") {
      // Uninterpreted repeated children are complete siblings, not annotations
      // on the first recognized occurrence with the same field name.
      nested.push(field);
    } else (fieldSources ??= []).push(field);
  }
  addFieldSources(nested, fieldSources);
  const result: FhirExtension = { url: MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, extension: nested };
  if (graph.sourceId !== undefined) result.id = graph.sourceId;
  return result;
}

function firstRelation(coding:FhirCoding|undefined,raw:string|undefined):AdviceRelation|undefined {
  return getAdviceRelationByCoding(coding)??raw as AdviceRelation|undefined;
}
function parseTranslationNode(extension: FhirExtension): { locale?: string; text?: string; source: boolean } {
  let locale: FhirExtension | undefined, text: FhirExtension | undefined;
  let source = hasFieldMetadata(extension, "extension");
  const fields = extension.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const node = fields[index];
    switch (node.url) {
    case "locale":
      if (!locale) locale = node;
      if (hasFieldMetadata(node, "valueCode")) source = true;
      break;
    case "text":
      if (!text) text = node;
      if (hasFieldMetadata(node, "valueString")) source = true;
      break;
    default: source = true;
  }
  }
  return { locale: locale?.valueCode, text: text?.valueString, source };
}
function hasFieldMetadata(field: FhirExtension, valueKey: string): boolean {
  for (const key in field) if (key !== "url" && key !== valueKey) return true;
  return false;
}

export function hasCodingMetadata(coding: FhirCoding | FhirR6Coding | undefined): boolean {
  if (!coding) return false;
  for (const key in coding) {
    switch (key) {
      case "system": case "version": case "code": case "display": case "userSelected": case "i18n": break;
      default: return true;
    }
  }
  return false;
}

/** Keep only recognized-field metadata; the typed quantity owns its value. */
function quantityFieldMetadata(field: FhirExtension | undefined, valueKey: "valueDecimal" | "valueString") {
  if (!field || !hasFieldMetadata(field, valueKey)) return undefined;
  const { url: _url, valueDecimal: _decimal, valueString: _string, ...metadata } = field;
  return metadata;
}

function parseClockLimit(entry: FhirExtension): AdviceClockLimit | undefined {
  if (typeof entry.valueTime !== "string" || entry.url !== "beforeClockOption" && entry.url !== "afterClockOption") return undefined;
  const relation = entry.url === "beforeClockOption" ? AdviceRelation.Before : AdviceRelation.After;
  const limit: AdviceClockLimit = { relation, time: entry.valueTime };
  if (hasFieldMetadata(entry, "valueTime")) limit.source = entry;
  return limit;
}

function parseArgumentQuantity(quantity:FhirExtension):AdviceArgument["quantity"] {
  let value:FhirExtension|undefined,low:FhirExtension|undefined,high:FhirExtension|undefined,unit:FhirExtension|undefined;
  let comparatorExtensions:FhirR6Extension[]|undefined;
  const quantityFields = quantity.extension;
  if (quantityFields) for (let quantityIndex = 0; quantityIndex < quantityFields.length; quantityIndex++) {
    const field = quantityFields[quantityIndex];
    switch(field.url){
    case "value":if(!value)value=field;break;case "low":if(!low)low=field;break;
    case "high":if(!high)high=field;break;case "unit":if(!unit)unit=field;break;
    default:
      // The quantity decoder owns operators; unfamiliar annotations remain
      // retained data beside them and must survive a graph rebuild.
      (comparatorExtensions??=[]).push(field);break;
    }
  }
  const amount=value?.valueDecimal,lower=low?.valueDecimal,upper=high?.valueDecimal,units=unit?.valueString;
  const valueMetadata=quantityFieldMetadata(value,"valueDecimal"),lowMetadata=quantityFieldMetadata(low,"valueDecimal"),
    highMetadata=quantityFieldMetadata(high,"valueDecimal"),unitMetadata=quantityFieldMetadata(unit,"valueString");
  let fieldMetadata: NonNullable<AdviceArgument["quantity"]>["fieldMetadata"];
  if (valueMetadata || lowMetadata || highMetadata || unitMetadata) {
    fieldMetadata = {};
    if (valueMetadata) fieldMetadata.value = valueMetadata;
    if (lowMetadata) fieldMetadata.low = lowMetadata;
    if (highMetadata) fieldMetadata.high = highMetadata;
    if (unitMetadata) fieldMetadata.unit = unitMetadata;
  }
  const current=comparatorExtensions?quantityFromWire({extension:comparatorExtensions}):undefined;
  const comparator=current?.comparator,comparatorElement=current?._comparator;
  comparatorExtensions=current?.extension;
  if (amount !== undefined || lower !== undefined || upper !== undefined || units !== undefined ||
      comparator !== undefined || comparatorElement || comparatorExtensions?.length || fieldMetadata) {
    const parsed: NonNullable<AdviceArgument["quantity"]> = {
      value: amount,
      range: lower !== undefined || upper !== undefined ? { low: lower, high: upper } : undefined,
      unit: units
    };
    if (quantity.id !== undefined) parsed.id = quantity.id;
    if (comparator) parsed.comparator = comparator;
    if (comparatorElement) parsed.comparatorElement = comparatorElement;
    if (comparatorExtensions) parsed.comparatorExtensions = comparatorExtensions;
    if (fieldMetadata) parsed.fieldMetadata = fieldMetadata;
    return parsed;
  }
}

function parseArgumentExtension(extension:FhirExtension):AdviceArgument|undefined {
  let role:FhirExtension|undefined,text:FhirExtension|undefined,relation:FhirExtension|undefined,
    relationCoding:FhirExtension|undefined,normalized:FhirExtension|undefined,concept:FhirExtension|undefined,
    coding:FhirExtension|undefined,administrationTargetCount:FhirExtension|undefined,
    spanStart:FhirExtension|undefined,spanEnd:FhirExtension|undefined,
    quantity:FhirExtension|undefined,authoredPhrase:FhirExtension|undefined,asNeeded:FhirExtension|undefined,activityOffset:FhirExtension|undefined;
  let localCap:AdviceArgument["occurrenceCap"];
  const codings:FhirCoding[]=[],components:NonNullable<AdviceArgument["components"]>=[];
  let clockAlternatives: AdviceArgument["clockAlternatives"];
  const relationAlternatives:AdviceRelation[]=[];
  let i18n:Record<string,string>|undefined,sourceExtensions:FhirExtension[]|undefined;
  let codingSources: FhirExtension[] | undefined;
  const fields = extension.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const entry = fields[index];
    switch(entry.url){
    case TIMING_OCCURRENCE_CAP_EXTENSION_URL:{
      const cap=readOccurrenceCapExtension(entry);
      if(!localCap&&cap)localCap=cap;else (sourceExtensions??=[]).push(entry);
      break;
    }
    case "role":
      if(!role)role=entry;
      if(hasFieldMetadata(entry,"valueCode"))(sourceExtensions??=[]).push(entry);
      break;
    case "text":
      if(!text)text=entry;
      if(hasFieldMetadata(entry,"valueString"))(sourceExtensions??=[]).push(entry);
      break;
    case "activityOffset":
      if (!activityOffset && entry.valueBoolean===true) activityOffset=entry;
      else (sourceExtensions??=[]).push(entry);
      break;
    case "asNeeded":
      if (!asNeeded && entry.valueBoolean === true) asNeeded = entry;
      else { (sourceExtensions ??= []).push(entry); break; }
      break;
    case "authoredPhrase":
      if(!authoredPhrase)authoredPhrase=entry;
      if(entry.valueBoolean!==true||hasFieldMetadata(entry,"valueBoolean"))(sourceExtensions??=[]).push(entry);
      break;
    case "relation":
      if(!relation)relation=entry;
      if(hasFieldMetadata(entry,"valueCode"))(sourceExtensions??=[]).push(entry);
      break;
    case "relationAlternative": {
      const selected=firstRelation(undefined,entry.valueCode);
      if(selected)relationAlternatives.push(selected);
      if(!selected||hasFieldMetadata(entry,"valueCode"))(sourceExtensions??=[]).push(entry);
      break;
    }
    case "relationCoding":
      if(!relationCoding)relationCoding=entry;
      if(hasFieldMetadata(entry,"valueCoding"))(sourceExtensions??=[]).push(entry);
      break;
    case "normalized":
      if(!normalized)normalized=entry;
      if(hasFieldMetadata(entry,"valueString"))(sourceExtensions??=[]).push(entry);
      break;
    case "conceptId":
      if(!concept)concept=entry;
      if(hasFieldMetadata(entry,"valueString"))(sourceExtensions??=[]).push(entry);
      break;
    case "coding":
      if(!coding)coding=entry;
      if(hasFieldMetadata(entry,"valueCoding")||hasCodingMetadata(entry.valueCoding))(sourceExtensions??=[]).push(entry);
      break;
    case "administrationTargetCount":
      if(!administrationTargetCount)administrationTargetCount=entry;
      if(hasFieldMetadata(entry,"valueInteger"))(sourceExtensions??=[]).push(entry);
      break;
    case "spanStart":
      if(!spanStart)spanStart=entry;
      if(hasFieldMetadata(entry,"valueInteger"))(sourceExtensions??=[]).push(entry);
      break;
    case "spanEnd":
      if(!spanEnd)spanEnd=entry;
      if(hasFieldMetadata(entry,"valueInteger"))(sourceExtensions??=[]).push(entry);
      break;
    case "quantity":
      if(!quantity)quantity=entry;
      if(hasFieldMetadata(entry,"extension"))(sourceExtensions??=[]).push(entry);
      break;
    case "argumentCoding": {
      const value = readCoding(entry.valueCoding);
      if (value) {
        if (codingSources || hasFieldMetadata(entry, "valueCoding")) {
          if (!codingSources) {
            codingSources = [];
            for (let codingIndex = 0; codingIndex < codings.length; codingIndex++)
              codingSources.push({ url: "argumentCoding", valueCoding: codings[codingIndex] });
          }
          codingSources.push(entry);
        }
        codings.push(value);
      }
      break;
    }
    case "translation": {
      const value = parseTranslationNode(entry);
      if (value.locale && value.text) (i18n ??= {})[value.locale] = value.text;
      if (value.source) (sourceExtensions ??= []).push(entry);
      break;
    }
    case "beforeClockOption": case "afterClockOption": case "clockWindowOption": {
      let option: NonNullable<AdviceArgument["clockAlternatives"]>[number] | undefined;
      if (entry.url === "clockWindowOption") {
        let sources: FhirExtension[] | undefined;
        let incomplete = false;
        let selected: AdviceClockLimit | undefined;
        for (const part of entry.extension ?? []) {
          if (selected && part.url === "quantity") {
            const quantity = parseArgumentQuantity(part);
            if (quantity) {
              selected.quantity = quantity;
              selected = undefined;
              continue;
            }
          }
          // A clinic annotation does not close the current limit's quantity slot.
          // A new clock owns its own slot even if its value cannot be decoded.
          const limit = parseClockLimit(part);
          if (!limit) {
            if (part.url === "beforeClockOption" || part.url === "afterClockOption") {
              selected = undefined;
              incomplete = true;
            }
            (sources ??= []).push(part);
            continue;
          }
          selected = limit;
          if (!option) option = limit;
          else (option.and ??= []).push(limit);
        }
        if (option && entry.id) option.windowId = entry.id;
        if (option && sources) option.windowExtensions = sources;
        if (option && incomplete) option.incomplete = true;
      } else option = parseClockLimit(entry);
      clockAlternatives ??= [];
      if (option) clockAlternatives.push(option);
      else (sourceExtensions ??= []).push(entry);
      break;
    }
    case "component":{
      let componentRole:FhirExtension|undefined,componentText:FhirExtension|undefined,componentCoding:FhirExtension|undefined;
      let componentSource:FhirExtension[]|undefined;
      const componentFields = entry.extension;
      if (componentFields) for (let componentIndex = 0; componentIndex < componentFields.length; componentIndex++) {
        const part = componentFields[componentIndex];
        switch(part.url){
        case "role":
          if (!componentRole) componentRole = part;
          if (hasFieldMetadata(part, "valueCode")) (componentSource ??= []).push(part);
          break;
        case "text":
          if (!componentText) componentText = part;
          if (hasFieldMetadata(part, "valueString")) (componentSource ??= []).push(part);
          break;
        case "coding":
          if (!componentCoding) componentCoding = part;
          if (hasFieldMetadata(part, "valueCoding") || hasCodingMetadata(part.valueCoding)) (componentSource ??= []).push(part);
          break;
        default:(componentSource??=[]).push(part);break;
        }
      }
      const value=componentRole?.valueCode,body=componentText?.valueString;
      if((value==="head"||value==="qualifier"||value==="amount")&&body!==undefined){
        const term=readCoding(componentCoding?.valueCoding);
        components.push({role:value,text:body,...(term?{coding:term}:{}),
          ...(entry.id?{sourceId:entry.id}:{}),...(componentSource?{sourceExtensions:componentSource}:{})});
      } else (sourceExtensions ??= []).push(entry);
      break;
    }
    default:(sourceExtensions??=[]).push(entry);break;
  }
  }
  if(!role?.valueCode)return undefined;
  // Typed argument facts remain usable when their lexical label is absent.
  // Primitive metadata stays on the source field; projection omits empty text.
  const result:AdviceArgument={role:role.valueCode as AdviceArgumentRole,text:text?.valueString??"",
    relation:firstRelation(relationCoding?.valueCoding,relation?.valueCode),
    normalized:normalized?.valueString,conceptId:concept?.valueString,
    coding:readCoding(coding?.valueCoding),codings};
  if(localCap)result.occurrenceCap=localCap;
  if(authoredPhrase?.valueBoolean===true)result.authoredPhrase=true;
  if(activityOffset){
    if(result.role===AdviceArgumentRole.Duration)result.activityOffset=true;
    if(!result.activityOffset||hasFieldMetadata(activityOffset,"valueBoolean"))(sourceExtensions??=[]).push(activityOffset);
  }
  if (asNeeded) {
    if (result.role === AdviceArgumentRole.Manner) result.asNeeded = true;
    if (!result.asNeeded || hasFieldMetadata(asNeeded, "valueBoolean")) (sourceExtensions ??= []).push(asNeeded);
  }
  if(relationAlternatives.length)result.relationAlternatives=relationAlternatives;
  if(administrationTargetCount?.valueInteger!==undefined)
    result.administrationTargetCount=administrationTargetCount.valueInteger;
  if(extension.id!==undefined)result.sourceId=extension.id;
  if(relationCoding?.valueCoding)result.sourceRelationCoding=readCoding(relationCoding.valueCoding);
  if(components.length)result.components=components;
  if (clockAlternatives) result.clockAlternatives = clockAlternatives;
  if (codingSources) for (let index = 0; index < codingSources.length; index++)
    (sourceExtensions ??= []).push(codingSources[index]);
  sourceExtensions = retainIncompleteSpanFields(spanStart, spanEnd, sourceExtensions);
  if(sourceExtensions)result.sourceExtensions=sourceExtensions;
  if(spanStart?.valueInteger!==undefined&&spanEnd?.valueInteger!==undefined)
    result.span={start:spanStart.valueInteger,end:spanEnd.valueInteger};
  if(quantity){
    const parsed = parseArgumentQuantity(quantity);
    if (parsed) result.quantity = parsed;
  }
  if(i18n)result.i18n=i18n;
  return result;
}

/** Decode a locale-specific realizer configuration as a data-only facet.
 * No language-specific licensing occurs in this interchange reader. */
function parseRealizerLocale(extension:FhirExtension):{
  locale:string;config:NonNullable<NonNullable<AdviceFrame["predicate"]["realizerConfig"]>["locales"]>[string];
  source?: FhirExtension;
}|undefined {
  let locale:FhirExtension|undefined,fallback:FhirExtension|undefined,finite:FhirExtension|undefined,
    implicit:FhirExtension|undefined,direct:FhirExtension|undefined,
    directDose:FhirExtension|undefined,durationPrefix:FhirExtension|undefined,proceduralDurationPrefix:FhirExtension|undefined;
  let routePhrases:Record<string,string>|undefined;
  let activities:string[]|undefined,sites:string[]|undefined;
  let annotated = hasFieldMetadata(extension, "extension");
  const fields = extension.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    const valueKey = field.extension ? "extension" : field.valueBoolean !== undefined ? "valueBoolean"
      : field.valueCode !== undefined ? "valueCode" : "valueString";
    if (hasFieldMetadata(field, valueKey)) annotated = true;
    switch(field.url){
    case "locale":if(!locale)locale=field;break;
    case "fallbackObject":if(!fallback)fallback=field;break;
    case "finiteUnmodalLabel":if(!finite)finite=field;break;
    case "implicitMedicationObject":if(!implicit)implicit=field;break;
    case "directSiteObject":if(!direct)direct=field;break;
    case "directDose":if(!directDose)directDose=field;break;
    case "administrationDurationPrefix":if(!durationPrefix)durationPrefix=field;break;
    case "proceduralDurationPrefix":if(!proceduralDurationPrefix)proceduralDurationPrefix=field;break;
    case "routePhrase": {
      if (field.extension?.some(part => part.url !== "route" && part.url !== "text" ||
          hasFieldMetadata(part, part.url === "route" ? "valueCode" : "valueString"))) annotated = true;
      const route=field.extension?.find(part=>part.url==="route")?.valueCode;
      const text=field.extension?.find(part=>part.url==="text")?.valueString;
      if(route!==undefined&&text!==undefined)(routePhrases??={})[route]=text;
      break;
    }
    case "suppressActivityConcept":if(field.valueString)(activities??=[]).push(field.valueString);break;
    case "suppressSiteConcept":if(field.valueString)(sites??=[]).push(field.valueString);break;
    default: annotated = true; break;
    }
  }
  if(!locale?.valueCode)return undefined;
  const config: NonNullable<NonNullable<AdviceFrame["predicate"]["realizerConfig"]>["locales"]>[string] = {
    fallbackObject:fallback?.valueString,
    implicitMedicationObject:implicit?.valueBoolean,directSiteObject:direct?.valueBoolean,
    directDose:directDose?.valueBoolean,routePhrases,administrationDurationPrefix:durationPrefix?.valueString,
    proceduralDurationPrefix:proceduralDurationPrefix?.valueString,
    suppressActivityConcepts:activities,suppressSiteConcepts:sites};
  if (finite?.valueString !== undefined) config.finiteUnmodalLabel = finite.valueString;
  return annotated ? { locale: locale.valueCode, source: extension, config }
    : { locale: locale.valueCode, config };
}
function parseActionExtension(extension:FhirExtension):AdviceFrame|undefined {
  let lemma:FhirExtension|undefined,start:FhirExtension|undefined,end:FhirExtension|undefined,
    source:FhirExtension|undefined,force:FhirExtension|undefined,origin:FhirExtension|undefined,
    confidence:FhirExtension|undefined,polarity:FhirExtension|undefined,polaritySource:FhirExtension|undefined,
    modality:FhirExtension|undefined,relation:FhirExtension|undefined,relationCoding:FhirExtension|undefined,
    display:FhirExtension|undefined,semanticClass:FhirExtension|undefined,realizer:FhirExtension|undefined,
    sequence:FhirExtension|undefined,legacyFallback:FhirExtension|undefined,authoredOccurrence:FhirExtension|undefined;
  const args:AdviceArgument[]=[],codings:FhirCoding[]=[];
  let legacyActivities:string[]|undefined;
  let semanticComponents:AdviceFrame["predicate"]["semanticComponents"];
  let translations:Record<string,string>|undefined;
  let locales:NonNullable<AdviceFrame["predicate"]["realizerConfig"]>["locales"]|undefined;
  let sourceExtensions:FhirExtension[]|undefined;
  let codingSources: FhirExtension[] | undefined;
  const fields = extension.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    switch(field.url){
    case "predicateLemma":
      if(!lemma)lemma=field;
      if(hasFieldMetadata(field,"valueString"))(sourceExtensions??=[]).push(field);
      break;
    case "spanStart":
      if(!start)start=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;case "spanEnd":
      if(!end)end=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;
    case "sourceText":
      if (!source) {
        source = field;
        if (hasFieldMetadata(field, "valueString")) (sourceExtensions ??= []).push(field);
      }
      break;
    case "authoredOccurrenceId":
      if (!authoredOccurrence) {
        authoredOccurrence = field;
        if (hasFieldMetadata(field, "valueString")) (sourceExtensions ??= []).push(field);
      }
      break;
    case "force":
      if(!force)force=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;
    case "origin":
      if(!origin)origin=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;case "confidence":
      if(!confidence)confidence=field;
      if(hasFieldMetadata(field,"valueDecimal"))(sourceExtensions??=[]).push(field);
      break;
    case "polarity":
      if(!polarity)polarity=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;case "polaritySource":
      if(!polaritySource)polaritySource=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;
    case "modality":
      if(!modality)modality=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;
    case "relation":
      if(!relation)relation=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;
    case "relationCoding":
      if(!relationCoding)relationCoding=field;
      if(hasFieldMetadata(field,"valueCoding"))(sourceExtensions??=[]).push(field);
      break;
    case "predicateDisplay":
      if(!display)display=field;
      if(hasFieldMetadata(field,"valueString"))(sourceExtensions??=[]).push(field);
      break;case "semanticClass":
      if(!semanticClass)semanticClass=field;
      if(hasFieldMetadata(field,"valueString"))(sourceExtensions??=[]).push(field);
      break;
    case "predicateRealizer":
      if(!realizer)realizer=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;case "sequenceIndex":
      if(!sequence)sequence=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;
    case "argument":{const value=parseArgumentExtension(field);if(value)args.push(value);break;}
    case "predicateCoding": {
      const value = readCoding(field.valueCoding);
      if (value) {
        if (codingSources || hasFieldMetadata(field, "valueCoding")) {
          if (!codingSources) {
            codingSources = [];
            for (const coding of codings) codingSources.push({ url: "predicateCoding", valueCoding: coding });
          }
          codingSources.push(field);
        }
        codings.push(value);
      }
      break;
    }
    case "predicateTranslation": {
      const value = parseTranslationNode(field);
      if (value.locale && value.text) (translations ??= {})[value.locale] = value.text;
      if (value.source) (sourceExtensions ??= []).push(field);
      break;
    }
    case "predicateRealizerLocale": {
      const value = parseRealizerLocale(field);
      if (value) (locales ??= {})[value.locale] = value.config;
      if (!value || value.source) (sourceExtensions ??= []).push(field);
      break;
    }
    // Actual historically persisted locale annotations, not new grammar rules.
    case "predicateRealizerThaiFallbackObject":
    case "predicateRealizerThaiSuppressActivityConcept": {
      const fallback = field.url === "predicateRealizerThaiFallbackObject";
      if (fallback) { if (!legacyFallback) legacyFallback = field; }
      else if (field.valueString) (legacyActivities??=[]).push(field.valueString);
      // The normalized locale field owns both the value and its annotations.
      // Keeping a second active legacy field would let it override that owner.
      if (hasFieldMetadata(field, "valueString")) (sourceExtensions ??= []).push({
        url: "predicateRealizerLocale", extension: [
          { url: "locale", valueCode: "th" },
          { ...field, url: fallback ? "fallbackObject" : "suppressActivityConcept" },
        ],
      });
      break;
    }
    case "predicateComponent":{
      let role:FhirExtension|undefined,coding:FhirExtension|undefined,componentSource:FhirExtension[]|undefined;
      for(const part of field.extension??[])switch(part.url){
        case "role":
          if(!role)role=part;
          if(hasFieldMetadata(part,"valueCode"))(componentSource??=[]).push(part);
          break;
        case "coding":
          if(!coding)coding=part;
          if(hasFieldMetadata(part,"valueCoding")||hasCodingMetadata(part.valueCoding))(componentSource??=[]).push(part);
          break;
        default:(componentSource??=[]).push(part);break;
      }
      const value=role?.valueCode,code=readCoding(coding?.valueCoding);
      if((value==="activity"||value==="technique"||value==="target-state"||value==="target-site"||
        value==="target-object"||value==="operation"||value==="orientation"||value==="mechanism"||value==="situation")&&code?.system&&code.code)
        (semanticComponents??=[]).push({role:value,coding:code,...(field.id?{sourceId:field.id}:{}),
          ...(componentSource?{sourceExtensions:componentSource}:{})});
      else (sourceExtensions??=[]).push(field);
      break;
    }
    default:(sourceExtensions??=[]).push(field);break;
    }
  }
  if(!lemma?.valueString||start?.valueInteger===undefined||end?.valueInteger===undefined||(!source||(source.valueString===undefined&&source._valueString===undefined))||!force?.valueCode)return undefined;
  if(legacyFallback?.valueString||legacyActivities?.length){
    locales??={};locales.th={...locales.th,fallbackObject:legacyFallback?.valueString??locales.th?.fallbackObject,
      suppressActivityConcepts:legacyActivities?.length?legacyActivities:locales.th?.suppressActivityConcepts};
  }
  const predicate: AdviceFrame["predicate"] = {
    lemma:lemma.valueString,display:display?.valueString,i18n:translations,
    semanticClass:semanticClass?.valueString,realizer:realizer?.valueCode as AdviceFrame["predicate"]["realizer"],
    realizerConfig:locales?{locales}:undefined,codings
  };
  if (semanticComponents) predicate.semanticComponents = semanticComponents;
  const frame:AdviceFrame = {force:force.valueCode as AdviceForce,origin:origin?.valueCode as AdviceFrame["origin"],
    confidence:confidence?.valueDecimal,polarity:polarity?.valueCode as AdvicePolarity,
    polaritySource:polaritySource?.valueCode==="shared"?"shared":undefined,
    modality:modality?.valueCode as AdviceModality,relation:firstRelation(relationCoding?.valueCoding,relation?.valueCode),
    predicate,
    args,span:{start:start.valueInteger,end:end.valueInteger},sourceText:source.valueString??"",sequenceIndex:sequence?.valueInteger};
  if (authoredOccurrence?.valueString !== undefined) frame.authoredOccurrenceId = authoredOccurrence.valueString;
  if(extension.id!==undefined)frame.sourceId=extension.id;
  if(relationCoding?.valueCoding)frame.sourceRelationCoding=readCoding(relationCoding.valueCoding);
  if (codingSources) for (const field of codingSources) (sourceExtensions ??= []).push(field);
  if(sourceExtensions)frame.sourceExtensions=sourceExtensions;
  return importLegacyInstructionRelations(frame);
}

/** An incomplete interval has no typed span; retain each supplied wire endpoint. */
function retainIncompleteSpanFields(
  start: FhirExtension | undefined,
  end: FhirExtension | undefined,
  source: FhirExtension[] | undefined
): FhirExtension[] | undefined {
  if (start?.valueInteger !== undefined && end?.valueInteger !== undefined) return source;
  if (start && !hasFieldMetadata(start, "valueInteger")) (source ??= []).push(start);
  if (end && !hasFieldMetadata(end, "valueInteger")) (source ??= []).push(end);
  return source;
}

export function buildConditionExtension(condition: CanonicalInstructionCondition): FhirExtension {
  if ("operator" in condition) {
    const fields: FhirExtension[] = [{url: "operator", valueCode: condition.operator}];
    add(fields, valueString("text", condition.text));
    if (condition.span) {
      add(fields, valueInteger("spanStart", condition.span.start));
      add(fields, valueInteger("spanEnd", condition.span.end));
    }
    for (const operand of condition.operands) fields.push(buildConditionExtension(operand));
    addFieldSources(fields, condition.sourceExtensions);
    return {url: "condition", extension: fields};
  }
  const leaf = buildArgumentExtension(condition);
  const nested = leaf.extension ?? [];
  if (condition.aspect) nested.push({url: "aspect", valueCode: condition.aspect});
  if (condition.measurement) {
    const measurement = condition.measurement;
    const sourceIndex = nested.findIndex(field => field.url === "measurement");
    const source = sourceIndex >= 0 ? nested[sourceIndex] : undefined;
    const sourceText = source?.extension?.find(field => field.url === "text");
    const fields: FhirExtension[] = [
      { url: "name", valueString: measurement.name },
      { url: "operation", valueCode: measurement.operation },
      { url: "value", valueDecimal: measurement.value }
    ];
    // An imported display fallback is not a supplied primitive value.
    if (!source || sourceText?.valueString !== undefined)
      add(fields, valueString("text", measurement.text || undefined));
    add(fields, valueString("unit", measurement.unit));
    addFieldSources(fields, source?.extension);
    if (condition.measurementLabels) {
      const textIndex = fields.findIndex(field => field.url === "text");
      const text = fields[textIndex];
      let element = text?._valueString;
      const original = measurementPrimitiveLabels(element);
      for (const locale of Object.keys(condition.measurementLabels)) {
        const label = condition.measurementLabels[locale];
        if (original?.[locale] !== label) element = withPrimitiveTranslation(element, locale, label);
      }
      if (element !== text?._valueString) {
        const updated = { ...text, url: "text", _valueString: element };
        if (textIndex >= 0) fields[textIndex] = updated;
        else fields.push(updated);
      }
    }
    const node: FhirExtension = { ...source, url: "measurement", extension: fields };
    if (sourceIndex >= 0) nested[sourceIndex] = node;
    else nested.push(node);
  }
  return {...leaf, url: "condition", extension: nested};
}

function measurementPrimitiveLabels(element: FhirExtension["_valueString"]): Record<string, string> | undefined {
  let labels: Record<string, string> | undefined;
  for (const extension of element?.extension ?? []) {
    if (extension.url !== FHIR_TRANSLATION_EXTENSION_URL) continue;
    const { locale, content } = getTranslationParts(extension);
    if (locale && content) (labels ??= {})[locale] ??= content;
  }
  return labels;
}

export function parseConditionExtension(extension: FhirExtension): CanonicalInstructionCondition | undefined {
  const operator = extension.extension?.find(child => child.url === "operator")?.valueCode;
  if (operator === "all" || operator === "any" || operator === "not") {
    const operands: CanonicalInstructionCondition[] = [];
    let text: string | undefined, start: number | undefined, end: number | undefined;
    let sourceExtensions: FhirExtension[] | undefined;
    for (const field of extension.extension ?? []) {
      if (field.url === "text") {
        text ??= field.valueString;
        if (hasFieldMetadata(field, "valueString")) (sourceExtensions ??= []).push(field);
        continue;
      }
      if (field.url === "spanStart") {
        start ??= field.valueInteger;
        if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
        continue;
      }
      if (field.url === "spanEnd") {
        end ??= field.valueInteger;
        if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
        continue;
      }
      if (field.url === "operator") {
        if (hasFieldMetadata(field, "valueCode")) (sourceExtensions ??= []).push(field);
        continue;
      }
      if (field.url !== "condition") {
        (sourceExtensions ??= []).push(field);
        continue;
      }
      const child = parseConditionExtension(field);
      if (!child) return undefined;
      operands.push(child);
    }
    const source = { ...(text !== undefined ? {text} : {}),
      ...(start !== undefined && end !== undefined ? {span: {start, end}} : {}),
      ...(sourceExtensions ? {sourceExtensions} : {}) };
    if (operator === "not") return operands.length === 1 ? {...source, operator, operands: [operands[0]]} : undefined;
    return operands.length > 1 ? {...source, operator, operands} : undefined;
  }
  const aspect = extension.extension?.find(child => child.url === "aspect")?.valueCode;
  const leaf = parseArgumentExtension(aspect === "persists" || aspect === "worsens"
    ? {...extension, extension: extension.extension?.filter(child => child.url !== "aspect")} : extension);
  if (leaf?.role !== AdviceArgumentRole.Condition) return undefined;
  const condition: CanonicalInstructionCondition = {
    ...leaf, ...(aspect === "persists" || aspect === "worsens" ? {aspect} : {})
  };
  const node = extension.extension?.find(field => field.url === "measurement");
  if (node) {
    let name: string | undefined, operation: string | undefined, value: number | undefined;
    let unit: string | undefined, text: string | undefined;
    let labels: Record<string, string> | undefined, sawText = false;
    let retainSource = hasFieldMetadata(node, "extension");
    for (const field of node.extension ?? []) {
      switch (field.url) {
        case "name": name ??= field.valueString;
          retainSource ||= hasFieldMetadata(field, "valueString"); break;
        case "operation": operation ??= field.valueCode;
          retainSource ||= hasFieldMetadata(field, "valueCode"); break;
        case "value": value ??= field.valueDecimal;
          retainSource ||= hasFieldMetadata(field, "valueDecimal"); break;
        case "unit": unit ??= field.valueString;
          retainSource ||= hasFieldMetadata(field, "valueString"); break;
        case "text": text ??= field.valueString;
          if (!sawText) { sawText = true; labels = measurementPrimitiveLabels(field._valueString); }
          retainSource ||= hasFieldMetadata(field, "valueString"); break;
        default: retainSource = true;
      }
    }
    if (name !== undefined && value !== undefined &&
        (operation === "gt" || operation === "ge" || operation === "lt" ||
         operation === "le" || operation === "eq" || operation === "ne")) {
      condition.measurement = { kind: "measurement", name, operation, value,
        ...(unit !== undefined ? { unit } : {}), text: text ?? leaf.text };
      if (labels) condition.measurementLabels = labels;
      if (!retainSource && text !== undefined) {
        const source = condition.sourceExtensions?.filter(field => field !== node);
        condition.sourceExtensions = source?.length ? source : undefined;
      }
    }
  }
  return condition;
}

/** A singleton may move around repeated children. Keep occurrence order
 * within each group and never promote retained annotations to modeled data. */
export function isModeledConditionExtension(extension: FhirExtension): boolean {
  const condition = parseConditionExtension(extension);
  if (!condition) return false;
  const rebuilt = buildConditionExtension(condition);
  if (equalStructuredValues(extension, { ...rebuilt, url: extension.url })) return true;
  const fields = extension.extension, modeled = rebuilt.extension;
  if (!fields || !modeled) return false;
  if (!("operator" in condition) && (condition.sourceExtensions?.length ||
      condition.components?.some(part => part.sourceExtensions?.length) ||
      condition.quantity?.fieldMetadata || condition.quantity?.comparatorElement ||
      condition.quantity?.comparatorExtensions?.length)) return false;
  const annotated = (field: FhirExtension): boolean => {
    if (field.extension !== undefined)
      return !Array.isArray(field.extension) || hasFieldMetadata(field, "extension") || field.extension.some(annotated);
    const value = Object.keys(field).find(key => key.startsWith("value"));
    return !value || hasFieldMetadata(field, value) || hasCodingMetadata(field.valueCoding);
  };
  return !annotated(extension) && sameModeledConditionFields(fields, modeled);
}

function sameModeledConditionFields(fields: readonly FhirExtension[], modeled: readonly FhirExtension[]): boolean {
  if (fields.length !== modeled.length) return false;
  const byName = new Map<string, FhirExtension[]>();
  for (const field of modeled) {
    const group = byName.get(field.url);
    if (group) group.push(field);
    else byName.set(field.url, [field]);
  }
  for (let index = fields.length - 1; index >= 0; index--) {
    const field = fields[index];
    const expected = byName.get(field.url)?.pop();
    if (!expected) return false;
    if ((field.url === "condition" || field.url === "measurement") && field.extension && expected.extension) {
      if (!sameModeledConditionFields(field.extension, expected.extension)) return false;
    } else if (!equalStructuredValues(field, expected)) return false;
  }
  return true;
}

function parseGraphRelation(extension:FhirExtension):CanonicalInstructionRelation|undefined {
  let coding:FhirExtension|undefined,kind:FhirExtension|undefined,to:FhirExtension|undefined,from:FhirExtension|undefined,
    start:FhirExtension|undefined,end:FhirExtension|undefined,text:FhirExtension|undefined;
  let sourceExtensions:FhirExtension[]|undefined;
  let condition: CanonicalInstructionCondition | undefined;
  let conditionTiming: AdviceArgument | undefined;
  let restrictive: true | undefined;
  let alternativeCue: true | undefined;
  let targetBindingComplete: FhirExtension | undefined;
  let administrationTarget: FhirExtension | undefined;
  let administrationSource: FhirExtension | undefined;
  let implicit: FhirExtension | undefined;
  for(const field of extension.extension??[])switch(field.url){
    case "kindCoding":
      if(!coding)coding=field;
      if(hasFieldMetadata(field,"valueCoding"))(sourceExtensions??=[]).push(field);
      break;case "kind":
      if(!kind)kind=field;
      if(hasFieldMetadata(field,"valueCode"))(sourceExtensions??=[]).push(field);
      break;
    case "toActionIndex":
      if(!to)to=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;case "fromActionIndex":
      if(!from)from=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;
    case "spanStart":
      if(!start)start=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;case "spanEnd":
      if(!end)end=field;
      if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);
      break;
    case "text":
      if(!text)text=field;
      if(hasFieldMetadata(field,"valueString"))(sourceExtensions??=[]).push(field);
      break;
    case "implicit":
      implicit ??= field;
      if (hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "administrationTarget":
      administrationTarget ??= field;
      if (hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "administrationSource":
      administrationSource ??= field;
      if (hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "alternativeCue":
      if (field.valueBoolean === true) alternativeCue = true;
      if (field.valueBoolean !== true || hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "restrictive":
      if (field.valueBoolean === true) restrictive = true;
      if (field.valueBoolean !== true || hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "targetBindingComplete":
      targetBindingComplete ??= field;
      if (hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "conditionTiming": {
      const argument = conditionTiming ? undefined : parseArgumentExtension(field);
      if (argument?.role === AdviceArgumentRole.Activity && argument.relation ||
          argument?.role === AdviceArgumentRole.Time && (argument.relation || argument.clockAlternatives?.length ||
            argumentEventTiming(argument) ||
            argument.normalized && /^(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9](?:\.[0-9]+)?)?$/.test(argument.normalized)))
        conditionTiming = argument;
      else (sourceExtensions ??= []).push(field);
      break;
    }
    case "condition": {
      const predicate = condition ? undefined : parseConditionExtension(field);
      if (predicate) condition = predicate;
      else (sourceExtensions ??= []).push(field);
      break;
    }
    default:(sourceExtensions??=[]).push(field);break;
  }
  const value=coding?.valueCoding;
  const relation=getGraphRelationByCoding(value)??firstRelation(undefined,kind?.valueCode);
  if(!relation||to?.valueInteger===undefined)return undefined;
  sourceExtensions = retainIncompleteSpanFields(start, end, sourceExtensions);
  return {kind:relation,...(value ? {sourceKindCoding:readCoding(value)} : {}),fromActionIndex:from?.valueInteger,toActionIndex:to.valueInteger,text:text?.valueString,
    ...(condition ? { condition } : {}),
    ...(restrictive ? { restrictive } : {}),
    ...(alternativeCue ? { alternativeCue } : {}),
    ...(conditionTiming ? { conditionTiming } : {}),
    ...(targetBindingComplete?.valueBoolean !== undefined ? { targetBindingComplete: targetBindingComplete.valueBoolean } : {}),
    ...(administrationTarget?.valueBoolean === true ? { administrationTarget: true as const } : {}),
    ...(administrationSource?.valueBoolean === true ? { administrationSource: true as const } : {}),
    ...(implicit?.valueBoolean !== undefined ? { implicit: implicit.valueBoolean } : {}),
    ...(extension.id !== undefined ? {sourceId:extension.id} : {}),
    ...(sourceExtensions ? {sourceExtensions} : {}),
    span:start?.valueInteger!==undefined&&end?.valueInteger!==undefined?{start:start.valueInteger,end:end.valueInteger}:undefined};
}
function parseGraphSourceSpan(extension: FhirExtension): CanonicalInstructionConnector | undefined {
  let start: FhirExtension | undefined, end: FhirExtension | undefined, text: FhirExtension | undefined;
  let sourceExtensions: FhirExtension[] | undefined;
  let tokens: number[] | undefined;
  let administrationModifier: CanonicalSourceSpan["administrationModifier"];
  let coordination: CanonicalSourceSpan["coordination"];
  let left: FhirExtension | undefined, right: FhirExtension | undefined, explicit: FhirExtension | undefined;
  let owner: FhirExtension | undefined, row: FhirExtension | undefined, activity: FhirExtension | undefined;
  for (const field of extension.extension ?? []) {
    let valueKey: string | undefined;
    switch (field.url) {
      case "start": start ??= field; valueKey = "valueInteger"; break;
      case "end": end ??= field; valueKey = "valueInteger"; break;
      case "text": text ??= field; valueKey = "valueString"; break;
      case "administrationModifier":
        if (extension.url==="opaque" && (field.valueCode==="adjacent"||field.valueCode==="comma")) { administrationModifier=field.valueCode; valueKey="valueCode"; }
        break;
      case "tokenIndex":
        if (field.valueInteger !== undefined) (tokens ??= []).push(field.valueInteger);
        valueKey = "valueInteger";
        break;
      case "cadenceActivityArgumentIndex": if (!activity) { activity = field; continue; } break;
      case "opaqueLeftActionIndex": if (!owner) { owner = field; continue; } break;
      case "rightInstructionIndex": if (!row) { row = field; continue; } break;
      case "leftActionIndex": if (!left) { left = field; continue; } break;
      case "rightActionIndex": if (!right) { right = field; continue; } break;
      case "explicitRight": if (!explicit) { explicit = field; continue; } break;
      case "coordination":
        if (field.valueCode === "conjunction" || field.valueCode === "disjunction") {
          coordination ??= field.valueCode;
          valueKey = "valueCode";
        }
        break;
    }
    if (!valueKey || hasFieldMetadata(field, valueKey)) (sourceExtensions ??= []).push(field);
  }
  if (start?.valueInteger === undefined || end?.valueInteger === undefined || text?.valueString === undefined)
    return undefined;
  const span: CanonicalInstructionConnector = { start: start.valueInteger, end: end.valueInteger, text: text.valueString };
  if (administrationModifier) span.administrationModifier = administrationModifier;
  if (tokens) span.tokenIndices = tokens;
  if (coordination) span.coordination = coordination;
  // A partial or unrelated extension is retained data, not half an edge.
  if (left || right || explicit) {
    if (extension.url === "connector" && coordination && left?.valueInteger !== undefined &&
        right?.valueInteger !== undefined && left.valueInteger !== right.valueInteger &&
        Number.isInteger(left.valueInteger) && left.valueInteger >= 0 &&
        Number.isInteger(right.valueInteger) && right.valueInteger >= 0)
      span.actionEndpoints = { leftActionIndex: left.valueInteger, rightActionIndex: right.valueInteger,
        ...(explicit?.valueBoolean === true ? { explicitRight: true as const } : {}) };
    if (left && (!span.actionEndpoints || hasFieldMetadata(left, "valueInteger"))) (sourceExtensions ??= []).push(left);
    if (right && (!span.actionEndpoints || hasFieldMetadata(right, "valueInteger"))) (sourceExtensions ??= []).push(right);
    if (explicit && (!span.actionEndpoints?.explicitRight || hasFieldMetadata(explicit, "valueBoolean")))
      (sourceExtensions ??= []).push(explicit);
  }
  if (owner || row) {
    if (extension.url === "connector" && coordination && !span.actionEndpoints &&
        owner?.valueInteger !== undefined && row?.valueInteger !== undefined &&
        Number.isInteger(owner.valueInteger) && owner.valueInteger >= 0 &&
        Number.isInteger(row.valueInteger) && row.valueInteger >= 0)
      span.opaqueEndpoints = { leftActionIndex: owner.valueInteger, rightInstructionIndex: row.valueInteger };
    if (owner && (!span.opaqueEndpoints || hasFieldMetadata(owner, "valueInteger"))) (sourceExtensions ??= []).push(owner);
    if (row && (!span.opaqueEndpoints || hasFieldMetadata(row, "valueInteger"))) (sourceExtensions ??= []).push(row);
  }
  if (activity) {
    if (extension.url === "connector" && coordination === "conjunction" && !span.actionEndpoints && !span.opaqueEndpoints &&
        activity.valueInteger !== undefined && Number.isInteger(activity.valueInteger) && activity.valueInteger >= 0)
      span.cadenceActivityArgumentIndex = activity.valueInteger;
    if (span.cadenceActivityArgumentIndex === undefined || hasFieldMetadata(activity, "valueInteger"))
      (sourceExtensions ??= []).push(activity);
  }
  if (extension.id !== undefined) span.sourceId = extension.id;
  if (sourceExtensions) span.sourceExtensions = sourceExtensions;
  return span;
}
function parseGraphCoverage(extension: FhirExtension): CanonicalInstructionCoverage | undefined {
  let known: FhirExtension | undefined, opaque: FhirExtension | undefined,
    ratio: FhirExtension | undefined, complete: FhirExtension | undefined;
  let sourceExtensions: FhirExtension[] | undefined;
  const fields = extension.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    let valueKey: string | undefined;
    switch (field.url) {
      case "understoodCharacters": known ??= field; valueKey = "valueInteger"; break;
      case "opaqueCharacters": opaque ??= field; valueKey = "valueInteger"; break;
      case "ratio": ratio ??= field; valueKey = "valueDecimal"; break;
      case "complete": complete ??= field; valueKey = "valueBoolean"; break;
    }
    if (!valueKey || hasFieldMetadata(field, valueKey)) (sourceExtensions ??= []).push(field);
  }
  if (known?.valueInteger === undefined || opaque?.valueInteger === undefined ||
      ratio?.valueDecimal === undefined || complete?.valueBoolean === undefined) return undefined;
  const coverage: CanonicalInstructionCoverage = {
    understoodCharacters: known.valueInteger,
    opaqueCharacters: opaque.valueInteger,
    ratio: ratio.valueDecimal,
    complete: complete.valueBoolean
  };
  if (extension.id !== undefined) coverage.sourceId = extension.id;
  if (sourceExtensions) coverage.sourceExtensions = sourceExtensions;
  return coverage;
}

/** Project a real change to the current clinical review status. The source
 * graph, Amount, Time, annotations and sibling extensions remain untouched. */
export function projectFollowUpStatus(graph: FhirExtension, pending: boolean): FhirExtension {
  const fields = graph.extension;
  if (!fields) return graph;
  const index = fields.findIndex(field => field.url === "primaryOwnership");
  const owner = fields[index], children = owner?.extension;
  if (!children?.some(field => field.url === "resolved" && field.valueBoolean === true)) return graph;
  const position = children.findIndex(field => field.url === "unresolvedFollowUpDose");
  if (position >= 0 && children[position].valueBoolean === pending) return graph;
  const active = children.slice();
  if (position < 0) active.push({ url: "unresolvedFollowUpDose", valueBoolean: pending });
  else active[position] = { ...children[position], valueBoolean: pending };
  const updated = fields.slice();
  updated[index] = { ...owner, extension: active };
  return { ...graph, extension: updated };
}

function parsePrimaryOwnership(extension: FhirExtension): CanonicalInstructionGraph["primaryOwnership"] {
  let unresolvedFollowUpDose: boolean | undefined, instructionOnly: boolean | undefined;
  let resolved: FhirExtension | undefined, administration: FhirExtension | undefined,
    doseAction: FhirExtension | undefined, doseArgument: FhirExtension | undefined,
    dosePreparation: FhirExtension | undefined, daypart: FhirExtension | undefined;
  let sourceExtensions: FhirExtension[] | undefined;
  for (const field of extension.extension ?? []) switch (field.url) {
    case "resolved":
      if (!resolved) resolved = field;
      if (hasFieldMetadata(field, "valueBoolean")) (sourceExtensions ??= []).push(field);
      break;
    case "unresolvedFollowUpDose":
      if (typeof field.valueBoolean === "boolean" && unresolvedFollowUpDose === undefined)
        unresolvedFollowUpDose = field.valueBoolean;
      if (typeof field.valueBoolean !== "boolean" || hasFieldMetadata(field, "valueBoolean"))
        (sourceExtensions ??= []).push(field);
      break;
    case "instructionOnly":
      if (typeof field.valueBoolean === "boolean" && instructionOnly === undefined) instructionOnly = field.valueBoolean;
      if (field.valueBoolean !== true || hasFieldMetadata(field, "valueBoolean"))
        (sourceExtensions ??= []).push(field);
      break;
    case "administrationActionIndex":
      if (!administration) administration = field;
      if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      break;
    case "doseActionIndex":
      if (!doseAction) doseAction = field;
      if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      break;
    case "doseArgumentIndex":
      if (!doseArgument) doseArgument = field;
      if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      break;
    case "clockDaypartArgumentIndex":
      if (!daypart && Number.isInteger(field.valueInteger) && field.valueInteger! >= 0) daypart = field;
      else { (sourceExtensions ??= []).push(field); break; }
      if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      break;
    case "dosePreparation":
      if (!dosePreparation) dosePreparation = field;
      if (hasFieldMetadata(field, "valueCode") || field.valueCode !== "amount" && field.valueCode !== "theme")
        (sourceExtensions ??= []).push(field);
      break;
    default: (sourceExtensions ??= []).push(field); break;
  }
  if (resolved?.valueBoolean !== true) return undefined;
  const ownership: NonNullable<CanonicalInstructionGraph["primaryOwnership"]> = {};
  if (extension.id !== undefined) ownership.sourceId = extension.id;
  if (sourceExtensions) ownership.sourceExtensions = sourceExtensions;
  if (unresolvedFollowUpDose !== undefined) ownership.unresolvedFollowUpDose = unresolvedFollowUpDose;
  if (administration?.valueInteger !== undefined) ownership.administrationActionIndex = administration.valueInteger;
  if (instructionOnly && doseAction === undefined &&
      doseArgument === undefined && !unresolvedFollowUpDose) ownership.instructionOnly = true;
  if (doseAction?.valueInteger !== undefined && doseArgument?.valueInteger !== undefined) {
    ownership.dose = { actionIndex: doseAction.valueInteger, argumentIndex: doseArgument.valueInteger };
    if (dosePreparation?.valueCode === "amount" || dosePreparation?.valueCode === "theme")
      ownership.dose.preparation = dosePreparation.valueCode;
    if (daypart) ownership.dose.clockDaypartArgumentIndex = daypart.valueInteger;
  } else if (daypart && (ownership.sourceExtensions?.indexOf(daypart) ?? -1) < 0) {
    (ownership.sourceExtensions ??= []).push(daypart);
  }
  return ownership;
}

/** One traversal per known graph/action/argument node. Repeated children retain
 * order, first scalar fields retain ownership, and unknown metadata remains
 * outside interpreted clinical meaning. No indexed heap copies or cached
 * input identities are needed to read the same mutable external input again.
 * Infer the complete input array so a union of R5/R6 arrays retains its own
 * element types until the existing URL discriminator selects this graph. */
export function parseInstructionGraphExtension<T extends readonly Pick<FhirExtension,"url">[]>(extensions:T|undefined):CanonicalInstructionGraph|undefined {
  let graph:FhirExtension|undefined,sourceOffset:FhirExtension|undefined;
  if (extensions) for (let index = 0; index < extensions.length; index++) {
    const item = extensions[index];
    if (item.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL) { graph = item as FhirExtension; break; }
  }
  if(!graph)return undefined;
  const actions: AdviceFrame[] = [];
  let relations: CanonicalInstructionRelation[] | undefined;
  let opaque: CanonicalSourceSpan[] | undefined;
  let connectors: CanonicalInstructionConnector[] | undefined;
  let parts:CanonicalInstructionGraph["sourceParts"];
  let coverage:FhirExtension|undefined,start:FhirExtension|undefined,end:FhirExtension|undefined,
    ownership:FhirExtension|undefined,sourceProjection:FhirExtension|undefined,
    source:FhirExtension|undefined,locale:FhirExtension|undefined,sourceExtensions:FhirExtension[]|undefined;
  const fields = graph.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    switch(field.url){
    case "action":{const action=parseActionExtension(field);if(action)actions.push(action);break;}
    case "graphRelation": {
      const relation = parseGraphRelation(field);
      if (relation) (relations ??= []).push(relation);
      else (sourceExtensions ??= []).push(field);
      break;
    }
    case "opaque": case "connector": {
      const span = parseGraphSourceSpan(field);
      if (span) (field.url === "opaque" ? (opaque ??= []) : (connectors ??= [])).push(span);
      else (sourceExtensions ??= []).push(field);
      break;
    }
    case "coverage":if(!coverage)coverage=field;break;
    case "primaryAdministrationStart":
      if (!start) {
        start = field;
        if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      }
      break;
    case "sourcePart":{
      let start:number|undefined,end:number|undefined,textOffset:number|undefined,extra:FhirExtension[]|undefined;
      for(const f of field.extension??[]){
        if(f.url==="start"&&start===undefined)start=f.valueInteger;
        else if(f.url==="end"&&end===undefined)end=f.valueInteger;
        else if(f.url==="textOffset"&&textOffset===undefined)textOffset=f.valueInteger;
        else {(extra??=[]).push(f);continue;}
        if(hasFieldMetadata(f,"valueInteger"))(extra??=[]).push(f);
      }
      if(start===undefined||end===undefined||textOffset===undefined)(sourceExtensions??=[]).push(field);
      else (parts??=[]).push({start,end,textOffset,...(field.id===undefined?{}:{sourceId:field.id}),...(extra?{sourceExtensions:extra}:{})});
      break;
    }
    case "sourceOffset":
      if (!sourceOffset) {sourceOffset=field;if(hasFieldMetadata(field,"valueInteger"))(sourceExtensions??=[]).push(field);}
      break;
    case "primaryAdministrationEnd":
      if (!end) {
        end = field;
        if (hasFieldMetadata(field, "valueInteger")) (sourceExtensions ??= []).push(field);
      }
      break;
    case "primaryOwnership":if(!ownership)ownership=field;break;
    case "sourceText":
      if (!source) {
        source = field;
        if (hasFieldMetadata(field, "valueString")) (sourceExtensions ??= []).push(field);
      }
      break;
    case "sourceProjectionVerified":
      if (!sourceProjection) {
        sourceProjection = field;
        if (field.valueBoolean !== false || hasFieldMetadata(field, "valueBoolean"))
          (sourceExtensions ??= []).push(field);
      }
      break;
    case "sourceLocale":
      if (!locale) {
        locale = field;
        if (hasFieldMetadata(field, "valueCode")) (sourceExtensions ??= []).push(field);
      }
      break;
    default:(sourceExtensions??=[]).push(field);
  }
  }
  if (!actions.length && !opaque && (start?.valueInteger === undefined || end?.valueInteger === undefined)) return undefined;
  const parsedCoverage = coverage ? parseGraphCoverage(coverage) : undefined;
  if (coverage && !parsedCoverage) (sourceExtensions ??= []).push(coverage);
  const parsedOwnership = ownership ? parsePrimaryOwnership(ownership) : undefined;
  if (ownership && !parsedOwnership) (sourceExtensions ??= []).push(ownership);
  sourceExtensions = retainIncompleteSpanFields(start, end, sourceExtensions);
  const result: CanonicalInstructionGraph = {
    actions,
    primaryAdministrationSpan: start?.valueInteger !== undefined && end?.valueInteger !== undefined
      ? { start: start.valueInteger, end: end.valueInteger } : undefined,
    relations,
    opaqueSpans: opaque,
    connectorSpans: connectors,
    coverage: parsedCoverage,
    sourceText: source?.valueString ?? "",
    ...(parts?{sourceParts:parts}:{}),
    ...(sourceOffset?.valueInteger===undefined?{}:{sourceOffset:sourceOffset.valueInteger}),
    sourceLocale: locale?.valueCode
  };
  if (sourceExtensions) result.sourceExtensions = sourceExtensions;
  if (parsedOwnership) result.primaryOwnership = parsedOwnership;
  if (sourceProjection?.valueBoolean === false) result.sourceProjectionVerified = false;
  if (graph.id !== undefined) result.sourceId = graph.id;
  return result;
}
