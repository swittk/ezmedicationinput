import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "../instruction-graph-fhir";
import { TIMING_ACTIVITY_WINDOW_EXTENSION_URL } from "../fhir";
/**
 * Direct CanonicalCourse -> R5 writer.
 *
 * Native clinical fields write the R5 dosage once. Only facts R5 cannot hold
 * go into the existing typed R5 retention extension. The extension spelling
 * stays compatible with saved client data; it is NOT an intermediate R6
 * dosage/course used to obtain the R5 result.
 */
import type {
  FhirDosage,
  FhirExtension,
  EzDosage,
  EzCourseMetadata,
  FhirR6Dosage,
  FhirR6DosageStep,
  FhirR6DoseAndRate,
  CanonicalSigClause,
} from "../types";
import type { CanonicalCourse, CanonicalAdministration, CanonicalMeasure } from "../canonical/course";
import { administrationHasAmountFacts, courseNeedsAuthoredHeader } from "../canonical/course";
import type { FhirProjectionOptions } from "../fhir";
import {
  administrationToR5,
  writeAdministrationDoseAllocation,
  stageMetadataToWire,
  courseMetadataToWire,
  safetyToWire,
} from "./canonical-course";
import { cloneStructuredValue, equalStructuredValues } from "../stable-structure";
import { getStandardDoseUnitCoding } from "../maps";
import { getQuantityDurationUnit } from "../unit-lexicon";
import { simpleQuantityForR5 } from "../fhir-quantity-operator";
import {
  DOSAGE_DETAILS_R5_URL,
  R5_EXPRESSION_SLOT_SOURCE_URL,
  DOSAGE_RETAINED_R5_SEQUENCE_URL,
  conditionToR6,
  getDosageCondition,
  r5ConditionBaseline,
  r5SafetyBaseline,
  compactProjectionFingerprint,
  offsetCadenceFingerprint,
  attachR5RetainedRow,
  createR5EmptyCourseCarrier,
  withDosageEditProvenance,
  getDosageSourceTextAgreement,
  retainedSourceProjectionFingerprint, dosageHasAgreedSourceText, isCompactSourceAgreementMarker,
  getDosageSourceTextFingerprint,
  type DosageSourceTextBaseline,
  r5StepMetadata,
  type CompactCourseRow,
  type ComponentDeltaBaseline,
} from "../dosage-course";
import type { EzCourseStep, FhirR6Extension, FhirR6DosageInstruction, FhirR6DoseLimit } from "../types";
import type { CanonicalStage } from "../canonical/course";
import { administrationFromR5, stageFromFields, amountFromWire, administrationFromR6, boundaryFromR6, safetyFromWire, doseLimitFromWire, measureFromWire, removeLiftedPartialMaximumMirrors } from "./canonical-course";
import { hashStructuredValue } from "../stable-structure";
import { COURSE_CYCLE_COUNT_EXTENSION_URL, getCourseCycleCount, setCourseCycleCount, getCourseTrackCycles } from "../dosage-course";
import { FHIR_TRANSLATION_EXTENSION_URL, getPrimitiveTranslations } from "../fhir-translations";
import { R6_DRAFT_STEPS_SOURCE_URL, retainedDraftStepIndices } from "./canonical-course";
import { quantityFromR5, quantityForR5, getQuantityComparator } from "../fhir-quantity-operator";
import { DOSAGE_RECONCILIATION_SOURCE_URL, DOSAGE_RECONCILIATION_WARNING_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, compactCourseMarker, decodeR5RetainedFields, encodeR5RetainedFields, matchingProjectionFingerprint, matchesOffsetCadence, matchesDosageProjectionFingerprint, dosageTextFingerprint, getFreshDoseSource, getDosageSourceProjectionFingerprint, DOSAGE_RENDERED_INSTRUCTION_R5_URL, isRenderedInstructionMarker, hasUnrecognizedEditMetadata, localReconciliationSource, retainedCourseStepSource, executablePhaseMetadata, equivalentProjection, r6StepMetadata, reconcileR5SafetySnapshot, retainedDoseRateMatches, decodeCourseDetails, sourceWithoutNestedHistory, retainField, liveDosageProjection, getDosageAlternativeChoice, getDosageExcludedDates, type DosageAlternativeChoice } from "../dosage-course";

/** A compiler already supplies unit names; only projection adds standard
 * vocabulary coding. Existing source codes remain authoritative. */
function coded(q: CanonicalMeasure | undefined, compiled: boolean): CanonicalMeasure | undefined {
  if (!q || !compiled) return q;
  const coding = getStandardDoseUnitCoding(q.unit);
  return coding
    ? { ...q, ...coding, ...(q.system ? { system: q.system } : {}), ...(q.code ? { code: q.code } : {}) }
    : q;
}
/** Retain only missing fields. Ordinary rows never allocate a second complete
 * external administration or reverse-project a row merely to compare it. */
function retentionForAdministration(
  a: CanonicalAdministration,
  row: EzDosage,
  editable: boolean,
  fresh: boolean
): Pick<CompactCourseRow, "component" | "baseline" | "timingOffsets"> {
  const raw = a.provenance?.format === "r6" ? (a.provenance.data as FhirR6Dosage) : a.provenance?.retained;
  const expandedSource = a.provenance?.format === "r5" ? (a.provenance.data as EzDosage) : undefined;
  const originalCondition = raw?.condition ?? expandedSource?.condition;
  const conditionContext = a.predicate ? {
    locale: a.syntax?.instructionGraph?.sourceLocale,
    text: a.syntax?.rawText || (a.text ?? row.text),
    extension: row.extension ?? raw?.extension ?? expandedSource?.extension
  } : row;
  const condition =
    originalCondition !== undefined &&
    equalStructuredValues(getDosageCondition({ condition: originalCondition }), a.predicate)
      ? originalCondition
      : a.predicate
      ? [conditionToR6(a.predicate, conditionContext)]
      : undefined;
  const safety = safetyToWire(
    a.safety,
    raw?.safety ?? expandedSource?.safety,
    a.limits,
    !!a.syntax && (!a.provenance || a.provenance.format === "syntax")
  );
  const rawSite = raw?.site;
  // A source CodeableReference may carry independent IDs/extensions, but its
  // known concept/reference are controlled by the current native facts. Do
  // not restore known fields merely because the original object had them.
  const concept = rawSite ? a.target : row.site;
  const site = rawSite || concept || a.siteReference
    ? { ...rawSite, ...(concept ? { concept } : {}),
        ...(a.siteReference ? { reference: a.siteReference } : {}) }
    : undefined;
  if (site) {
    if (!concept) delete site.concept;
    if (!a.siteReference) delete site.reference;
  }
  const recurrence = a.schedule?.recurrence;
  const component: Partial<FhirR6Dosage> = {};
  const baseline: ComponentDeltaBaseline = {};
  let changed = false;
  if (editable) {
    if (condition?.length) row.condition = condition;
    if (safety) row.safety = safety;
    if (a.siteReference) row.siteReference = a.siteReference;
  }
  const predicate = r5ConditionBaseline(row);
  const regeneratedCondition = row.condition ?? (predicate ? [conditionToR6(predicate, conditionContext)] : undefined);
  if (!equalStructuredValues(condition, regeneratedCondition)) {
    component.condition = condition;
    baseline.condition = compactProjectionFingerprint(predicate);
    changed = true;
  }
  const regeneratedSafety = row.safety ?? r5SafetyBaseline(row);
  // Editable R5 exposes both maxima and lifted safety. Strict period
  // maxima can also carry limit Element metadata on the Ratio itself. Keep
  // an edit baseline for that authored metadata even when fully projected:
  // deleting the live Ratio must retire its source, not erase its history.
  // Fresh R5 duration labels acquire standard coding on R6 projection. Keep
  // an authored uncoded R6 period in the same source delta as other fields
  // that the plain Ratio cannot distinguish on re-import.
  if ((editable && safety) || !equalStructuredValues(safety, regeneratedSafety) ||
      safety?.doseLimit?.some(limit => limit.id !== undefined || Boolean(limit.extension?.length) ||
        limit.period && !limit.period.system && !limit.period.code && getQuantityDurationUnit(limit.period))) {
    // The editable external safety and its saved edit baseline have separate
    // owners. A live Quantity edit must not rewrite the retained comparison.
    component.safety = editable ? cloneStructuredValue(safety) : safety;
    baseline.safety = compactProjectionFingerprint(
      row.safety === undefined ? regeneratedSafety : r5SafetyBaseline(row));
    changed = true;
  }
  const regeneratedSite =
    row.site || row.siteReference
      ? {
          ...(row.site ? { concept: row.site } : {}),
          ...(row.siteReference ? { reference: row.siteReference } : {}),
        }
      : undefined;
  if (site && !equalStructuredValues(site, regeneratedSite)) {
    component.site = site;
    baseline.site = compactProjectionFingerprint({ concept: row.site, reference: row.siteReference });
    changed = true;
  }
  const timingOffsets =
    recurrence && (recurrence.startOffset !== undefined || recurrence.endOffset !== undefined)
      ? {
          ...(recurrence.startOffset !== undefined
            ? { startOffset: simpleQuantityForR5(recurrence.startOffset) }
            : {}),
          ...(recurrence.endOffset !== undefined
            ? { endOffset: simpleQuantityForR5(recurrence.endOffset) }
            : {}),
        }
      : undefined;
  if (timingOffsets) baseline.timing = offsetCadenceFingerprint(row.timing);
  let retained: FhirR6DoseAndRate[] | undefined;
  let fingerprints: NonNullable<ComponentDeltaBaseline["doseAndRate"]> | undefined;
  const compiled = !!a.syntax && (!a.provenance || a.provenance.format === "syntax");
  for (let index = 0; index < (a.amounts?.length ?? 0); index++) {
    const value = a.amounts![index];
    const projected = row.doseAndRate?.[index];
    if (editable && projected && (value.expression || value.rateExpression)) {
      if (value.expression) projected.doseExpression = value.expression;
      if (value.rateExpression) projected.rateExpression = value.rateExpression;
    }
    const hasDose = !!(value.expression || value.quantity?.comparator ||
      value.range?.low?.comparator || value.range?.high?.comparator);
    const hasRate = !!(
      value.rateExpression ||
      value.rate?.comparator || value.rateRange?.low?.comparator || value.rateRange?.high?.comparator ||
      value.rateRatio?.denominator?.comparator || value.rateRatio?.numerator?.comparator === "~"
    );
    if ((hasDose || hasRate) && !retained) {
      retained = [];
      fingerprints = [];
      for (let previous = 0; previous < index; previous++) {
        const earlier = a.amounts![previous];
        retained.push({
          ...(earlier.provenance?.id ? { id: String(earlier.provenance.id) } : {}),
          ...(earlier.role ? { type: earlier.role } : {}),
        });
        const prior = row.doseAndRate?.[previous];
        fingerprints.push({
          ...(prior?.doseQuantity || prior?.doseRange ? { dose: compactProjectionFingerprint({
            doseQuantity: prior.doseQuantity, doseRange: prior.doseRange,
          }) } : {}),
          ...(prior?.rateQuantity || prior?.rateRange || prior?.rateRatio ? { rate: compactProjectionFingerprint({
            rateQuantity: prior.rateQuantity, rateRange: prior.rateRange, rateRatio: prior.rateRatio,
          }) } : {}),
        });
      }
    }
    if (!retained) continue;
    retained.push({
      ...(value.provenance?.id ? { id: String(value.provenance.id) } : {}),
      ...(value.role ? { type: value.role } : {}),
      ...(value.expression ? { doseExpression: value.expression } : {}),
      ...(value.quantity?.comparator ? { doseQuantity: simpleQuantityForR5(coded(value.quantity, compiled)) } : {}),
      ...(value.range?.low?.comparator || value.range?.high?.comparator
        ? { doseRange: projected?.doseRange } : {}),
      ...(value.rateExpression ? { rateExpression: value.rateExpression } : {}),
      ...(value.rate?.comparator ? { rateQuantity: simpleQuantityForR5(coded(value.rate, compiled)) } : {}),
      ...(value.rateRange?.low?.comparator || value.rateRange?.high?.comparator
        ? { rateRange: projected?.rateRange } : {}),
      ...(value.rateRatio?.denominator?.comparator || value.rateRatio?.numerator?.comparator === "~"
        ? {
            rateRatio: {
              ...value.rateRatio,
              numerator: coded(value.rateRatio.numerator, compiled),
              // Ratio.denominator is SimpleQuantity in both wire versions.
              // Keep the current native qualifier through its extension codec;
              // permissive source spelling must not make strict output invalid.
              denominator: simpleQuantityForR5(coded(value.rateRatio.denominator, compiled)),
            },
          }
        : {}),
    });
    fingerprints!.push({
      ...(projected?.extension?.some(item => item.url === R5_EXPRESSION_SLOT_SOURCE_URL)
        ? { expressionSlot: true } : {}),
      ...(editable && value.expression ? { doseExpression: compactProjectionFingerprint(value.expression) } : {}),
      ...(editable && value.rateExpression ? { rateExpression: compactProjectionFingerprint(value.rateExpression) } : {}),
      ...(hasDose || projected?.doseQuantity || projected?.doseRange
        ? {
            dose: compactProjectionFingerprint({
              doseQuantity: projected?.doseQuantity,
              doseRange: projected?.doseRange,
            }),
          }
        : {}),
      ...(hasRate || projected?.rateQuantity || projected?.rateRange || projected?.rateRatio
        ? {
            rate: compactProjectionFingerprint({
              rateQuantity: projected?.rateQuantity,
              rateRange: projected?.rateRange,
              rateRatio: projected?.rateRatio,
            }),
          }
        : {}),
    });
  }
  if (retained) {
    component.doseAndRate = retained;
    baseline.doseAndRate = fingerprints;
    changed = true;
  }
  return changed || timingOffsets
    ? { ...(changed ? { component } : {}), ...(timingOffsets ? { timingOffsets } : {}), baseline }
    : {};
}
/** A standalone source component uses the same native facts and retained-field
 * writer as a complete course, without inventing surrounding stages. */
export function projectNativeR5Administration(
  administration: CanonicalAdministration,
  sequence: number | undefined,
  options?: FhirProjectionOptions,
  currentSyntax?: CanonicalSigClause
): FhirDosage {
  const row = administrationToR5(administration, sequence, options, currentSyntax);
  const delta = retentionForAdministration(administration, row, false, Boolean(currentSyntax));
  if (delta.component || delta.timingOffsets)
    attachR5RetainedRow(row, { rowIndex: 0, sequence: sequence ?? 1, stepCount: 1, ...delta });
  return row;
}

/** Detach a structured R5 modifier marker without emitting non-JSON optional
 * fields. A missing optional property and an explicit undefined are identical
 * in FHIR, but in-memory consumers cannot validate the latter as JSON.
 * Recurses only for emitted course/activity markers, not ordinary single dosages.
 * @param value Source FHIR marker or nested datatype value.
 */
function cloneDefinedExtensionValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(part => cloneDefinedExtensionValue(part)) as T;
  if (value === null || typeof value !== "object") return value;
  const result = { ...value };
  for (const key of Object.keys(result) as (keyof T)[]) {
    if (result[key] === undefined) delete result[key];
    else result[key] = cloneDefinedExtensionValue(result[key]);
  }
  return result;
}

/** Normalize emitted course and activity-timing markers without touching
 * unfamiliar user-provided extensions. Ordinary R5 dosages cost only
 * cheap presence checks for these known semantic markers.
 * @param rows New FHIR dosage rows owned by the bridge.
 */
export function normalizeEmittedSemanticMarkers(rows: FhirDosage[], keepExtendedSource = false): FhirDosage[] {
  let output = rows;
  for (let index = 0; index < rows.length; index++) {
    const source = rows[index];
    const course = source.modifierExtension?.some(extension => extension.url === DOSAGE_DETAILS_R5_URL);
    const activity = source.timing?.repeat?.extension?.some(extension =>
      extension.url === TIMING_ACTIVITY_WINDOW_EXTENSION_URL);
    if (!course && !activity) continue;
    // Only known emitted markers need JSON-normalized copies. The extended
    // preview may retain its original source annotations, so detach just
    // those rows rather than deep-cloning an entire returned course.
    if (keepExtendedSource) {
      if (output === rows) output = rows.slice();
      output[index] = { ...source };
    }
    const row = output[index];
    if (course) {
      row.modifierExtension = row.modifierExtension?.map(extension =>
        extension.url === DOSAGE_DETAILS_R5_URL
          ? cloneDefinedExtensionValue(extension) : extension
      );
    }
    const repeat = row.timing?.repeat;
    if (activity && repeat) {
      row.timing = { ...row.timing, repeat: {
        ...repeat,
        extension: repeat.extension?.map(extension =>
          extension.url === TIMING_ACTIVITY_WINDOW_EXTENSION_URL
            ? cloneDefinedExtensionValue(extension) : extension)
      } };
    }
  }
  return output;
}

/** Native course metadata is serialized once into its FINAL R5 extension
 * header. Step/member loops write direct rows and their local retained fields.
 * No R6 object is built, flattened, imported, or used as an adapter input. */
export function projectNativeR5Course(
  course: CanonicalCourse,
  options?: FhirProjectionOptions,
  editable = false,
  freshlyCompiled = false,
  attachInstruction = true,
  strictPreview = false,
  suppliedRows?: readonly (FhirDosage | EzDosage)[],
  deferSourceProvenance = false
): { dosages: EzDosage[]; course: EzCourseMetadata; strictDosages?: FhirDosage[];
  sourceBaselines?: readonly (DosageSourceTextBaseline | undefined)[] } {
  const header = courseMetadataToWire(course);
  let cycleMembers: Set<number> | undefined;
  if (course.trackCycles?.length) {
    cycleMembers = new Set();
    for (const cycle of course.trackCycles) for (const member of cycle.members) cycleMembers.add(member);
  }
  const headerCovered = course.instruction !== undefined &&
    (course.provenance?.sourceTextAgreed === true || course.provenance?.format === "syntax");
  if (headerCovered && header.extension?.length && course.stages.some(stage => stage.administrations.length)) {
    // The existing instruction baseline owns header coverage in R5. Do not
    // duplicate its compact native proof in retained shared-course metadata.
    const kept = header.extension.filter(marker => !isCompactSourceAgreementMarker(marker) ||
      marker.extension?.length !== 3 ||
      !marker.extension.some(field => field.url === "sourceAgreement" && field.valueBoolean === false) ||
      !marker.extension.some(field => field.url === "sourceTextAgreed" && field.valueBoolean === true) ||
      !dosageHasAgreedSourceText({ text: course.instruction, extension: [marker] }));
    if (kept.length) header.extension = kept;
    else delete header.extension;
  }
  const sourceAgreement = course.provenance?.format !== "r6" && course.provenance?.sourceTextVerified !== false &&
    (course.provenance?.sourceTextVerified === true || course.instruction === undefined ||
      !courseNeedsAuthoredHeader(course, course.instruction));
  let rowSources: Array<DosageSourceTextBaseline | undefined> | undefined;
  const hasHeader = Object.keys(header).length > 0;
  let hasAdministrations = false, hasSourceText = false;
  const steps: Omit<FhirR6DosageStep, "component">[] = [];
  const emptySteps: NonNullable<EzCourseMetadata["step"]> = [];
  const metadata: NonNullable<EzCourseMetadata["step"]> = [];
  let needsBridge = hasHeader,
    contextRequired = !!(course.cycleInterval || course.safety || header.modifierExtension?.length);
  for (let i = 0; i < course.stages.length; i++) {
    const stage = course.stages[i],
      fields = stageMetadataToWire(stage);
    steps.push(fields);
    // An implicit successor still depends on its original predecessor.
    // Sequence alone cannot retain that membership after a row is removed.
    if (i > 0 && !stage.start) needsBridge = true;
    if (Object.keys(fields).length || !stage.administrations.length) {
      // The editable list owns explicitly retained empty stages, including
      // fieldless ones. Keep their identity so absence can mean deletion.
      metadata.push({ sequence: i + 1, ...r5StepMetadata(fields) });
      needsBridge = true;
    }
    if (stage.administrations.length) hasAdministrations = true;
    else {
      emptySteps.push({ sequence: i + 1, ...fields });
      needsBridge = true;
      contextRequired = true;
    }
    // Once a retained profile is required, do not keep inspecting every
    // subsequent administration merely to rediscover the same Boolean fact.
    if (needsBridge) continue;
    for (const a of stage.administrations) {
      if (
        a.predicate ||
        a.limits ||
        a.safety ||
        a.siteReference ||
        a.phaseOriginIssue ||
        a.schedule?.recurrence?.startOffset ||
        a.schedule?.recurrence?.endOffset
      )
        needsBridge = true;
      const site = a.provenance?.format === "r6"
        ? (a.provenance.data as FhirR6Dosage).site : a.provenance?.retained?.site;
      if (site) for (const field in site) {
        if (field !== "concept") { needsBridge = true; break; }
      }
      if (needsBridge) break;
      for (const value of a.amounts ?? [])
        if (
          value.expression ||
          value.rateExpression ||
          value.quantity?.comparator || value.range?.low?.comparator || value.range?.high?.comparator ||
          value.rate?.comparator || value.rateRange?.low?.comparator || value.rateRange?.high?.comparator ||
          value.rateRatio?.denominator?.comparator || value.rateRatio?.numerator?.comparator === "~"
        ) {
          needsBridge = true;
          break;
        }
      if (needsBridge) break;
    }
  }
  const retainedHeader = {
    ...(hasHeader ? { course: header } : {}),
    ...(emptySteps.length ? { emptyStep: emptySteps } : {}),
  };
  const context = hasHeader || emptySteps.length ? compactProjectionFingerprint(retainedHeader) : undefined;
  const rows: EzDosage[] = [];
  let strictRows: FhirDosage[] | undefined;
  let labelsCompatible = true, previousLabel: number | undefined;
  let restoredLabels: Array<{ row: EzDosage; strict: EzDosage; source: FhirExtension; ordinal: number }> | undefined;
  for (let stageIndex = 0; stageIndex < course.stages.length; stageIndex++) {
    const stage = course.stages[stageIndex],
      step = steps[stageIndex];
    const hasStep = Object.keys(step).length > 0;
    let stageLabel: number | undefined;
    for (const a of stage.administrations) {
      const rowIndex = rows.length;
      const originalRow = a.provenance?.format === "r5" ? a.provenance.data as EzDosage : undefined;
      const sourceClocks = a.provenance?.sourceHasStructuredClocks,
        sourceEvents = a.provenance?.sourceHasStructuredEvents,
        sourceSite = a.provenance?.sourceHasStructuredSite,
        // A fresh measured row already gets its own baseline when the
        // final course header is written. The generated label establishes
        // text coverage for later export, never clinical replay authority.
        sourceCovered = a.provenance?.sourceTextAgreed === true &&
          !(freshlyCompiled && a.provenance.format === "syntax" && a.syntax &&
            !a.syntax.instructionGraph && !a.syntax.leftovers.length && administrationHasAmountFacts(a)),
        sourceAgreed = sourceCovered && !administrationHasAmountFacts(a);
      const originalAgreement = sourceAgreed ? true :
        (originalRow?.text !== undefined && !dosageHasAgreedSourceText(originalRow) ||
          a.text !== undefined && a.syntax?.instructionGraph?.actions.length) &&
          !administrationHasAmountFacts(a) ? false :
        !deferSourceProvenance && originalRow && a.provenance?.sourceTextVerified !== undefined
          ? getDosageSourceTextAgreement(originalRow, false) : undefined;
      if (sourceClocks !== undefined || sourceEvents !== undefined || sourceSite !== undefined || sourceCovered ||
          !deferSourceProvenance && (originalAgreement === false || sourceAgreement && a.provenance?.format === "r6")) {
        rowSources ??= [];
        rowSources[rowIndex] = { sourceAgreement: sourceAgreed || (originalAgreement !== false &&
          !(sourceAgreement && a.provenance?.format === "r6") && sourceAgreement),
          ...(sourceCovered ? { sourceTextAgreed: true,
            textFingerprint: getDosageSourceTextFingerprint(a.provenance!.data),
            projectionFingerprint: !administrationHasAmountFacts(a)
              ? retainedSourceProjectionFingerprint(a.provenance!.data) : undefined } : {}),
          ...(sourceClocks !== undefined ? { sourceHasStructuredClocks: sourceClocks } : {}),
          ...(sourceEvents !== undefined ? { sourceHasStructuredEvents: sourceEvents } : {}),
          ...(sourceSite !== undefined ? { sourceHasStructuredSite: sourceSite } : {}),
          ...(originalRow ? { textFingerprint: getDosageSourceTextFingerprint(originalRow) } : {}) };
      }
      let strict: EzDosage =
        suppliedRows?.[rowIndex] ??
        administrationToR5(a, stageIndex + 1, options, freshlyCompiled ? a.syntax : undefined,
          a.sourceMember !== undefined && cycleMembers?.has(a.sourceMember));
      if (suppliedRows?.[rowIndex] &&
          (a.doseAllocation !== undefined || (a.targetCount ?? 1) > 1)) {
        strict = Object.assign({}, strict);
        writeAdministrationDoseAllocation(strict, a);
      }
      const retainedSequence = strict.extension?.find(
        (e) => e.url === DOSAGE_RETAINED_R5_SEQUENCE_URL
      );
      // Source labels and generated dense labels must form the same ordered
      // partition. Decide once for the whole course during this existing row
      // pass; a partial restoration must never split one stage into two.
      const label = retainedSequence?.valueDecimal ?? stageIndex + 1;
      if (labelsCompatible) {
        if (!Number.isInteger(label) || stageLabel !== undefined && stageLabel !== label ||
            previousLabel !== undefined && label <= previousLabel) labelsCompatible = false;
        else stageLabel = label;
      }
      if (retainedSequence?.valueDecimal !== undefined && label !== stageIndex + 1)
        delete strict._sequence; // Its complete companion remains on the source carrier.
      else if (retainedSequence?._valueDecimal !== undefined && strict._sequence === undefined &&
          (retainedSequence.valueDecimal !== undefined || stageIndex === 0))
        strict._sequence = retainedSequence._valueDecimal;
      let hasExpressions = false;
      // Only dual strict/editable previews need this classification. A
      // requested single R5 output must not scan amounts for an unused flag.
      if (strictPreview && editable)
        for (const value of a.amounts ?? [])
          if (value.expression || value.rateExpression) {
            hasExpressions = true;
            break;
          }
      const distinct =
        strictPreview &&
        editable &&
        Boolean(
          hasExpressions || a.predicate || a.safety || a.limits || a.siteReference || a.excludedDates?.length
        );
      let row: EzDosage = strict;
      if (distinct) {
        if (!strictRows) strictRows = rows.slice();
        row = Object.assign({}, strict);
        if (hasExpressions) row.doseAndRate = strict.doseAndRate?.map((entry) => Object.assign({}, entry));
      }
      // Date exclusions are an editable row field even without retained
      // course metadata. Only the editable copy receives the lifted value.
      if (editable && a.excludedDates?.length) row.excludedDates = a.excludedDates;
      const missingContext = a.missingContexts;
      let contextAnnotations: FhirExtension[] | undefined;
      if (strict.modifierExtension?.length) {
        let remaining: FhirExtension[] | undefined;
        for (let index = 0; index < strict.modifierExtension.length; index++) {
          const e = strict.modifierExtension[index];
          if (e.url !== DOSAGE_DETAILS_R5_URL) { remaining?.push(e); continue; }
          if (a.provenance?.format === "r6" || a.provenance?.retained?.modifierExtension !== undefined)
            (contextAnnotations ??= []).push(e);
          remaining ??= strict.modifierExtension.slice(0, index);
        }
        // This output's bridge is rebuilt from live facts. In particular,
        // clearing its last retained field must retire the previous marker.
        if (remaining) {
          strict.modifierExtension = remaining.length ? remaining : undefined;
          if (row !== strict) row.modifierExtension = strict.modifierExtension;
        }
      }
      if (needsBridge || missingContext?.length || contextAnnotations) {
        const common = {
          rowIndex,
          sequence: stageIndex + 1,
          stepCount: course.stages.length,
          ...(hasStep ? { step } : {}),
          ...(context
            ? {
                context,
                ...(contextRequired ? { contextRequired } : {}),
                ...(rowIndex === 0 ? retainedHeader : {}),
              }
            : {}),
          ...(missingContext?.length ? { missingContext } : {}),
        };
        const write = (target: EzDosage, extended: boolean) => {
          const delta = retentionForAdministration(a, target, extended, freshlyCompiled);
          // The compact missingContext values own current reasons. Retain the
          // original native modifier only for its Element/child annotations;
          // reimport does not derive executable reasons from this snapshot.
          if (contextAnnotations)
            (delta.component ??= {}).modifierExtension = contextAnnotations;
          if (
            hasStep ||
            delta.component ||
            delta.timingOffsets ||
            context ||
            course.stages.length > 1 ||
            missingContext?.length
          )
            attachR5RetainedRow(target, { ...common, ...delta });
        };
        if (distinct) write(strict, false);
        write(row, editable);
      }
      if (row.text !== undefined) hasSourceText = true;
      rows.push(row);
      strictRows?.push(strict);
      if (labelsCompatible && retainedSequence?.valueDecimal !== undefined && label !== stageIndex + 1)
        (restoredLabels ??= []).push({ row, strict, source: retainedSequence, ordinal: stageIndex + 1 });
    }
    if (stageLabel !== undefined) previousLabel = stageLabel;
  }
  if (labelsCompatible && restoredLabels) {
    const labels = new Map<number, number>();
    for (const { row, strict, source, ordinal } of restoredLabels) {
      row.sequence = strict.sequence = source.valueDecimal!;
      if (source._valueDecimal !== undefined) row._sequence = strict._sequence = source._valueDecimal;
      labels.set(ordinal, source.valueDecimal!);
    }
    // Public metadata addresses the emitted R5 labels; the compact carrier
    // keeps its dense stage ordinal for native grouping.
    for (const step of metadata) step.sequence = labels.get(step.sequence) ?? step.sequence;
  }
  if (!rows.length && (course.stages.length || course.instruction !== undefined || hasHeader))
    rows.push(createR5EmptyCourseCarrier(header, steps, course.instruction));
  const instruction = attachInstruction ? course.instruction : undefined;
  // A caller that owns final semantic normalization writes these markers once
  // after that normalization. Standalone projections retain local authority.
  const writeProvenance = !deferSourceProvenance && hasAdministrations &&
    (instruction !== undefined || !sourceAgreement && hasSourceText || rowSources !== undefined);
  const dosages = writeProvenance
    ? withDosageEditProvenance(rows, instruction, sourceAgreement, rowSources, headerCovered) : rows;
  const strictDosages = strictRows
    ? writeProvenance ? withDosageEditProvenance(strictRows, instruction, sourceAgreement, rowSources, headerCovered) : strictRows
    : dosages;
  return {
    dosages,
    ...(strictPreview ? { strictDosages } : {}),
    ...(deferSourceProvenance && rowSources ? { sourceBaselines: rowSources } : {}),
    course: {
      ...header,
      ...(course.instruction !== undefined ? { renderedInstruction: course.instruction } : {}),
      ...(metadata.length ? { step: metadata } : {}),
    },
  };
}

/**
 * R5 live rows and retained R5 profile -> native clinical course.
 *
 * Rows are imported directly. Retained external source fragments are decoded
 * only where a corresponding live slot still owns them. No synthetic R6
 * instruction/dosage is built to get back to the internal clinical model.
 */











/** Each local warning list has one membership index. Repeated source rows
 * cannot turn warning de-duplication into an O(rows × warnings) scan. */
const warningMembership = new WeakMap<string[], Set<string>>();
function addWarning(warnings: string[], warning: string): void {
  let known = warningMembership.get(warnings);
  if (!known) warningMembership.set(warnings, (known = new Set(warnings)));
  if (!known.has(warning)) {
    known.add(warning);
    warnings.push(warning);
  }
}
/** A translation describes its authored wording, while unrelated primitive
 * annotations still belong to the current header slot. Callers retain the
 * displaced wording and complete companion in the existing source envelope. */
function removeInstructionTranslations(header: Omit<FhirR6DosageInstruction, "step">): boolean {
  if (!header._renderedInstruction?.extension?.some(item => item.url === FHIR_TRANSLATION_EXTENSION_URL))
    return false;
  const { extension, ...annotations } = header._renderedInstruction;
  const current = extension!.filter(item => item.url !== FHIR_TRANSLATION_EXTENSION_URL);
  if (current.length) header._renderedInstruction = { ...annotations, extension: current };
  else if (Object.keys(annotations).length) header._renderedInstruction = annotations;
  else delete header._renderedInstruction;
  return true;
}
function courseFromFields(
  fields: Omit<FhirR6DosageInstruction, "step">,
  stages: CanonicalStage[],
  headerAgreement?: boolean,
  headerCovered = false,
  membersCovered = false
): CanonicalCourse {
  let contextIssue: CanonicalCourse["contextIssue"];
  let sourceTextVerified: boolean | undefined = headerAgreement;
  for (const stage of stages)
    for (const a of stage.administrations) {
      if (a.contextIssue === "conflicting-course-phase") contextIssue = a.contextIssue;
      else if (a.contextIssue && !contextIssue) contextIssue = a.contextIssue;
      if (headerAgreement === undefined && a.provenance?.sourceTextVerified === false) sourceTextVerified = false;
      if (membersCovered && a.text !== undefined && a.provenance) a.provenance.sourceTextAgreed = true;
    }
  const cycleCount=getCourseCycleCount(fields);
  const course:CanonicalCourse={
    kind:"course",stages,instruction:fields.renderedInstruction,
    cycleInterval:measureFromWire(fields.repeatCycle),
    cycleCount:cycleCount??undefined,
    trackCycles:getCourseTrackCycles(fields),
    safety:safetyFromWire(fields.safety,true),provenance:{format:"r5",data:fields}
  };
  // Set an optional typed scalar directly instead of creating spread
  // fragments/descriptors on every imported course in the ES6 build.
  if(cycleCount===null)course.cycleCountUnresolved=true;
  if(contextIssue)course.contextIssue=contextIssue;
  if(sourceTextVerified!==undefined)course.provenance!.sourceTextVerified=sourceTextVerified;
  if (fields.renderedInstruction !== undefined && (headerCovered ||
      dosageHasAgreedSourceText({ text: fields.renderedInstruction, extension: fields.extension })))
    course.provenance!.sourceTextAgreed = true;
  return course;
}
function extensionFields(course: CanonicalCourse): FhirR6Extension[] {
  return (course.provenance?.data.extension as FhirR6Extension[] | undefined) ?? [];
}
function withExtensions(course: CanonicalCourse, extension: FhirR6Extension[]): CanonicalCourse {
  return {
    ...course,
    provenance: {
      ...course.provenance,
      format: course.provenance?.format ?? "r5",
      data: { ...course.provenance?.data, extension },
    },
  };
}
function withReconciliationWarnings(course: CanonicalCourse, warnings: readonly string[]): CanonicalCourse {
  if (!warnings.length) return course;
  const original = extensionFields(course),
    known = new Set<string>();
  for (const e of original)
    if (e.url === DOSAGE_RECONCILIATION_WARNING_URL && e.valueString) known.add(e.valueString);
  let next: FhirR6Extension[] | undefined;
  for (const text of warnings)
    if (!known.has(text)) {
      known.add(text);
      (next ??= original.slice()).push({ url: DOSAGE_RECONCILIATION_WARNING_URL, valueString: text });
    }
  return next ? withExtensions(course, next) : course;
}
function withPreservedSourceExtension(
  course: CanonicalCourse,
  source: FhirExtension | undefined
): CanonicalCourse {
  if (!source) return course;
  const original = extensionFields(course);
  for (const e of original) if (equalStructuredValues(e, source)) return course;
  return withExtensions(course, [...original, source]);
}
/** Index retained source identities once, then confirm exact equality only
 * within a hash bucket. A source list must not rescan every previous source
 * for each row; hash collisions never authorize discarding distinct data. */
function withReconciliationSources(
  course: CanonicalCourse,
  sources: readonly FhirR6Extension[]
): CanonicalCourse {
  if (!sources.length) return course;
  const existing = extensionFields(course);
  const buckets = new Map<number, FhirR6Extension[]>();
  for (const marker of existing) {
    if (marker.url !== DOSAGE_RECONCILIATION_SOURCE_URL || marker.extension?.length !== 1) continue;
    const source = marker.extension[0],
      key = hashStructuredValue(source);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = []));
    bucket.push(source);
  }
  let next: FhirR6Extension[] | undefined;
  for (const source of sources) {
    const key = hashStructuredValue(source);
    let bucket = buckets.get(key),
      found = false;
    for (const before of bucket ?? [])
      if (equalStructuredValues(before, source)) {
        found = true;
        break;
      }
    if (found) continue;
    if (!bucket) buckets.set(key, (bucket = []));
    bucket.push(source);
    (next ??= existing.slice()).push({ url: DOSAGE_RECONCILIATION_SOURCE_URL, extension: [source] });
  }
  return next ? withExtensions(course, next) : course;
}
function withMissingCourseContext(
  a: CanonicalAdministration,
  contexts: readonly string[]
): CanonicalAdministration {
  if (!contexts.length) return a;
  const missing = a.missingContexts?.length ? [...a.missingContexts] : [];
  if (missing.length) {
    const known = new Set(missing);
    for (const context of contexts) if (!known.has(context)) {
      known.add(context);
      missing.push(context);
    }
  } else missing.push(...contexts);
  let conflict = a.contextIssue === "conflicting-course-phase";
  for (const context of missing)
    if (context === "conflicting-phase") {
      conflict = true;
      break;
    }
  return {
    ...a,
    missingContexts: missing,
    contextIssue: conflict ? "conflicting-course-phase" : "missing-course-context",
  };
}
const CONFLICTING_PHASE_CONTEXT = "conflicting-phase";

/** Field-local restoration: a dose edit cannot erase a separate rate, nor
 * can a stale retained expression resurrect a dosage the clinician removed. */
function restoreComponentDelta(
  row: EzDosage,
  local: CompactCourseRow,
  warnings: string[],
  sourceContext: boolean
): {
  dosage: CanonicalAdministration;
  superseded: boolean;
} {
  const fresh = administrationFromR5(row, sourceContext),
    delta = local.component;
  let superseded = false;
  if (!delta && !local.timingOffsets) return { dosage: fresh, superseded };
  const retained: Partial<FhirR6Dosage> = {};
  if (delta?.modifierExtension?.length) {
    // Current external modifiers remain live. The compact row-profile marker
    // is a storage owner, while retained native context annotations are
    // rebuilt against the separately imported current missingContext facts.
    const modifiers: FhirR6Extension[] = [];
    for (const item of row.modifierExtension ?? [])
      if (item.url !== DOSAGE_DETAILS_R5_URL) modifiers.push(item);
    modifiers.push(...delta.modifierExtension);
    retained.modifierExtension = modifiers;
  }
  if (delta?.condition !== undefined) {
    if (
      row.condition === undefined &&
      local.baseline?.condition === compactProjectionFingerprint(r5ConditionBaseline(row))
    ) {
      fresh.predicate = getDosageCondition({ condition: delta.condition });
      retained.condition = delta.condition;
    } else if (
      !equalStructuredValues(
        row.condition ?? (fresh.predicate ? [conditionToR6(fresh.predicate, row)] : undefined),
        delta.condition
      )
    ) {
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 condition was superseded by an edited R5 predicate; original condition preserved as source provenance."
      );
    }
  }
  if (local.timingOffsets) {
    if (matchesOffsetCadence(row.timing, local.baseline?.timing))
      fresh.schedule = {
        ...fresh.schedule,
        recurrence: {
          ...fresh.schedule?.recurrence,
          startOffset: quantityFromR5(local.timingOffsets.startOffset),
          endOffset: quantityFromR5(local.timingOffsets.endOffset),
        },
      };
    else {
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 period offsets were superseded by an edited R5 timing; original R6 values remain available as source provenance."
      );
    }
  }
  if (delta?.safety) {
    const safety = reconcileR5SafetySnapshot(row, delta.safety, local.baseline?.safety);
    // Reconciliation can deliberately remove the final limit. Apply that
    // empty result too, otherwise the lifted mirror remains active.
    fresh.safety = safetyFromWire(safety);
    fresh.limits = safety?.doseLimit?.map(doseLimitFromWire);
    if (safety) retained.safety = safety;
    removeLiftedPartialMaximumMirrors(fresh, row, safety);
    if (!equalStructuredValues(safety, delta.safety)) {
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 safety was superseded by edited R5 limits or safety fields; original safety retained as source provenance."
      );
    }
  }
  if (delta?.site) {
    const referenceCleared =
      delta.site.reference &&
      Object.prototype.hasOwnProperty.call(row, "siteReference") &&
      row.siteReference === undefined;
    // The unmarked legacy writer fingerprinted only the R5 concept. A live
    // reference field still owns its replacement or explicit clearing.
    const unchanged =
      local.baseline?.site ===
      compactProjectionFingerprint({ concept: row.site, reference: row.siteReference }) ||
      local.countScope === undefined && !Object.prototype.hasOwnProperty.call(row, "siteReference") &&
      local.baseline?.site === compactProjectionFingerprint(row.site);
    if (!referenceCleared && unchanged) {
      fresh.target = fresh.target ? { ...delta.site.concept, ...fresh.target } : delta.site.concept;
      fresh.siteReference = fresh.siteReference
        ? { ...delta.site.reference, ...fresh.siteReference }
        : delta.site.reference;
      retained.site = delta.site;
    } else if (
      !equalStructuredValues(
        {
          ...(fresh.target ? { concept: fresh.target } : {}),
          ...(fresh.siteReference ? { reference: fresh.siteReference } : {}),
        },
        delta.site
      )
    ) {
      // The wrapper's metadata is independent of the editable concept and
      // reference. Keep it active without reviving either superseded value.
      retained.site = { ...delta.site, concept: fresh.target, reference: fresh.siteReference };
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 site values were superseded by an edited R5 site; original values remain source provenance."
      );
    }
  }
  if (delta?.doseAndRate) {
    const matched = retainedDoseRateMatches(delta.doseAndRate, row.doseAndRate ?? [], local.baseline?.doseAndRate);
    const used = new Set<number>();
    let supersededExpression = false,
      supersededQuantity = false;
    for (let i = 0; i < (fresh.amounts?.length ?? 0); i++) {
      const entry = fresh.amounts![i],
        sourceIndex = matched.get(i);
      if (sourceIndex === undefined) continue;
      used.add(sourceIndex);
      const old = delta.doseAndRate[sourceIndex];
      if (!old) continue;
      const baseline = local.baseline?.doseAndRate?.[sourceIndex];
      const live = row.doseAndRate?.[i];
      const expressionSlot = baseline?.expressionSlot
        ? live?.extension?.find(item => item.url === R5_EXPRESSION_SLOT_SOURCE_URL) : undefined;
      const unchangedDose = !!(
        baseline?.dose !== undefined &&
        (old.doseExpression || old.doseQuantity?.comparator || old.doseRange) &&
        baseline.dose ===
          compactProjectionFingerprint({
            doseQuantity: simpleQuantityForR5(live?.doseQuantity),
            doseRange: live?.doseRange,
          })
      );
      const unchangedRate = !!(
        baseline?.rate !== undefined &&
        (old.rateExpression ||
          old.rateQuantity?.comparator || old.rateRange ||
          old.rateRatio?.numerator?.comparator === "~" || getQuantityComparator(old.rateRatio?.denominator)) &&
        baseline.rate ===
          compactProjectionFingerprint({
            rateQuantity: simpleQuantityForR5(live?.rateQuantity),
            rateRange: live?.rateRange,
            rateRatio: live?.rateRatio,
          })
      );
      if (
        !unchangedDose &&
        old.doseExpression &&
        equalStructuredValues(entry.expression, old.doseExpression) &&
        (entry.quantity || entry.range)
      ) {
        delete entry.expression;
        supersededExpression = true;
      }
      if (
        !unchangedRate &&
        old.rateExpression &&
        equalStructuredValues(entry.rateExpression, old.rateExpression) &&
        (entry.rate || entry.rateRange || entry.rateRatio)
      ) {
        delete entry.rateExpression;
        supersededExpression = true;
      }
      if (old.doseExpression) {
        if (unchangedDose && baseline?.doseExpression === undefined &&
            !Object.prototype.hasOwnProperty.call(live, "doseExpression"))
          entry.expression = expressionSlot
            ? expressionSlot.extension?.find(item => item.url === "doseExpression")?.valueExpression
            : old.doseExpression;
        if (!equalStructuredValues(entry.expression, old.doseExpression)) supersededExpression = true;
      }
      if (old.doseQuantity?.comparator) {
        if (
          unchangedDose &&
          !entry.expression &&
          (!entry.quantity ||
            equalStructuredValues(simpleQuantityForR5(entry.quantity), simpleQuantityForR5(old.doseQuantity)))
        )
          entry.quantity = old.doseQuantity;
        else {
          if (
            entry.expression &&
            equalStructuredValues(simpleQuantityForR5(entry.quantity), simpleQuantityForR5(old.doseQuantity))
          )
            delete entry.quantity;
          if (!equalStructuredValues(entry.quantity, old.doseQuantity)) supersededQuantity = true;
        }
      }
      // A changed live Range owns its current endpoints. Its complete
      // original metadata remains inactive source, even when only an
      // annotation-only endpoint was removed.
      if (old.doseRange && !unchangedDose && !equalStructuredValues(live?.doseRange, old.doseRange) ||
          old.rateRange && !unchangedRate && !equalStructuredValues(live?.rateRange, old.rateRange))
        supersededQuantity = true;
      if (old.rateExpression) {
        if (unchangedRate && baseline?.rateExpression === undefined &&
            !Object.prototype.hasOwnProperty.call(live, "rateExpression"))
          entry.rateExpression = expressionSlot
            ? expressionSlot.extension?.find(item => item.url === "rateExpression")?.valueExpression
            : old.rateExpression;
        if (!equalStructuredValues(entry.rateExpression, old.rateExpression))
          supersededExpression = true;
      }
      if (old.rateQuantity?.comparator) {
        if (
          unchangedRate &&
          !entry.rateExpression &&
          (!entry.rate ||
            equalStructuredValues(simpleQuantityForR5(entry.rate), simpleQuantityForR5(old.rateQuantity)))
        )
          entry.rate = old.rateQuantity;
        else {
          if (
            entry.rateExpression &&
            equalStructuredValues(simpleQuantityForR5(entry.rate), simpleQuantityForR5(old.rateQuantity))
          )
            delete entry.rate;
          if (!equalStructuredValues(entry.rate, old.rateQuantity)) supersededQuantity = true;
        }
      }
      if (old.rateRatio && (old.rateRatio.numerator?.comparator === "~" || getQuantityComparator(old.rateRatio.denominator))) {
        if (unchangedRate && !entry.rateExpression) {
          if (old.rateRatio.numerator?.comparator === "~") entry.rateRatio = {
            ...entry.rateRatio, numerator: old.rateRatio.numerator,
          };
        } else {
          const oldR5 = { ...old.rateRatio, numerator: quantityForR5(old.rateRatio.numerator) };
          if (
            equalStructuredValues(live?.rateRatio, oldR5) &&
            (entry.rateExpression || entry.rate || entry.rateRange)
          )
            delete entry.rateRatio;
          if (!equalStructuredValues(entry.rateRatio, old.rateRatio)) supersededQuantity = true;
        }
      }
      // A strict R5 expression-only slot needs an extension to satisfy
      // ele-1. Consume its duplicate generated annotation. A carrier displaced
      // by current structured fields stays intact only as inert source history.
      const extensions = entry.provenance?.extension as FhirExtension[] | undefined;
      if (extensions?.length && (old.doseExpression || old.rateExpression)) {
        const restored = { url: R5_EXPRESSION_SLOT_SOURCE_URL, extension: [
          ...(old.doseExpression ? [{ url: "doseExpression", valueExpression: old.doseExpression }] : []),
          ...(old.rateExpression ? [{ url: "rateExpression", valueExpression: old.rateExpression }] : [])
        ] };
        const kept: FhirExtension[] = [];
        let changed = false;
        for (const item of extensions) {
          if (equalStructuredValues(item, restored)) {
            changed = true;
          } else if (item === expressionSlot && (
            !equalStructuredValues(item.extension?.find(child => child.url === "doseExpression")?.valueExpression, entry.expression) ||
            !equalStructuredValues(item.extension?.find(child => child.url === "rateExpression")?.valueExpression, entry.rateExpression)
          )) {
            kept.push({ url: DOSAGE_RECONCILIATION_SOURCE_URL, extension: [item] });
            changed = true;
          } else kept.push(item);
        }
        if (changed) {
          entry.provenance = { ...entry.provenance };
          if (kept.length) entry.provenance.extension = kept;
          else delete entry.provenance.extension;
        }
      }
    }
    for (let i = 0; i < delta.doseAndRate.length; i++)
      if (!used.has(i)) {
        const old = delta.doseAndRate[i];
        if (old.doseExpression || old.rateExpression) supersededExpression = true;
        if (
          old.doseQuantity?.comparator || old.doseRange ||
          old.rateQuantity?.comparator || old.rateRange ||
          old.rateRatio?.numerator?.comparator === "~" || getQuantityComparator(old.rateRatio?.denominator)
        )
          supersededQuantity = true;
      }
    if (supersededExpression) {
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 dose/rate expressions superseded by edited R5 dose fields were preserved only as inert source provenance."
      );
    }
    if (supersededQuantity) {
      superseded = true;
      addWarning(
        warnings,
        "Retained R6 dose/rate Quantity comparators or dose/rate ranges superseded by edited R5 fields were preserved only as inert source provenance."
      );
    }
  }
  if (Object.keys(retained).length)
    fresh.provenance!.retained = retained;
  return { dosage: fresh, superseded };
}

/** Decode the edit baseline once. Each child is visited exactly once;
 * first-occurrence semantics match the persisted marker contract, including
 * malformed/undefined fields. This is source metadata, not new parsing. */
function instructionBaseline(marker: FhirExtension | undefined): {
  instruction: string | undefined;
  hasInstruction: boolean;
  directFingerprints: boolean;
  rows: Array<{ projection?: string; text?: string }>;
  complete: boolean;
  sourceAgreement?: boolean;
  sourceTextAgreed?: boolean;
} {
  let sourceAgreement: boolean | undefined, sourceTextAgreed: boolean | undefined;
  let instruction: string | undefined,
    instructionSeen = false,
    complete = true;
  const rows: Array<{ projection?: string; text?: string }> = [];
  let hasInstruction = false, directFingerprints = false;
  const fields = marker?.extension;
  if (fields) for (let index = 0; index < fields.length; index++) {
    const item = fields[index];
    if (item.url === "instruction" && typeof item.valueString === "string") hasInstruction = true;
    if (item.url === "projectionFingerprint" || item.url === "textFingerprint") directFingerprints = true;
    if (item.url === "sourceAgreement" && typeof item.valueBoolean === "boolean") sourceAgreement = item.valueBoolean;
    if (item.url === "sourceTextAgreed" && typeof item.valueBoolean === "boolean") sourceTextAgreed = item.valueBoolean;
    if (item.url === "instruction" && !instructionSeen) {
      instructionSeen = true;
      instruction = item.valueString;
    }
    if (item.url !== "row") continue;
    const row: { projection?: string; text?: string } = {};
    let seen = 0;
    const parts = item.extension;
    if (parts) for (let pos = 0; pos < parts.length; pos++) {
      const field = parts[pos];
      if (field.url === "projectionFingerprint" && !(seen & 1)) {
        seen |= 1;
        row.projection = field.valueString;
      } else if (field.url === "textFingerprint" && !(seen & 2)) {
        seen |= 2;
        row.text = field.valueString;
      }
    }
    if (typeof row.projection !== "string" || !row.projection ||
        typeof row.text !== "string" || !row.text) complete = false;
    rows.push(row);
  }
  return { instruction, rows, hasInstruction, directFingerprints, complete: complete && rows.length > 0, sourceAgreement, sourceTextAgreed };
}

/** Called after the source edit and agreement checks. With a single
 * baseline, those checks already verified the member text and projection.
 * Fresh parser rows and mixed baselines still require independent proof. */
export function hasUneditedSingleMemberHeader(row: FhirDosage): boolean {
  if (!row.extension) return false;
  let marker: FhirExtension | undefined, graph = false;
  for (let index = 0; index < row.extension.length; index++) {
    const field = row.extension[index];
    if (field.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL && !graph) graph = true;
    else if (!marker && field.url === DOSAGE_RENDERED_INSTRUCTION_R5_URL) marker = field;
    else return false;
  }
  if (!graph || !marker) return false;
  // The baseline reader already visits every supplied row and identifies
  // its first text and projection. Reuse that proof for the header.
  const baseline = instructionBaseline(marker);
  if (!baseline.hasInstruction || !baseline.complete || baseline.rows.length !== 1 || baseline.sourceAgreement === false) return false;
  const member = baseline.rows[0];
  return !baseline.directFingerprints && !getFreshDoseSource(row) ||
    member.text === dosageTextFingerprint(row) && matchesDosageProjectionFingerprint(row, member.projection);
}

/** A returned draft baseline identifies the complete lifted membership list.
 * Bare partial step annotations remain additive; [] explicitly clears drafts. */
function ownsEmptyStageMembership(course: EzCourseMetadata | undefined): boolean {
  return course?.step !== undefined && (!course.step.length ||
    retainedDraftStepIndices(course) !== undefined);
}

function reconcileNativeCompactCourse(
  dosages: readonly (FhirDosage | EzDosage)[],
  renderedInstruction?: string,
  editedCourse?: EzCourseMetadata,
  resolvedPhaseSequences?: readonly number[],
  sourceContext = false
): CanonicalCourse {
  const warnings: string[] = [];
  const resolvedSequences = new Set(resolvedPhaseSequences ?? []);
  const sources: FhirR6Extension[] = [];
  const headers = new Map<string, CompactCourseRow>();
  const conflictingContexts = new Set<string>();
  const conflictingPhases = new Set<number>();
  let metadataEdited = false, hasUnmarkedFirstPhase = false;
  const metadata = new Map<
    number,
    { step: NonNullable<CompactCourseRow["step"]>; rowIndex: number; marker?: FhirExtension }
  >();
  let historicalRows: Array<FhirDosage | EzDosage> | undefined;
  let historicalIndices: number[] | undefined;
  let publicSequences: Map<number, number> | undefined;
  const localRows = dosages.map((dosage, index) => {
    const marker = compactCourseMarker(dosage);
    let historical = false;
    for (const extension of dosage.modifierExtension ?? []) {
      if (extension.url !== DOSAGE_DETAILS_R5_URL || extension === marker) continue;
      sources.push(extension);
      if (!marker && extension.extension?.some(child => child.url === "dosageDetails")) historical = true;
    }
    if (!marker) {
      if (historical) {
        (historicalRows ??= []).push(dosage);
        (historicalIndices ??= []).push(index);
      }
      return undefined;
    }
    const decoded = decodeR5RetainedFields(marker);
    if (
      typeof decoded.rowIndex !== "number" ||
      !Number.isInteger(decoded.rowIndex) ||
      decoded.rowIndex < 0 ||
      typeof decoded.sequence !== "number" ||
      !Number.isInteger(decoded.sequence) ||
      decoded.sequence < 1 ||
      typeof decoded.stepCount !== "number" ||
      !Number.isInteger(decoded.stepCount) ||
      decoded.stepCount < 1
    ) {
      sources.push(marker);
      addWarning(
        warnings,
        "Malformed retained R6 course metadata was preserved; live R5 fields remain available for correction."
      );
      return undefined;
    }
    const value = {
      ...decoded,
      rowIndex: decoded.rowIndex,
      sequence: decoded.sequence,
      stepCount: decoded.stepCount,
    } as CompactCourseRow;
    if (value.sequence === 1 && value.countScope === undefined) hasUnmarkedFirstPhase = true;
    if (
      !equalStructuredValues(marker, { url: DOSAGE_DETAILS_R5_URL, extension: encodeR5RetainedFields(value) })
    )
      sources.push(localReconciliationSource(marker));
    if (value.context && (value.course || value.emptyStep)) {
      const previous = headers.get(value.context);
      if (
        previous &&
        (!equalStructuredValues(previous.course, value.course) ||
          !equalStructuredValues(previous.emptyStep, value.emptyStep))
      ) {
        if (value.contextRequired || previous.contextRequired) conflictingContexts.add(value.context);
        sources.push({
          url: DOSAGE_DETAILS_R5_URL,
          extension: encodeR5RetainedFields({
            course: previous.course,
            emptyStep: previous.emptyStep,
          }),
        });
        sources.push({
          url: DOSAGE_DETAILS_R5_URL,
          extension: marker.extension?.filter((child) => child.url === "course" || child.url === "emptyStep"),
        });
        addWarning(
          warnings,
          "Conflicting shared course metadata was preserved; resolve the shared owner before numeric execution."
        );
      } else if (!previous) headers.set(value.context, value);
    } else if (value.course || value.emptyStep) {
      sources.push(marker);
      addWarning(
        warnings,
        "Shared course metadata without its context identity was retained as source provenance."
      );
    }
    let hasConflict = false;
    for (const context of value.missingContext ?? [])
      if (context === CONFLICTING_PHASE_CONTEXT) {
        hasConflict = true;
        break;
      }
    if (hasConflict) {
      if (resolvedSequences.has(value.sequence)) sources.push(localReconciliationSource(marker));
      else conflictingPhases.add(value.sequence);
    }
    const previous = metadata.get(value.sequence);
    const step = value.step ?? {};
    if (previous && !equalStructuredValues(previous.step, step)) {
      if (previous.marker) sources.push(localReconciliationSource(previous.marker));
      sources.push(localReconciliationSource(marker));
      if (!equalStructuredValues(executablePhaseMetadata(previous.step), executablePhaseMetadata(step))) {
        conflictingPhases.add(value.sequence);
        addWarning(
          warnings,
          "Local course phase metadata differs; conflicting executable fields must be resolved before numeric execution."
        );
      } else
        addWarning(
          warnings,
          "Local course phase metadata differs; the first source row's annotations were retained and conflicting metadata was preserved."
        );
    }
    if (!previous || value.rowIndex < previous.rowIndex)
      metadata.set(value.sequence, { step, rowIndex: value.rowIndex, marker });
    const requested = dosage.sequence ?? 1;
    const externalSequence = dosage.extension?.find(item => item.url === DOSAGE_RETAINED_R5_SEQUENCE_URL);
    // The same unchanged authored label owns both its row and public step
    // metadata. Native compact phase keys remain dense ordinals.
    const retainedOrdinal = externalSequence?.valueDecimal === requested ? value.sequence : undefined;
    if (retainedOrdinal !== undefined && requested !== retainedOrdinal)
      (publicSequences ??= new Map()).set(requested, retainedOrdinal);
    return { value, marker, retainedOrdinal };
  });
  // Mixed saved rows keep their own boundary codec. Reconcile the historical
  // subset once; never let the presence of an unrelated compact row erase a
  // reference-only site or other known row fact from its full source marker.
  let historicalMembers: Map<number, CanonicalAdministration | null> | undefined;
  let historicalStages: Map<number, CanonicalStage> | undefined;
  let historicalHeader: Omit<FhirR6DosageInstruction, "step"> | undefined;
  let historicalInstruction: string | undefined;
  if (historicalRows) {
    const historicalCarriers = new Set<number>();
    const restored = courseFromR5(historicalRows, undefined, undefined, undefined, sourceContext, historicalCarriers);
    // A saved full-course row owns its shared clinical header as well as its
    // members. Its old complete SIG is not wording for the newly mixed rows.
    const { renderedInstruction: _historicalInstruction, ...fields } =
      restored.provenance?.data ?? {};
    historicalHeader = fields;
    historicalInstruction = restored.instruction;
    // Active compact header fields may replace the historical header. Its
    // inactive row annotations still belong to these sources independently.
    for (const marker of historicalHeader.extension ?? [])
      if (marker.url === DOSAGE_RECONCILIATION_SOURCE_URL && marker.extension?.length)
        sources.push(...marker.extension);
    const cursors = new Map<number, number>();
    const membersBySequence = new Map<number, readonly CanonicalAdministration[]>();
    historicalStages = new Map();
    for (let index = 0; index < restored.stages.length; index++) {
      const stage = restored.stages[index], first = stage.administrations[0];
      // Historical reconciliation retains every source step in marker order,
      // including empty steps. Only a live member can move beyond that range.
      const sequence = first?.stageOrdinal ?? index + 1;
      if (first) membersBySequence.set(sequence, stage.administrations);
      else if (!metadata.has(sequence))
        metadata.set(sequence, { step: stage.provenance as Omit<FhirR6DosageStep, "component">, rowIndex: -1 });
      historicalStages.set(sequence, stage);
    }
    historicalMembers = new Map();
    for (let index = 0; index < historicalRows.length; index++) {
      if (historicalCarriers.has(index)) {
        historicalMembers.set(historicalIndices![index], null);
        continue;
      }
      const requested = historicalRows[index].sequence ?? 1;
      const sequence = Number.isInteger(requested) && requested >= 1 ? requested : 1;
      const cursor = cursors.get(sequence) ?? 0;
      const member = membersBySequence.get(sequence)?.[cursor];
      if (member) historicalMembers.set(historicalIndices![index], member);
      cursors.set(sequence, cursor + 1);
    }
    for (const extension of extensionFields(restored))
      if (extension.url === DOSAGE_RECONCILIATION_WARNING_URL && extension.valueString)
        addWarning(warnings, extension.valueString);
  }
  // A separately persisted .course object can restore the same shared owner.
  // Match the declared context; an unrelated partial object cannot erase a cycle.
  if (editedCourse) {
    const { step, renderedInstruction: _instruction, ...course } = editedCourse;
    const base = Object.keys(course).length ? { course } : {};
    const candidates: Array<Pick<CompactCourseRow, "course" | "emptyStep">> = [base];
    const liveSequences = new Set(dosages.map((dosage) => dosage.sequence ?? 1));
    const emptyStep = step?.filter((value) => !liveSequences.has(value.sequence));
    if (emptyStep?.length) candidates.push({ ...base, emptyStep });
    for (const candidate of candidates) {
      const key = compactProjectionFingerprint(candidate);
      if (!headers.has(key))
        headers.set(key, {
          rowIndex: 0,
          sequence: 1,
          stepCount: 1,
          context: key,
          ...candidate,
        });
    }
  }
  const missing = new Set<string>(conflictingContexts);
  let header: CompactCourseRow | undefined;
  for (const local of localRows) {
    if (!local) continue;
    if (local.value.context) {
      const owner = headers.get(local.value.context);
      if (!owner && local.value.contextRequired) missing.add(local.value.context);
      else if (owner && !header) header = owner;
      else if (
        owner &&
        header &&
        (!equalStructuredValues(header.course, owner.course) ||
          !equalStructuredValues(header.emptyStep, owner.emptyStep))
      ) {
        missing.add(local.value.context);
        sources.push(localReconciliationSource(local.marker));
      }
    }
    for (const context of local.value.missingContext ?? []) {
      if (context === "predecessor") sources.push(localReconciliationSource(local.marker));
      else if (context !== CONFLICTING_PHASE_CONTEXT) missing.add(context);
    }
  }
  // The previous owned R5 writer stored whole-course repetitions on the
  // first step. Only that unversioned saved-row contract is migrated here;
  // current markers and arbitrary R6 step.count always keep step semantics.
  let legacyCycleCount: number | undefined;
  if (hasUnmarkedFirstPhase && header?.course?.repeatCycle &&
      getCourseCycleCount(header.course) === undefined &&
      !conflictingContexts.size && !conflictingPhases.has(1)) {
    const firstSavedStep = metadata.get(1);
    if (Number.isInteger(firstSavedStep?.step.count) && firstSavedStep!.step.count! > 0) {
      // Current rows and courses without the old cycle encoding need no
      // secondary row scan or temporary first-stage list.
      let unmarked = false, marked = false;
      const firstRows: NonNullable<typeof localRows[number]>[] = [];
      for (const local of localRows) {
        if (local?.value.sequence !== 1 ||
            local.value.context !== header.context && local.value.countScope === undefined) continue;
        firstRows.push(local);
        if (local.value.countScope === undefined) unmarked = true;
        else marked = true;
      }
      if (unmarked && marked) {
        // One known saved shape means whole-course count, the other means
        // first-phase count. Reuse phase reconciliation until the caller
        // explicitly resolves that ownership; neither meaning can be guessed.
        if (!resolvedSequences.has(1)) conflictingPhases.add(1);
        for (const local of firstRows) sources.push(sourceWithoutNestedHistory(local.marker));
        addWarning(warnings,
          "Saved R5 rows disagree on whole-course versus phase count ownership; resolve the first phase and course count before numeric execution.");
      } else if (unmarked) {
        legacyCycleCount = firstSavedStep!.step.count;
        const { count: _courseCount, ...step } = firstSavedStep!.step;
        metadata.set(1, { ...firstSavedStep!, step });
        for (const local of firstRows)
          sources.push(sourceWithoutNestedHistory(local.marker));
        addWarning(warnings,
          "Migrated the saved R5 course repetition count from the previous first-step encoding; original metadata retained as source provenance.");
      }
    }
  }
  for (const step of header?.emptyStep ?? []) {
    const { sequence, ...fields } = step;
    metadata.set(sequence, { step: fields, rowIndex: -1 });
  }
  const editedSequences = new Set<number>();
  for (const step of editedCourse?.step ?? []) {
    const { sequence: suppliedSequence, ...fields } = step;
    if (!Number.isInteger(suppliedSequence) || suppliedSequence < 1) {
      sources.push(retainedCourseStepSource(step));
      addWarning(
        warnings,
        "Invalid course step metadata was retained on the course but could not be assigned to an R6 stage."
      );
      continue;
    }
    const sequence = publicSequences?.get(suppliedSequence) ?? suppliedSequence;
    if (editedSequences.has(sequence)) {
      sources.push(retainedCourseStepSource(step));
      addWarning(
        warnings,
        "Duplicate course step metadata was retained as source provenance; the first editable stage metadata was used."
      );
      continue;
    }
    editedSequences.add(sequence);
    const previous = metadata.get(sequence);
    // A partial edit also inherits the already restored historical stage when
    // no compact row owns this sequence. Supplied fields remain authoritative.
    const previousFields = previous?.step ??
      historicalStages?.get(sequence)?.provenance as Omit<FhirR6DosageStep, "component"> | undefined;
    // Compact rows keep R6 wrappers; edit fields are R5. Split their owners
    // before merging so clearing native extensions does not clear modifiers.
    const merged = r6StepMetadata({ ...r5StepMetadata(previousFields ?? {}), ...fields });
    // An explicit course count or complete modifier clear owns course scope;
    // a simultaneously supplied phase count must stay on that phase.
    if (legacyCycleCount !== undefined && sequence === 1 &&
        Number.isInteger(fields.count) && fields.count! > 0 &&
        editedCourse?.modifierExtension?.length !== 0 &&
        !editedCourse?.modifierExtension?.some(item => item.url === COURSE_CYCLE_COUNT_EXTENSION_URL)) {
      if (fields.count !== legacyCycleCount) metadataEdited = true;
      legacyCycleCount = fields.count;
      delete merged.count;
    }
    if (!equivalentProjection(previousFields ?? {}, merged)) {
      metadataEdited = true;
      if (previous?.marker) sources.push(localReconciliationSource(previous.marker));
    }
    metadata.set(sequence, { step: merged, rowIndex: -1 });
  }
  // A lifted step list owns metadata-only stage membership. Its omission
  // keeps the saved stages, but deleting an empty entry is a live edit; the
  // retained header and its old stepCount cannot add that stage back.
  let removedEmptySequences: Set<number> | undefined;
  if (ownsEmptyStageMembership(editedCourse) && (header?.emptyStep?.length || historicalStages?.size)) {
    const liveSequences = new Set(dosages.map(dosage => dosage.sequence ?? 1));
    const remove = (step: NonNullable<EzCourseMetadata["step"]>[number]) => {
      if (editedSequences.has(step.sequence) || liveSequences.has(step.sequence) ||
          removedEmptySequences?.has(step.sequence)) return;
      (removedEmptySequences ??= new Set()).add(step.sequence);
      metadata.delete(step.sequence);
      historicalStages?.delete(step.sequence);
      metadataEdited = true;
      sources.push(retainedCourseStepSource(step));
    };
    for (const step of header?.emptyStep ?? []) remove(step);
    for (const [sequence, stage] of historicalStages ?? []) {
      if (!stage.administrations.length)
        remove({ ...r5StepMetadata(stage.provenance as Omit<FhirR6DosageStep, "component">), sequence });
    }
  }
  let instructionMarker: FhirExtension | undefined;
  for (const dosage of dosages) {
    instructionMarker = dosage.extension?.find(isRenderedInstructionMarker);
    if (instructionMarker) break;
  }
  const parsedBaseline = instructionBaseline(instructionMarker);
  const savedInstruction = parsedBaseline.instruction,
    baselineRows = parsedBaseline.rows;
  const used = new Set<number>();
  let instructionMatches =
    !metadataEdited &&
    !conflictingPhases.size &&
    baselineRows.length === dosages.length &&
    baselineRows.length > 0;
  let textWasEdited = false, allTexts = true;
  let structuredWasEdited = false, allTextsWereEdited = true;
  const live = dosages.map((dosage, index) => {
    const local = localRows[index];
    const sourceIndex = local?.value.rowIndex ?? index;
    const baseline = baselineRows[sourceIndex];
    const expectedProjection = baseline?.projection ?? getDosageSourceProjectionFingerprint(dosage),
      expectedText = baseline?.text ?? getDosageSourceTextFingerprint(dosage);
    const expanded = dosage as EzDosage;
    const delta = local?.value.component;
    const nativeCleared = Boolean(
      delta &&
        ((delta.site?.reference &&
          Object.prototype.hasOwnProperty.call(expanded, "siteReference") &&
          !equalStructuredValues(delta.site.reference, expanded.siteReference)) ||
          (delta.condition !== undefined &&
            expanded.condition !== undefined &&
            !equalStructuredValues(delta.condition, expanded.condition)))
    );
    const projectionMatches =
      !nativeCleared &&
      (expectedProjection === undefined || matchesDosageProjectionFingerprint(dosage, expectedProjection));
    const textMatches = expectedText === undefined || expectedText === dosageTextFingerprint(dosage);
    if (!projectionMatches || !textMatches || used.has(sourceIndex) || !baseline) instructionMatches = false;
    used.add(sourceIndex);
    if (local && (!projectionMatches || !textMatches)) sources.push(localReconciliationSource(local.marker));
    if (!textMatches) textWasEdited = true;
    else allTextsWereEdited = false;
    if (!projectionMatches) structuredWasEdited = true;
    const retireText = !projectionMatches && textMatches && rowTextCanBeRetired(dosage);
    if (retireText || !dosage.text) allTexts = false;
    if (retireText && (dosage.text !== undefined || dosage._text !== undefined))
      sources.push(retainedRowTextSource(dosage, sourceIndex));
    return retireText ? retireRowText(dosage) : dosage;
  });
  const { step: _editedSteps, renderedInstruction: explicitInstruction, ...courseEdits } = editedCourse ?? {};
  if (historicalHeader && header?.course) {
    // Different supplied shared owners cannot silently choose clinical course
    // meaning. An explicit current course-field edit resolves that field.
    for (const key of ["repeatCycle", "safety", "modifierExtension"] as const)
      if (historicalHeader[key] !== undefined && header.course[key] !== undefined &&
          courseEdits[key] === undefined && !(key === "repeatCycle"
            ? equalRepeatCycle(historicalHeader[key]!, header.course[key]!)
            : equalStructuredValues(historicalHeader[key], header.course[key]))) {
        missing.add("conflicting-shared-course");
        addWarning(warnings,
          "Historical and current shared course metadata conflict; both sources remain available for resolution.");
        break;
      }
  }
  if (editedCourse && !equivalentProjection(header?.course ?? {}, { ...header?.course, ...courseEdits })) {
    instructionMatches = false;
    if (header?.course) {
      // The shared R6 course header is a separate editable owner from each
      // R5 row. A course.safety replacement must retain its original unknown
      // metadata, even when no renderedInstruction baseline was ever stored.
      // Never recursively embed already-flat reconciliation history.
      const priorExtensions = header.course.extension;
      let envelopes: FhirR6Extension[] | undefined;
      if (priorExtensions) {
        envelopes = [];
        for (const item of priorExtensions) {
          if (item.url !== DOSAGE_RECONCILIATION_SOURCE_URL) envelopes.push(item);
          else {
            const { extension: _children, ...envelope } = item;
            if (Object.keys(envelope).length > 1) envelopes.push(envelope);
          }
        }
      }
      const original = {
        ...header.course,
        ...(savedInstruction !== undefined && header.course._renderedInstruction
          ? { renderedInstruction: savedInstruction } : {}),
        ...(envelopes ? { extension: envelopes } : {}),
      };
      sources.push({ url: DOSAGE_DETAILS_R5_URL, extension: encodeR5RetainedFields({ course: original }) });
      if (courseEdits.extension !== undefined)
        for (const item of priorExtensions ?? []) {
          if (item.url === DOSAGE_RECONCILIATION_SOURCE_URL) sources.push(...(item.extension ?? []));
        }
      addWarning(
        warnings,
        "Edited course metadata superseded the retained course header; its original fields remain source provenance."
      );
    }
  }
  const groups = new Map<number, CanonicalAdministration[]>();
  live.forEach((dosage, index) => {
    const requested = dosage.sequence ?? 1;
    const local = localRows[index];
    // Unmarked R5 input continues to group directly by its supplied sequence.
    const retainedOrdinal = local?.retainedOrdinal;
    const sequence = retainedOrdinal ?? (Number.isInteger(requested) && requested >= 1 ? requested : 1);
    if (retainedOrdinal === undefined && sequence !== requested)
      addWarning(
        warnings,
        "Invalid Dosage.sequence was preserved in the component and projected into the first stage for correction."
      );
    const historical = historicalMembers?.get(index);
    if (historical === null) return;
    const restored = local ? restoreComponentDelta(dosage, local.value, warnings, sourceContext) : undefined;
    // The outer course baseline may know that this historical row's text is
    // stale even when the historical subset has no copy of that baseline.
    let historicalMember = historical;
    if (historical && dosage !== dosages[index]) {
      const data = { ...historical.provenance!.data };
      if (dosage._text !== undefined) data._text = dosage._text;
      else delete data._text;
      historicalMember = { ...historical, text: dosage.text,
        provenance: { ...historical.provenance!, data, sourceTextVerified: false } };
    }
    const liveComponent = restored?.dosage ?? historicalMember ??
      administrationFromR5(dosage, sourceContext);
    const component =
      local && conflictingPhases.has(local.value.sequence)
        ? withMissingCourseContext(liveComponent, [CONFLICTING_PHASE_CONTEXT])
        : liveComponent;
    // This marker belongs to this row, not any row that happened to precede
    // a shared warning. Preserve superseded original R6 values once.
    if (restored?.superseded && local) sources.push(localReconciliationSource(local.marker));
    const entries = groups.get(sequence) ?? [];
    entries.push(component);
    groups.set(sequence, entries);
  });
  // A missing predecessor is a real, editable empty stage: surviving
  // sequence-2 rows must NOT silently become sequence 1. But an arbitrary
  // persisted stepCount is not permission to allocate billions of stages.
  // Fill only the observed stage range (including retained explicit empty
  // steps), bounded to 10,000 stages. Preserve the original marker as inert
  // provenance when a malformed index exceeds that representable limit.
  const sequences = new Set([...groups.keys(), ...metadata.keys(), ...(historicalStages?.keys() ?? [])]);
  const stageCount = Math.max(0, ...localRows.map((local) => local?.value.stepCount ?? 0));
  const observedLast = Math.max(0, ...sequences);
  // Sparse sequence labels order stages without identifying missing ordinal positions.
  const fillCount = sequences.size < stageCount && observedLast <= stageCount
    ? Math.min(observedLast, 10_000) : 0;
  for (let sequence = 1; sequence <= fillCount; sequence++)
    if (!removedEmptySequences?.has(sequence)) sequences.add(sequence);
  if (stageCount > 10_000 || observedLast > 10_000) {
    for (const local of localRows) {
      if (local && (local.value.stepCount > 10_000 || local.value.sequence > 10_000))
        sources.push(localReconciliationSource(local.marker));
    }
    addWarning(
      warnings,
      "An excessive retained course stage index was kept as source provenance rather than allocating empty stages."
    );
  }
  const steps: CanonicalStage[] = [];
  for (const sequence of [...sequences].sort((a, b) => a - b)) {
    const fields = metadata.get(sequence), historical = historicalStages?.get(sequence);
    const administrations = groups.get(sequence) ?? [];
    // A compact/explicit live stage owns its metadata. Without one, keep the
    // already-decoded historical stage facts with their own current members.
    steps.push(!fields && historical ? { ...historical, administrations }
      : stageFromFields(r6StepMetadata(fields?.step ?? {}), administrations));
  }
  // A removed predecessor is harmless with an independent phase start or
  // absolute calendar start on every member. Contextual starts still need
  // that predecessor's completion; an explicit shared start cannot supply it.
  let missingPredecessor = false;
  for (const step of steps) {
    if (!step.administrations.length && !step.start && !step.end) {
      missingPredecessor = true;
      continue;
    }
    if (missingPredecessor && step.administrations.length &&
        (step.start?.anchor === "previous-phase-next-day" ||
          step.administrations.some(a => a.phaseStart?.anchor === "previous-phase-next-day" ||
            !step.start && a.phaseStart === undefined && a.phaseOrigin === undefined &&
            !a.schedule?.recurrence?.calendarWindow?.start)))
      missing.add("predecessor");
    if (step.start || step.end || step.administrations.length) missingPredecessor = false;
  }
  if (missing.size) {
    addWarning(warnings, "Required course context is missing; surviving dosage fields remain editable.");
    const sharedMissing = [...missing];
    for (const step of steps)
      step.administrations = step.administrations.map((component) =>
        withMissingCourseContext(component, sharedMissing)
      );
    instructionMatches = false;
  }
  // fromDosageDetails returns a lifted copy of renderedInstruction along
  // with the saved baseline. Re-supplying that unchanged copy does not make
  // old wording current after a row edit; an explicit replacement still wins.
  let instruction = explicitInstruction !== undefined &&
    (!parsedBaseline.complete || explicitInstruction !== savedInstruction)
    ? explicitInstruction : renderedInstruction;
  if (instruction === undefined) {
    if (instructionMatches) instruction = savedInstruction;
    // A component rewrite alongside clinical edits is not a replacement
    // whole-course instruction. Recombine unchanged fragments only for a
    // text-only edit; a structural rewrite needs all current text supplied.
    else if (parsedBaseline.complete && allTexts && textWasEdited &&
        (!structuredWasEdited || allTextsWereEdited)) {
      instruction = "";
      for (let index = 0; index < live.length; index++)
        instruction += (index ? "; " : "") + live[index].text;
    }
  }
  const currentHeader = {
    ...historicalHeader,
    ...header?.course,
    ...courseEdits,
    ...(instruction !== undefined ? { renderedInstruction: instruction } : {}),
  };
  const inheritedPrimitive = currentHeader._renderedInstruction;
  const replacementPrimitive = (courseEdits as Omit<FhirR6DosageInstruction, "step">)._renderedInstruction;
  // A mixed course cannot replay its historical subset's whole instruction,
  // but that wording still owns its inherited translation companion.
  const inheritedInstruction = savedInstruction ??
    (header?.course?._renderedInstruction === undefined ? historicalInstruction : undefined);
  if (inheritedInstruction !== undefined && instruction !== inheritedInstruction &&
      (replacementPrimitive === undefined ||
        equalStructuredValues(replacementPrimitive,
          header?.course?._renderedInstruction ?? historicalHeader?._renderedInstruction)) &&
      removeInstructionTranslations(currentHeader)) {
    // fromDosageDetails lifts an unchanged companion along with the old text.
    // Only a different supplied companion is a replacement. Preserve the old
    // wording with that entire companion before retiring its active translations.
    const original: Omit<FhirR6DosageInstruction, "step"> = {
      renderedInstruction: inheritedInstruction, _renderedInstruction: inheritedPrimitive,
    };
    sources.push({ url: DOSAGE_DETAILS_R5_URL, extension: encodeR5RetainedFields({ course: original }) });
  }
  // Legacy rows have no course-count entry for a partial modifier edit to
  // remove. Preserve their migrated count unless the caller clears all
  // modifiers with [] or explicitly supplies the course-count entry. Once
  // reopened through fromDosageDetails, removing that visible entry uses the
  // ordinary current-marker clear semantics above.
  if (legacyCycleCount !== undefined && (courseEdits.modifierExtension === undefined ||
      courseEdits.modifierExtension.length > 0 && !courseEdits.modifierExtension.some(item =>
        item.url === COURSE_CYCLE_COUNT_EXTENSION_URL))) {
    const displaced = setCourseCycleCount(currentHeader, legacyCycleCount);
    if (displaced) sources.push(...displaced);
  }
  const replacementOwnsHeader = instruction !== undefined &&
    (renderedInstruction !== undefined || instruction !== savedInstruction);
  const unchangedBaseline = instructionMatches && parsedBaseline.complete && savedInstruction !== undefined &&
    instruction === savedInstruction && !replacementOwnsHeader;
  const membersCovered = unchangedBaseline && parsedBaseline.sourceAgreement !== false;
  const result = courseFromFields(currentHeader, steps,
    replacementOwnsHeader ? true : parsedBaseline.sourceAgreement,
    membersCovered || unchangedBaseline && parsedBaseline.sourceTextAgreed === true, membersCovered);
  if (savedInstruction !== undefined && !instructionMatches)
    addWarning(
      warnings,
      "Structured dosage fields changed; the original rendered instruction was retained as source provenance instead of displayed as the current instruction."
    );
  return withPreservedSourceExtension(
    withReconciliationSources(withReconciliationWarnings(result, warnings), sources),
    instructionMarker && (!instructionMatches ||
      replacementOwnsHeader && instruction !== savedInstruction || hasUnrecognizedEditMetadata(instructionMarker))
      ? instructionMarker
      : undefined
  );
}

/** A failed replay agreement does not make a typed current dose unowned.
 * Only independent source-only directions keep their text beside unrelated
 * clinical edits. The existing quantity adapter supplies the native facts. */
function rowTextCanBeRetired(row: FhirDosage | EzDosage): boolean {
  return getDosageSourceTextAgreement(row, false) !== false || administrationHasAmountFacts({
    amounts: row.doseAndRate?.map(amount => amountFromWire(amount, true)),
    additionalInstructions: row.additionalInstruction,
  });
}

/** A stale row instruction is independent of the course header. Retire the
 * exact text before clearing its active slot, using the existing typed source
 * codec; fingerprints alone cannot recover the author's wording. */
function retireRowText(row: FhirDosage): FhirDosage {
  const current = { ...row, text: undefined };
  if (!row._text?.extension?.some(item => item.url === FHIR_TRANSLATION_EXTENSION_URL)) return current;
  // A translation belongs to the retired wording; independent Element
  // annotations remain attached to the current text slot.
  const { extension, ...annotations } = row._text;
  const kept = extension!.filter(item => item.url !== FHIR_TRANSLATION_EXTENSION_URL);
  if (kept.length) current._text = { ...annotations, extension: kept };
  else if (Object.keys(annotations).length) current._text = annotations;
  else delete current._text;
  return current;
}

function retainedRowTextSource(row: FhirDosage, rowIndex: number): FhirExtension {
  return { url: DOSAGE_DETAILS_R5_URL, extension: encodeR5RetainedFields({
    rowIndex, sequence: row.sequence ?? 1, component: { text: row.text, _text: row._text },
  }) };
}

/** Bucketed exact projection matching. Signatures narrow candidates, then
 * the established metadata-aware equivalence is checked before claiming one.
 * Equal duplicates advance a cursor instead of rescanning used prefixes. */
function indexedProjectionMatcher(
  originals: readonly object[],
  used: Set<number>,
  excluded?: ReadonlySet<number>
): (current: object) => number {
  const buckets = new Map<string, { indices: number[]; cursor: number }>();
  for (let i = 0; i < originals.length; i++) {
    if (excluded?.has(i)) continue;
    const key = matchingProjectionFingerprint(originals[i]);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = { indices: [], cursor: 0 }));
    bucket.indices.push(i);
  }
  return (current) => {
    const bucket = buckets.get(matchingProjectionFingerprint(current));
    if (!bucket) return -1;
    while (bucket.cursor < bucket.indices.length && used.has(bucket.indices[bucket.cursor])) bucket.cursor++;
    for (let position = bucket.cursor; position < bucket.indices.length; position++) {
      const index = bucket.indices[position];
      if (used.has(index) || !equivalentProjection(originals[index], current)) continue;
      if (position === bucket.cursor) bucket.cursor++;
      return index;
    }
    return -1;
  };
}

function reconcileNativeRetainedCourse(
  retained: FhirR6DosageInstruction,
  dosages: readonly (FhirDosage | EzDosage)[],
  editedInstruction?: string,
  course?: EzCourseMetadata,
  preserveRetainedMarkers = false,
  initialWarnings: readonly string[] = [],
  retainedSource?: FhirExtension,
  additionalSources: readonly FhirR6Extension[] = [],
  sourceContext = false,
  baselineInstruction?: string,
  sourceCarrierIndices?: ReadonlySet<number>
): CanonicalCourse {
  const retainedSteps = retained.step ?? [];
  const sourceRows = new Map<
    FhirR6Dosage,
    Map<number, { native: CanonicalAdministration; row: FhirDosage }>
  >();
  const sourceMember = (component: FhirR6Dosage, sequence: number) => {
    let phases = sourceRows.get(component);
    if (!phases) sourceRows.set(component, (phases = new Map()));
    let existing = phases.get(sequence);
    if (existing) return existing;
    const native = administrationFromR6(component, sourceContext);
    // Exact historical matches still have the normalized live R5 sequence.
    // Mixed codecs use that typed identity to restore the owning stage.
    native.stageOrdinal = sequence;
    const row = administrationToR5(native, sequence);
    // Full-course markers were written with last-limit singular maxima.
    // Reconstruct that original external view before comparing live edits.
    if ((component.safety?.doseLimit?.length ?? 0) > 1) {
      let administration: FhirR6DoseLimit | undefined, lifetime: FhirR6DoseLimit | undefined;
      for (const limit of component.safety!.doseLimit!) {
        if (!limit.valueQuantity) continue;
        if (limit.scope === "administration") administration = limit;
        else if (limit.scope === "lifetime") lifetime = limit;
      }
      if (administration) row.maxDosePerAdministration = simpleQuantityForR5(administration.valueQuantity);
      if (lifetime) row.maxDosePerLifetime = simpleQuantityForR5(lifetime.valueQuantity);
    }
    existing = { native, row };
    phases.set(sequence, existing);
    return existing;
  };
  const warnings = [...initialWarnings];
  const sourceFragments = [...additionalSources];
  const groups = new Map<number, (FhirDosage | EzDosage)[]>();
  for (let index = 0; index < dosages.length; index++) {
    const dosage = dosages[index];
    if (sourceCarrierIndices?.has(index)) {
      preserveRetainedMarkers = true;
      // Unchanged wording already belongs to the retained course. A fresh
      // carrier edit must remain recoverable beside its current annotations.
      const editedText = dosage.text !== retained.renderedInstruction ? dosage.text : undefined;
      if (editedText !== undefined || dosage.id !== undefined || dosage._text !== undefined || dosage._sequence !== undefined || dosage.extension?.length)
        sourceFragments.push(retainField("r5SourceCarrier", {
          ...(editedText !== undefined ? { text: editedText } : {}),
          ...(dosage.id !== undefined ? { id: dosage.id } : {}),
          ...(dosage._text !== undefined ? { _text: dosage._text } : {}),
          ...(dosage._sequence !== undefined ? { _sequence: dosage._sequence } : {}),
          ...(dosage.extension?.length ? { extension: dosage.extension } : {}),
        }));
      continue;
    }
    const requestedSequence = dosage.sequence ?? 1;
    const sequence = Number.isInteger(requestedSequence) && requestedSequence >= 1 ? requestedSequence : 1;
    if (sequence !== requestedSequence) {
      preserveRetainedMarkers = true;
      addWarning(
        warnings,
        "An invalid edited Dosage.sequence was retained in the raw R5 course marker and projected into the first stage for correction."
      );
    }
    if (!groups.has(sequence)) groups.set(sequence, []);
    groups.get(sequence)!.push(dosage);
  }
  const metadata = new Map<number, NonNullable<EzCourseMetadata["step"]>[number]>();
  for (const step of course?.step ?? []) {
    if (!Number.isInteger(step.sequence) || step.sequence < 1) {
      sourceFragments.push(retainedCourseStepSource(step));
      addWarning(
        warnings,
        "Invalid course step metadata was retained on the course but could not be assigned to an R6 stage."
      );
      continue;
    }
    if (metadata.has(step.sequence)) {
      sourceFragments.push(retainedCourseStepSource(step));
      addWarning(
        warnings,
        "Duplicate course step metadata was retained as source provenance; the first editable stage metadata was used."
      );
      continue;
    }
    metadata.set(step.sequence, step);
  }
  let removedEmptyStage = false;
  const ownsEmptyMembership = ownsEmptyStageMembership(course);
  const retainedSequences: number[] = [];
  for (let index = 0; index < retainedSteps.length; index++) {
    const sequence = index + 1;
    if (ownsEmptyMembership && !retainedSteps[index].component.length &&
        !metadata.has(sequence) && !groups.has(sequence)) removedEmptyStage = true;
    else retainedSequences.push(sequence);
  }
  const sequenceSet = new Set<number>([
    ...retainedSequences,
    ...groups.keys(),
    ...metadata.keys(),
  ]);
  const sequences = [...sequenceSet].sort((a, b) => a - b);
  const liveSequences = [...groups.keys()].sort((a, b) => a - b);
  if (
    liveSequences.length !== retainedSteps.length ||
    liveSequences.some((sequence, index) => sequence !== index + 1)
  ) {
    preserveRetainedMarkers = true;
    addWarning(
      warnings,
      "Edited R5 stages differ from the retained R6 course; live stages were merged deterministically and the raw course marker was retained."
    );
  }
  let projectionChanged = false;
  const projectedSources = new Map<number, object[]>();
  const projectedLive = new Map<FhirDosage | EzDosage, object>();
  const liveProjection = (row: FhirDosage | EzDosage): object => {
    let value = projectedLive.get(row);
    if (value === undefined) {
      value = liveDosageProjection(row);
      projectedLive.set(row, value);
    }
    return value;
  };
  for (let index = 0; index < retainedSteps.length; index++) {
    const step = retainedSteps[index],
      live = groups.get(index + 1) ?? [];
    if (live.length !== step.component.length) {
      projectionChanged = true;
      break;
    }
    const originals: object[] = [];
    for (const component of step.component)
      originals.push(liveDosageProjection(sourceMember(component, index + 1).row));
    projectedSources.set(index + 1, originals);
    const used = new Set<number>(),
      matchProjection = indexedProjectionMatcher(originals, used);
    for (const dosage of live) {
      const match = matchProjection(liveProjection(dosage));
      if (match < 0) {
        projectionChanged = true;
        break;
      }
      used.add(match);
    }
    if (projectionChanged) break;
  }
  if (projectionChanged) {
    preserveRetainedMarkers = true;
    addWarning(
      warnings,
      "Edited R5 component fields were merged with retained R6 data; the raw source snapshot was also preserved for review."
    );
  }
  const anyComponentCountChanged = retainedSteps.some(
    (step, index) => (groups.get(index + 1)?.length ?? 0) !== step.component.length
  );
  if (anyComponentCountChanged) {
    preserveRetainedMarkers = true;
    addWarning(
      warnings,
      "An R6 stage gained or lost components; unchanged rows were matched first, remaining rows were paired by stable order, and the source snapshot was retained."
    );
  }
  let structuredChanged = Boolean(
    removedEmptyStage ||
    (course?.id !== undefined && course.id !== retained.id) ||
      (course?.extension !== undefined &&
        !equivalentProjection({ extension: retained.extension }, { extension: course.extension })) ||
      (course?.modifierExtension !== undefined &&
        !equivalentProjection(
          { modifierExtension: retained.modifierExtension },
          { modifierExtension: course.modifierExtension }
        )) ||
      (course?.repeatCycle !== undefined &&
        !equivalentProjection(retained.repeatCycle, course.repeatCycle)) ||
      (course?.safety !== undefined && !equivalentProjection(retained.safety, course.safety))
  );
  const steps: CanonicalStage[] = [];
  for (const sequence of sequences) {
    const step = retainedSteps[sequence - 1];
    const live = groups.get(sequence) ?? [];
    const editedStep = metadata.get(sequence);
    const { component: _retainedComponents, ...retainedStepFields } = step ?? { component: [] };
    // A course edit is partial: merge it with the retained R5 fields before
    // moving modifiers back into their R6 wrapper. Native extensions and
    // modifiers have independent owners; clearing one must not erase the other.
    const editedR6Step = editedStep
      ? r6StepMetadata({ ...r5StepMetadata(retainedStepFields), ...editedStep })
      : "modifierExtension" in retainedStepFields ? r6StepMetadata(retainedStepFields as Partial<EzCourseStep>) : retainedStepFields;
    if (!step) {
      structuredChanged = true;
      addWarning(
        warnings,
        "A live R5 stage has no retained R6 counterpart; its current fields were preserved as a new stage."
      );
      steps.push(
        stageFromFields(
          editedR6Step,
          live.map((dosage) => administrationFromR5(dosage, sourceContext))
        )
      );
      continue;
    }
    if (editedStep && !equivalentProjection(retainedStepFields, editedR6Step)) {
      structuredChanged = true;
    }
    const compatibleComponentIds = (liveIndex: number, sourceIndex: number): boolean =>
      live[liveIndex].id === undefined || step.component[sourceIndex].id === undefined ||
      live[liveIndex].id === step.component[sourceIndex].id;
    const componentCountChanged = live.length !== step.component.length;
    if (componentCountChanged) {
      structuredChanged = true;
    }
    const components: CanonicalAdministration[] = [];
    // Match every unchanged R5 component BEFORE assigning an original
    // position to a changed row. A swapped-and-edited dosage must not claim
    // the original slot of an unedited dosage that appears later.
    let originalProjections = projectedSources.get(sequence);
    if (!originalProjections) {
      originalProjections = [];
      for (const component of step.component)
        originalProjections.push(liveDosageProjection(sourceMember(component, sequence).row));
    }
    const usedOriginalIndices = new Set<number>();
    const assigned: number[] = new Array(live.length).fill(-1);
    const originalIds = new Map<string, number>();
    const liveIdCounts = new Map<string, number>();
    const liveSiteGroups = new Map<string, number[]>();
    // A unique alternative branch also supplies source identity when a
    // strict R5 editor changes and reorders rows without element IDs.
    // Repeated membership is not an identity: one branch may contain several
    // concurrent dosages, so such rows use the existing ID/projection rules.
    let originalChoiceIndices: Map<string, number> | undefined;
    let liveChoiceCounts: Map<string, number> | undefined;
    const choiceKey = (choice: DosageAlternativeChoice): string =>
      choice.groupId.length + ":" + choice.groupId + choice.branchId;
    for (let index = 0; index < step.component.length; index++) {
      const component = step.component[index];
      if (component.id) originalIds.set(component.id, originalIds.has(component.id) ? -1 : index);
      const choice = getDosageAlternativeChoice(component);
      if (choice) {
        const indices = originalChoiceIndices ?? (originalChoiceIndices = new Map());
        const key = choiceKey(choice);
        indices.set(key, indices.has(key) ? -1 : index);
      }
    }
    for (let index = 0; index < live.length; index++) {
      const dosage = live[index];
      if (dosage.site) {
        const key = matchingProjectionFingerprint(dosage.site);
        const group = liveSiteGroups.get(key);
        if (group) group.push(index);
        else liveSiteGroups.set(key, [index]);
      }
      if (dosage.id) liveIdCounts.set(dosage.id, (liveIdCounts.get(dosage.id) ?? 0) + 1);
      const choice = getDosageAlternativeChoice(dosage);
      if (choice) {
        const counts = liveChoiceCounts ?? (liveChoiceCounts = new Map());
        const key = choiceKey(choice);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    for (let j = 0; j < live.length; j++) {
      const id = live[j].id;
      if (!id || liveIdCounts.get(id) !== 1) continue;
      const match = originalIds.get(id);
      if (match !== undefined && match >= 0) {
        assigned[j] = match;
        usedOriginalIndices.add(match);
      }
    }
    if (originalChoiceIndices && liveChoiceCounts) {
      for (let j = 0; j < live.length; j++) {
        if (assigned[j] >= 0) continue;
        const choice = getDosageAlternativeChoice(live[j]);
        if (!choice) continue;
        const key = choiceKey(choice);
        const match = originalChoiceIndices.get(key);
        if (
          liveChoiceCounts.get(key) === 1 &&
          match !== undefined &&
          match >= 0 &&
          !usedOriginalIndices.has(match) && compatibleComponentIds(j, match)
        ) {
          assigned[j] = match;
          usedOriginalIndices.add(match);
        }
      }
    }
    const ambiguousSources = new Set<number>(), ambiguousLive = new Set<number>();
    if (componentCountChanged) {
      // After stable identities are assigned, equal strict R5 projections
      // cannot identify which distinct retained policy/reference/expression survived a deletion.
      // Group once; equal duplicates never cause a repeated full-array scan.
      const projectionGroups = new Map<string, Array<{ indices: number[]; ambiguous: boolean }>>();
      for (let index = 0; index < originalProjections.length; index++) {
        if (usedOriginalIndices.has(index)) continue;
        const key = matchingProjectionFingerprint(originalProjections[index]);
        let groups = projectionGroups.get(key);
        if (!groups) projectionGroups.set(key, (groups = []));
        const group = groups.find(item =>
          equivalentProjection(originalProjections[item.indices[0]], originalProjections[index]));
        if (!group) groups.push({ indices: [index], ambiguous: false });
        else {
          const previous = step.component[group.indices[0]], current = step.component[index];
          if (!equivalentProjection(previous.site?.reference, current.site?.reference) ||
              !equivalentProjection(previous.safety, current.safety)) group.ambiguous = true;
          // Expressions have no ordinary R5 choice. Equal visible projections
          // cannot establish which hidden expression belongs to a survivor.
          const before = previous.doseAndRate, after = current.doseAndRate;
          for (let slot = 0; slot < Math.max(before?.length ?? 0, after?.length ?? 0); slot++)
            if (!equalStructuredValues(before?.[slot]?.doseExpression, after?.[slot]?.doseExpression) ||
                !equalStructuredValues(before?.[slot]?.rateExpression, after?.[slot]?.rateExpression)) {
              group.ambiguous = true;
              break;
            }
          group.indices.push(index);
        }
      }
      for (const groups of projectionGroups.values())
        for (const group of groups) if (group.ambiguous)
          for (const index of group.indices) ambiguousSources.add(index);
    }
    const matchProjection = indexedProjectionMatcher(originalProjections, usedOriginalIndices, ambiguousSources);
    for (let j = 0; j < live.length; j++) {
      if (assigned[j] >= 0) continue;
      const current = liveProjection(live[j]);
      const exact = matchProjection(current);
      if (exact >= 0) {
        assigned[j] = exact;
        usedOriginalIndices.add(exact);
      }
    }
    const siteGroups = new Map<string, Set<number>>();
    for (let i = 0; i < step.component.length; i++)
      if (!usedOriginalIndices.has(i)) {
        const site = step.component[i].site?.concept;
        if (!site) continue;
        const key = matchingProjectionFingerprint(site);
        let group = siteGroups.get(key);
        if (!group) siteGroups.set(key, (group = new Set()));
        group.add(i);
      }
    for (let j = 0; j < live.length; j++) {
      if (assigned[j] >= 0 || ambiguousLive.has(j) || !live[j].site) continue;
      const site = live[j].site,
        key = matchingProjectionFingerprint(site),
        group = siteGroups.get(key);
      if (!group) continue;
      // A site identifies an edited source only when it is unique on both
      // sides. An inserted same-site row must not acquire the old condition.
      let shared = false;
      for (const index of liveSiteGroups.get(key) ?? []) {
        if (index === j || assigned[index] >= 0 || !equivalentProjection(site, live[index].site)) continue;
        shared = true;
        ambiguousLive.add(index);
      }
      if (shared) {
        ambiguousLive.add(j);
        for (const index of group)
          if (equivalentProjection(site, step.component[index].site?.concept)) ambiguousSources.add(index);
        continue;
      }
      let match = -1;
      for (const index of group) {
        if (!compatibleComponentIds(j, index) || !equivalentProjection(site, step.component[index].site?.concept)) continue;
        if (match >= 0) {
          ambiguousSources.add(match);
          ambiguousSources.add(index);
          match = -2;
        } else if (match === -2) ambiguousSources.add(index);
        else match = index;
      }
      if (match === -2) ambiguousLive.add(j);
      if (match >= 0) {
        assigned[j] = match;
        usedOriginalIndices.add(match);
        group.delete(match);
      }
    }
    // When a whole component was deleted, arbitrarily shifting unmatched
    // source rows would attach the wrong retained expression/site to a
    // survivor. Preserve unmatched original course data as provenance.
    const unclaimed: number[] = [],
      remainingLive: number[] = [];
    for (let i = 0; i < step.component.length; i++) if (!usedOriginalIndices.has(i) && !ambiguousSources.has(i)) unclaimed.push(i);
    for (let i = 0; i < live.length; i++) if (assigned[i] < 0 && !ambiguousLive.has(i)) remainingLive.push(i);
    let positionOnly: Set<number> | undefined;
    if (!componentCountChanged || (!ambiguousSources.size && !ambiguousLive.size &&
        unclaimed.length === 1 && remainingLive.length === 1)) {
      let unclaimedCursor = 0;
      for (const j of remainingLive) {
        const next = unclaimed[unclaimedCursor++];
        if (next !== undefined && compatibleComponentIds(j, next)) {
          assigned[j] = next;
          usedOriginalIndices.add(next);
          if (step.component[next].site?.reference) (positionOnly ??= new Set()).add(j);
        }
      }
    }
    for (let j = 0; j < live.length; j++) {
      const dosage = live[j];
      const oldIndex = assigned[j];
      const old = oldIndex >= 0 ? step.component[oldIndex] : undefined;
      const baseline = old ? sourceMember(old, sequence).row : undefined;
      const oldProjection = baseline && liveDosageProjection(baseline);
      const currentProjection = baseline && liveDosageProjection(dosage);
      const rawEqual = oldProjection !== undefined && equalStructuredValues(oldProjection, currentProjection);
      const clinicallyEqual = rawEqual || oldProjection !== undefined && equivalentProjection(oldProjection, currentProjection);
      const expanded = dosage as EzDosage;
      const datesEqual =
        old !== undefined &&
        equalStructuredValues(getDosageExcludedDates(dosage), getDosageExcludedDates(baseline!));
      const conditionsEqual =
        expanded.condition === undefined ||
        (old !== undefined && equivalentProjection(old.condition, expanded.condition));
      const safetyEqual =
        expanded.safety === undefined ||
        (old !== undefined && equivalentProjection(old.safety, expanded.safety));
      // An explicitly present but undefined native field is a clinician edit
      // clearing a previously retained R6-only BodyStructure reference.
      // An absent field means an ordinary strict R5 row, which cannot express
      // that reference and must continue to inherit it from retained source.
      const siteReferenceSpecified = Object.prototype.hasOwnProperty.call(expanded, "siteReference");
      const referenceEqual =
        !siteReferenceSpecified ||
        (old !== undefined && equivalentProjection(old.site?.reference, expanded.siteReference));
      // The ordinary R5 projection intentionally omits expression choices.
      // An explicitly supplied editable expression still owns its current
      // meaning; only an absent strict-R5 field can inherit the saved source.
      let expressionsEqual = true;
      if (old && clinicallyEqual)
        for (let index = 0; index < (expanded.doseAndRate?.length ?? 0); index++) {
          const liveEntry = expanded.doseAndRate![index];
          const oldEntry = old.doseAndRate?.[index];
          if ((Object.prototype.hasOwnProperty.call(liveEntry, "doseExpression") &&
               !equalStructuredValues(liveEntry.doseExpression, oldEntry?.doseExpression)) ||
              (Object.prototype.hasOwnProperty.call(liveEntry, "rateExpression") &&
               !equalStructuredValues(liveEntry.rateExpression, oldEntry?.rateExpression))) {
            expressionsEqual = false;
            break;
          }
        }
      if (!clinicallyEqual || !datesEqual || !conditionsEqual || !safetyEqual || !referenceEqual || !expressionsEqual)
        structuredChanged = true;
      // A clinical match can ignore Coding annotations; supplied current
      // conditions, safety and site references still own those fields on reuse.
      if (old && rawEqual && datesEqual && conditionsEqual && safetyEqual && referenceEqual && expressionsEqual &&
          (expanded.condition === undefined || equalStructuredValues(old.condition, expanded.condition)) &&
          (expanded.safety === undefined || equalStructuredValues(old.safety, expanded.safety)) &&
          (!siteReferenceSpecified || equalStructuredValues(old.site?.reference, expanded.siteReference))) {
        components.push(sourceMember(old, sequence).native);
        continue;
      }
      // Read this edited R5 row into the clinical model, then restore only
      // source-owned fields whose own live slot still matches its baseline.
      // This is the same native restoration rule as compact row imports.
      const local: CompactCourseRow = { rowIndex: j, sequence, stepCount: retainedSteps.length };
      if (old && baseline) {
        // Unlike compact deltas, a historical full component also contains
        // modifiers that R5 represents directly. Only the live row owns those;
        // the original list stays in the full-course reconciliation source.
        const { modifierExtension: _modifiers, ...sourceFields } = old;
        local.component = positionOnly?.has(j) && old.site?.reference
          ? { ...sourceFields, site: { ...old.site, reference: undefined } } : sourceFields;
        if (positionOnly?.has(j)) addWarning(warnings,
          "A site reference without established row identity was retained as source provenance rather than attached by position.");
        local.baseline = {
          condition: compactProjectionFingerprint(r5ConditionBaseline(baseline)),
          safety: compactProjectionFingerprint(r5SafetyBaseline(baseline)),
          site: compactProjectionFingerprint({
            concept: baseline.site,
            reference: (baseline as EzDosage).siteReference,
          }),
          doseAndRate: old.doseAndRate?.map((entry, index) => ({
            ...(entry.doseExpression || entry.doseQuantity || entry.doseRange
              ? {
                  dose: compactProjectionFingerprint({
                    doseQuantity: baseline.doseAndRate?.[index]?.doseQuantity,
                    doseRange: baseline.doseAndRate?.[index]?.doseRange,
                  }),
                }
              : {}),
            ...(entry.rateExpression || entry.rateQuantity || entry.rateRange || entry.rateRatio
              ? {
                  rate: compactProjectionFingerprint({
                    rateQuantity: baseline.doseAndRate?.[index]?.rateQuantity,
                    rateRange: baseline.doseAndRate?.[index]?.rateRange,
                    rateRatio: baseline.doseAndRate?.[index]?.rateRatio,
                  }),
                }
              : {}),
          })),
        };
        // The imported native facts include both core and Timing-local carrier
        // offsets. Their wire representation must not change restoration.
        const offsets = sourceMember(old, sequence).native.schedule?.recurrence;
        if (offsets?.startOffset !== undefined || offsets?.endOffset !== undefined) {
          local.timingOffsets = {
            startOffset: simpleQuantityForR5(offsets.startOffset),
            endOffset: simpleQuantityForR5(offsets.endOffset),
          };
          local.baseline.timing = offsetCadenceFingerprint(baseline.timing);
        }
      }
      const fresh = old
        ? restoreComponentDelta(dosage, local, warnings, sourceContext).dosage
        : administrationFromR5(dosage, sourceContext);
      components.push(fresh);
    }
    steps.push(stageFromFields(editedR6Step, components));
  }
  const { renderedInstruction: retainedInstruction, step: _retainedSteps, ...retainedFields } = retained;
  const unchangedInstruction = retainedInstruction ?? baselineInstruction;
  const replacementPrimitive = (course as Omit<FhirR6DosageInstruction, "step"> | undefined)?._renderedInstruction;
  const primitiveChanged = replacementPrimitive !== undefined &&
    !equalStructuredValues(replacementPrimitive, retained._renderedInstruction);
  const currentHeader: Omit<FhirR6DosageInstruction, "step"> = {
    ...retainedFields,
    ...(course?.id !== undefined ? { id: course.id } : {}),
    ...(course?.extension !== undefined ? { extension: course.extension } : {}),
    ...(course?.modifierExtension !== undefined ? { modifierExtension: course.modifierExtension } : {}),
    ...(course?.repeatCycle !== undefined ? { repeatCycle: course.repeatCycle } : {}),
    ...(course?.safety !== undefined ? { safety: course.safety } : {}),
    ...(replacementPrimitive !== undefined ? { _renderedInstruction: replacementPrimitive } : {}),
    ...(editedInstruction !== undefined
      ? { renderedInstruction: editedInstruction }
      : !structuredChanged && unchangedInstruction !== undefined
      ? { renderedInstruction: unchangedInstruction }
      : {}),
  };
  if (unchangedInstruction !== undefined && currentHeader.renderedInstruction !== unchangedInstruction && !primitiveChanged)
    removeInstructionTranslations(currentHeader);
  const result = courseFromFields(currentHeader, steps, editedInstruction !== undefined ? true : undefined);
  if (structuredChanged && editedInstruction === undefined && unchangedInstruction !== undefined) {
    addWarning(
      warnings,
      "Structured dosage fields changed; the original rendered instruction was retained as source provenance instead of displayed as the current instruction."
    );
  }
  // Replacing active annotations does not delete the saved reconciliation
  // history. Keep its flat source children before retaining this snapshot.
  if (course?.extension !== undefined)
    for (const extension of retained.extension ?? [])
      if (extension.url === DOSAGE_RECONCILIATION_SOURCE_URL)
        sourceFragments.push(...(extension.extension ?? []));
  if ((structuredChanged || preserveRetainedMarkers || primitiveChanged ||
      editedInstruction !== undefined && editedInstruction !== unchangedInstruction) && retainedSource)
    sourceFragments.unshift(sourceWithoutNestedHistory(retainedSource));
  return withReconciliationSources(withReconciliationWarnings(result, warnings), sourceFragments);
}

/** Matching coded duration units may use different display labels. All other
 * submitted fields, including qualifiers and annotations, still own conflicts. */
function equalRepeatCycle(left: object, right: object): boolean {
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  if (a.system !== undefined && a.code !== undefined && a.system === b.system && a.code === b.code) {
    const { unit: _leftLabel, ...leftFields } = a;
    const { unit: _rightLabel, ...rightFields } = b;
    return equalStructuredValues(leftFields, rightFields);
  }
  return equalStructuredValues(left, right);
}

/** A decoded empty-course source can occupy an R5 row without owning a dose.
 * Any live clinical field, including recognized exclusions, makes it a member. */
function isSourceOnlyCarrier(carrier: FhirDosage | EzDosage): boolean {
  return carrier.modifierExtension?.length === 1 &&
    carrier.modifierExtension[0].url === DOSAGE_DETAILS_R5_URL &&
    Object.keys(carrier).every(key => {
      if (key === "text" || key === "_text" || key === "_sequence" || key === "modifierExtension" || key === "id") return true;
      if (key === "extension") return !carrier.extension?.some(item => item.url === DOSAGE_EXCLUDED_WEEKDAYS_R5_URL);
      if (key === "sequence") return carrier.sequence === undefined || carrier.sequence === 1;
      const value = (carrier as Record<string, unknown>)[key];
      return value === undefined || Array.isArray(value) && value.length === 0;
    });
}

export function courseFromR5(
  dosages: readonly (FhirDosage | EzDosage)[],
  renderedInstruction?: string,
  course?: EzCourseMetadata,
  options?: { resolvedPhaseSequences?: readonly number[] },
  sourceContext = false,
  classifiedCarriers?: Set<number>
): CanonicalCourse {
  if (dosages.some(compactCourseMarker))
    return reconcileNativeCompactCourse(
      dosages,
      renderedInstruction,
      course,
      options?.resolvedPhaseSequences,
      sourceContext
    );
  // Import historical complete-course markers without emitting them again.
  // Earlier persisted R5 rows can carry an entire source course. Select the
  // first structurally usable snapshot deterministically; keep malformed or
  // disagreeing copies once as inert course-level source provenance.
  let original: FhirExtension | undefined;
  let retained: FhirR6DosageInstruction | undefined;
  let retainedSource: FhirExtension | undefined;
  const reconciliationSources: FhirR6Extension[] = [];
  let preserveRetainedMarkers = false, retainedHasNoMembers = false;
  // A mixed-codec caller reuses this classification to align real members;
  // source carriers must consume no slot in its historical-member cursor.
  let sourceCarrierIndices = classifiedCarriers;
  const warnings: string[] = [];
  for (let index = 0; index < dosages.length; index++) {
    const dosage = dosages[index];
    for (const extension of dosage.modifierExtension ?? []) {
      if (extension.url !== DOSAGE_DETAILS_R5_URL) continue;
      if (
        Object.keys(extension).some((key) => key !== "url" && key !== "extension") ||
        extension.extension?.some((child) => child.url !== "dosageDetails")
      ) {
        reconciliationSources.push(extension);
        preserveRetainedMarkers = true;
      }
      const markers = extension.extension?.filter((value) => value.url === "dosageDetails") ?? [];
      if (!markers.length) {
        reconciliationSources.push(extension);
        preserveRetainedMarkers = true;
        addWarning(
          warnings,
          "Malformed retained R6 course metadata was preserved; live R5 fields remain available for correction."
        );
        continue;
      }
      for (const child of markers) {
        if (original && equalStructuredValues(child, original)) {
          if (retainedHasNoMembers && isSourceOnlyCarrier(dosage))
            (sourceCarrierIndices ??= new Set()).add(index);
          continue;
        }
        const parsed = decodeCourseDetails(child);
        if (!parsed) {
          reconciliationSources.push(extension);
          preserveRetainedMarkers = true;
          addWarning(
            warnings,
            "Malformed retained R6 course metadata was preserved; live R5 fields remain available for correction."
          );
          continue;
        }
        const hasNoMembers = !(parsed.step ?? []).some(step => step.component.length);
        if (hasNoMembers && isSourceOnlyCarrier(dosage))
          (sourceCarrierIndices ??= new Set()).add(index);
        if (retained) {
          reconciliationSources.push(extension);
          preserveRetainedMarkers = true;
          addWarning(
            warnings,
            "Retained R6 course snapshots differ; the first valid snapshot was merged and all raw snapshots were preserved."
          );
          continue;
        }
        retained = parsed;
        retainedHasNoMembers = hasNoMembers;
        original = child;
        retainedSource = extension;
      }
    }
  }
  let instructionMarker: FhirExtension | undefined;
  for (const dosage of dosages) {
    instructionMarker = dosage.extension?.find(isRenderedInstructionMarker);
    if (instructionMarker) break;
  }
  const snapshot = instructionBaseline(instructionMarker);
  const savedInstruction = snapshot.instruction,
    hasInstructionBaseline = snapshot.complete;
  let instructionStillMatches = hasInstructionBaseline && snapshot.rows.length === dosages.length;
  let textWasEdited = false,
    allTexts = true;
  let structuredWasEdited = false, allTextsWereEdited = true;
  let effectiveDosages: readonly (FhirDosage | EzDosage)[] = dosages;
  let unverifiedAuthoredRows: Set<FhirDosage | EzDosage> | undefined;
  for (let index = 0; index < dosages.length; index++) {
    const dosage = dosages[index];
    // Companion translations can own directions without a scalar source value.
    // The existing reader excludes ID-only and empty translation annotations.
    const unownedText = !hasInstructionBaseline &&
      (dosage.text?.trim() || dosage._text && getPrimitiveTranslations(dosage._text)) &&
      !getFreshDoseSource(dosage);
    if (!hasInstructionBaseline && !dosage.extension?.length) {
      if (unownedText) (unverifiedAuthoredRows ??= new Set()).add(dosage);
      continue;
    }
    const before = hasInstructionBaseline ? snapshot.rows[index] : undefined;
    const projection = before?.projection ?? getDosageSourceProjectionFingerprint(dosage),
      text = before?.text ?? getDosageSourceTextFingerprint(dosage);
    if (projection === undefined || text === undefined) {
      if (unownedText && projection === undefined && text === undefined)
        (unverifiedAuthoredRows ??= new Set()).add(dosage);
      continue;
    }
    const projectionMatches = matchesDosageProjectionFingerprint(dosage, projection);
    const textMatches = text === dosageTextFingerprint(dosage);
    if (!projectionMatches || !textMatches) instructionStillMatches = false;
    if (!textMatches) textWasEdited = true;
    else allTextsWereEdited = false;
    if (!projectionMatches) structuredWasEdited = true;
    if (typeof dosage.text !== "string" || !dosage.text.length) allTexts = false;
    if (!projectionMatches && textMatches && rowTextCanBeRetired(dosage)) {
      if (dosage.text !== undefined || dosage._text !== undefined)
        reconciliationSources.push(retainedRowTextSource(dosage, index));
      if (effectiveDosages === dosages) effectiveDosages = dosages.slice();
      (effectiveDosages as (FhirDosage | EzDosage)[])[index] = retireRowText(dosage);
      allTexts = false;
    }
  }
  let clinicianEditedText: string | undefined;
  if (hasInstructionBaseline && !instructionStillMatches && allTexts && textWasEdited &&
      (!structuredWasEdited || allTextsWereEdited)) {
    clinicianEditedText = "";
    for (let i = 0; i < effectiveDosages.length; i++)
      clinicianEditedText += (i ? "; " : "") + effectiveDosages[i].text;
  }
  const preservedInstruction = instructionStillMatches ? savedInstruction : clinicianEditedText;
  const explicitCourseInstruction = course?.renderedInstruction !== undefined &&
    (!hasInstructionBaseline || course.renderedInstruction !== savedInstruction)
    ? course.renderedInstruction : undefined;
  // Baseline wording is reusable only while its structure is unchanged;
  // never pass it to reconciliation as an explicit replacement instruction.
  const replacementInstruction = explicitCourseInstruction ?? renderedInstruction ?? clinicianEditedText;
  const currentInstruction = replacementInstruction ?? preservedInstruction;
  const unchangedBaseline = instructionStillMatches && savedInstruction !== undefined && replacementInstruction === undefined;
  const membersCovered = unchangedBaseline && snapshot.sourceAgreement !== false;
  let headerCovered = membersCovered || unchangedBaseline && snapshot.sourceTextAgreed === true;
  const instructionSource =
    instructionMarker && (!instructionStillMatches ||
      replacementInstruction !== undefined && replacementInstruction !== savedInstruction ||
      hasUnrecognizedEditMetadata(instructionMarker))
      ? instructionMarker
      : undefined;
  if (savedInstruction !== undefined && hasInstructionBaseline && !instructionStillMatches)
    addWarning(
      warnings,
      "Structured dosage fields changed; the previous rendered instruction was retained only as source provenance."
    );
  if (retained) {
    const retainedSteps = retained.step ?? [];
    // A valid R6 course can have no steps. Its R5 representation is a
    // non-administration Dosage.text row carrying the complete typed source,
    // not an invented active dose. Restore it without manufacturing a step.
    const carrier = effectiveDosages[0];
    if (
      effectiveDosages.length === 1 &&
      sourceCarrierIndices?.has(0) &&
      carrier
    ) {
      const instruction = currentInstruction ?? carrier.text;
      if (carrier.id !== undefined || carrier._text !== undefined || carrier._sequence !== undefined || carrier.extension?.length)
        reconciliationSources.push(retainField("r5SourceCarrier", {
          ...(carrier.id !== undefined ? { id: carrier.id } : {}),
          ...(carrier._text !== undefined ? { _text: carrier._text } : {}),
          ...(carrier._sequence !== undefined ? { _sequence: carrier._sequence } : {}),
          ...(carrier.extension?.length ? { extension: carrier.extension } : {}),
        }));
      // Even an incomplete clinician-authored stage is live editable data.
      // This carrier has no administration: merge its explicit stage edits
      // without treating the carrier's Dosage.text as an active component.
      const emptySteps = retainedSteps.map((step) => stageFromFields(step, []));
      let edited = false;
      const editedSequences = new Set<number>();
      for (const item of course?.step ?? []) {
        const { sequence, ...fields } = item;
        // Empty-stage metadata is an address into the existing ordered
        // course, not a request to synthesize missing clinical stages. The
        // only legal addition is one adjacent slot; all other indices remain
        // recoverable as inert edit provenance, never a huge allocation.
        if (
          !Number.isSafeInteger(sequence) ||
          sequence < 1 ||
          sequence > emptySteps.length + 1 ||
          editedSequences.has(sequence)
        ) {
          reconciliationSources.push(retainedCourseStepSource(item));
          addWarning(
            warnings,
            "Invalid or duplicate empty-stage metadata remained recoverable as source provenance."
          );
          continue;
        }
        editedSequences.add(sequence);
        if (sequence === emptySteps.length + 1) emptySteps.push({ administrations: [] });
        const prior = (emptySteps[sequence - 1].provenance as Omit<FhirR6DosageStep, "component">) ?? {};
        const merged = r6StepMetadata({ ...r5StepMetadata(prior), ...fields });
        if (!equalStructuredValues(prior, merged)) edited = true;
        emptySteps[sequence - 1] = stageFromFields(merged, []);
      }
      const currentEmptySteps = ownsEmptyStageMembership(course)
        ? emptySteps.filter((_, index) => editedSequences.has(index + 1)) : emptySteps;
      if (currentEmptySteps.length !== emptySteps.length) edited = true;
      const { step: _originalSteps, renderedInstruction: _originalInstruction, ...originalHeader } = retained;
      const {
        step: _editedSteps,
        renderedInstruction: _replacementInstruction,
        ...replacementHeader
      } = course ?? {};
      const header = { ...originalHeader, ...replacementHeader };
      // A translation belongs to its original wording. Keep unrelated Element
      // annotations active; the existing retained source archives the old text
      // and translation together. An explicit replacement companion owns itself.
      const primitiveChanged = replacementHeader._renderedInstruction !== undefined &&
        !equalStructuredValues(replacementHeader._renderedInstruction, retained._renderedInstruction);
      if (instruction !== retained.renderedInstruction && !primitiveChanged)
        removeInstructionTranslations(header);
      if (instruction !== retained.renderedInstruction || !equalStructuredValues(originalHeader, header))
        edited = true;
      const updated = courseFromFields(
        { ...header, ...(instruction !== undefined ? { renderedInstruction: instruction } : {}) },
        currentEmptySteps
      );
      if (edited)
        addWarning(
          warnings,
          "Edited R5 text or course metadata superseded the original zero-step R6 source; source preserved."
        );
      // A caller may replace course.extension with a fresh annotation.
      // Historical reconciliation sources are not active annotations:
      // preserve their existing flat children exactly once BEFORE replacing
      // the active extension array and flattening the latest source marker.
      const oldSources: FhirR6Extension[] = [];
      if (course?.extension !== undefined)
        for (const extension of retained.extension ?? []) {
          if (extension.url === DOSAGE_RECONCILIATION_SOURCE_URL)
            oldSources.push(...(extension.extension ?? []));
        }
      return withPreservedSourceExtension(
        withReconciliationSources(withReconciliationWarnings(updated, warnings), [
          ...reconciliationSources,
          ...oldSources,
          ...(edited && retainedSource ? [sourceWithoutNestedHistory(retainedSource)] : []),
        ]),
        instructionSource
      );
    }
    // An edited component instruction is not a new whole-course instruction.
    // Keep that component text, but let structured phases drive the summary
    // unless the caller explicitly supplied a complete replacement course SIG.
    const result = reconcileNativeRetainedCourse(
      retained,
      effectiveDosages,
      replacementInstruction,
      course,
      preserveRetainedMarkers,
      warnings,
      retainedSource,
      reconciliationSources,
      sourceContext,
      instructionStillMatches ? savedInstruction : undefined,
      sourceCarrierIndices
    );
    return withPreservedSourceExtension(result, instructionSource ??
      (savedInstruction !== undefined && result.instruction !== savedInstruction ? instructionMarker : undefined));
  }
  // An all-empty editable R5 projection has no dosage carrier. Its course
  // annotation is the only saved source; retain deleted drafts as inert
  // provenance before the R6 writer replaces the active draft annotation.
  if (course?.step !== undefined) {
    const savedIndices = retainedDraftStepIndices(course);
    if (savedIndices) {
      const current = new Set(course.step.map(item => item.sequence));
      if (savedIndices.some(index => !current.has(index + 1))) {
        const marker = course.extension?.find(item => item.url === R6_DRAFT_STEPS_SOURCE_URL);
        if (marker) reconciliationSources.push(marker);
      }
    }
  }
  const header:Omit<FhirR6DosageInstruction,"step"> & {step?:EzCourseMetadata["step"]}=Object.assign({},course);
  delete header.step;
  if (currentInstruction !== undefined) header.renderedInstruction = currentInstruction;
  else {
    delete header.renderedInstruction;
    if (effectiveDosages.length === 1 && effectiveDosages[0].text) {
      const row = effectiveDosages[0];
      header.renderedInstruction = row.text;
      // This header is a copy of the single member, not an independent
      // direction. Its translations also cover the copy on re-export.
      if (row._text && getPrimitiveTranslations(row._text) && !getPrimitiveTranslations(header._renderedInstruction))
        headerCovered = true;
    }
  }
  // Whole-course and parser source proofs have already been selected above.
  // A fresh unmarked member's wording remains authored source beside its facts.
  const importMember = (row: FhirDosage | EzDosage): CanonicalAdministration => {
    const member = administrationFromR5(row, sourceContext);
    const provenance = member.provenance!;
    if (unverifiedAuthoredRows?.has(row) && provenance.sourceTextVerified === undefined)
      provenance.sourceTextVerified = false;
    return member;
  };
  if (effectiveDosages.length === 1 && !course?.step?.length) {
    const row = effectiveDosages[0],
      sequence = row.sequence ?? 1;
    if (!Number.isInteger(sequence))
      addWarning(
        warnings,
        "Invalid Dosage.sequence was preserved in the component and projected into the first stage for correction."
      );
    const result = courseFromFields(header, [
      { administrations: [importMember(row)] },
    ], replacementInstruction !== undefined ? true : snapshot.sourceAgreement, headerCovered, membersCovered);
    return withPreservedSourceExtension(
      withReconciliationSources(withReconciliationWarnings(result, warnings), reconciliationSources),
      instructionSource
    );
  }
  const groups = new Map<number, CanonicalAdministration[]>();
  for (const row of effectiveDosages) {
    const requested = row.sequence ?? 1,
      sequence = Number.isInteger(requested) ? requested : 1;
    if (sequence !== requested)
      addWarning(
        warnings,
        "Invalid Dosage.sequence was preserved in the component and projected into the first stage for correction."
      );
    let members = groups.get(sequence);
    if (!members) groups.set(sequence, (members = []));
    members.push(importMember(row));
  }
  const metadata = new Map<number, NonNullable<EzCourseMetadata["step"]>[number]>();
  for (const step of course?.step ?? []) {
    if (!Number.isInteger(step.sequence) || metadata.has(step.sequence)) {
      reconciliationSources.push(retainedCourseStepSource(step));
      addWarning(
        warnings,
        "Course step metadata with an invalid or duplicate sequence was retained as source provenance."
      );
      continue;
    }
    metadata.set(step.sequence, step);
  }
  const sequences = new Set([...groups.keys(), ...metadata.keys()]);
  for (const sequence of metadata.keys())
    if (!groups.has(sequence)) {
      addWarning(
        warnings,
        "Course step metadata without a live dosage was retained as an empty stage for clinician correction."
      );
      break;
    }
  const stages: CanonicalStage[] = [];
  for (const sequence of [...sequences].sort((a, b) => a - b))
    stages.push(stageFromFields(r6StepMetadata(metadata.get(sequence) ?? {}), groups.get(sequence) ?? []));
  const result = courseFromFields(header, stages,
    replacementInstruction !== undefined ? true : snapshot.sourceAgreement, headerCovered, membersCovered);
  return withPreservedSourceExtension(
    withReconciliationSources(withReconciliationWarnings(result, warnings), reconciliationSources),
    instructionSource
  );
}
