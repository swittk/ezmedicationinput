import { argumentPresentation, type PresentationArgument } from "./argument-presentation";
import { LexKind } from "../lexer/token-types";
import type { Token } from "../parser-state";
import { hardConditionDelimiter } from "./condition-source";
import { routeHintFromAnatomy, resolveBodySiteAnatomyDefinition } from "../body-site-grammar";
import { selectedDestinationSource, measuredParticipantRole } from "../action-complements";
import { selectedMaterialNominal } from "./nominal-coordination";
import { isSelectedProductPurpose, selectedActionBinding, recordSelectedActionRefinement, replaceSelectedActionEvents, publishSelectedActionIndication, preserveSelectedActionOrigin, selectedActionDescendsFrom,
  selectedActionOrigin, selectedActionPredecessor, selectedMeasuredMaterialGroup, type BoundAction } from "../action-origin";
import { codingSystemWithSnomedDefault } from "../snomed";
import { localAsNeededLabels, recurringEventLabels } from "../locale-realization";
import { defaultSymptomForWording } from "../symptom-terminology";
import { repeatAccompaniment, repeatCadenceAdjunct, isCadenceArgument, isLocalRepeatEvent, isIndicatedRepeatEvent, isRepeatOccurrence, repeatCourse, selectedCadenceTimeArgument } from "./cadence-argument";
import { NativePortIndex, type NativeObservedPort } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { buildTranslationPrimitiveElement } from "../fhir-translations";
import { introducedAmountRange, selectedUnitPeriod } from "./quantity-lexicon";
import { measuredWordingTargets, selectNativeAdditionalInstruction } from "./instruction-wording";
import { hasRegisteredReferenceWording } from "../advice-locale-adapter";
import { getMedicationInstructionConcept, isReciprocalManner, repeatObject, isElapsedRepeatReference, isMedicationDosageFormConcept } from "../instruction-concept-terminology";
import { composedAdviceCodingDefinition, composedCodedAdviceActions, hasAdviceArgumentFacts,
  isStockAdditionalInstructionWording, registeredMedicationMaterialReference } from "../advice";
import { AdviceArgumentRole, AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming, RouteCode } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface } from "../relation-terminology";
import { ACTION_DIRECTIVE_PREFIXES, coordinationConnectorKind, CLOCK_LEAD_TOKENS, CONNECTORS, EVERY_INTERVAL_TOKENS_DATA, normalizeTokenLower, isInstructionQuantityNominalConnector } from "./lexical-classes";
import { hasRecurringSchedule } from "./schedule-recurrence";
import { argumentEventTiming, codingEquivalent, frameActionDefinition, isClockTimeArgument, sameArgumentQuantity, argumentContainsAmountOccurrence } from "../instruction-graph-ownership";
import { acceptsElidedRepeatDose, isRepeatedAdministrationAction } from "../instruction-action-terminology";
import { registeredMethodFeature } from "./method-lexicon";
import type { MedicationInstructionActionDefinition, AdviceArgument, AdviceFrame, CanonicalAdditionalInstructionExpr, CanonicalSourceSpan, ParseOptions, TextRange } from "../types";
import type { HpsgClockDaughter, HpsgClosedInstructionCondition, HpsgConditionFeature, HpsgInstructionFeature, HpsgInstructionDirective, HpsgInstructionAmount, HpsgClinicalAdjunctFeature, HpsgDurationComplement, HpsgInstructionManner, HpsgInstructionSupport, HpsgDoseFeature, HpsgMethodFeature, HpsgRouteFeature, HpsgScheduleFeature, HpsgScheduleConstraintDaughter, HpsgSign, HpsgSiteFeature, HpsgSynsem } from "./signature";
import type { HpsgEventComplement, HpsgEventNominal, HpsgEventSelection } from "./event-constituents";
import type { HpsgUnificationContext, IndependentActionSource, NativeProcedureSequenceSource, NativeUnificationSource } from "./unification";
import { canPlanNativeUnification } from "./native-unification-context";
import { JoinedVector, SourceCursor, materialize, phasePrefixes, type SourceVector, type PhaseList, foldPhaseRow, nativeSourceMeaning } from "./source-history";
import { conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { withholdingSenseOwner } from "./withholding-source";

/** This quantitative vehicle is the actual final complement of the
 * selected preparation, distinct from its earlier product Amount. */
export function selectedPreparationVehicle(action: AdviceFrame, amountEnd: number): readonly AdviceArgument[] | undefined {
  let selected: AdviceArgument[] | undefined, extent = amountEnd;
  for (const arg of action.args) {
    if (arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Substance ||
        !arg.span || !arg.relation) continue;
    const grouped = selectedMeasuredMaterialGroup(arg);
    if (arg.span.start < extent || !selected && !arg.quantity && !grouped ||
        selected && (arg.quantity || grouped || arg.relation !== selected[0].relation || !selectedMaterialNominal(arg))) return;
    extent = arg.span.end;
    (selected ??= []).push(arg);
  }
  if (extent === action.span.end) return selected;
}

/** The independently selected affirmative command and a permission share
 * the same original medication and meal argument evidence. */
export function mealCounselAction(action: AdviceFrame): boolean {
  return !action.modality && !action.polarity && action.force === AdviceForce.Sequence && sameMedicationMeal(action);
}

/** A permission offers an action; it does not require a change to a regimen. */
export function permissiveAction(action: AdviceFrame): boolean {
  if (action.polarity === AdvicePolarity.Negate) return false;
  switch (action.modality) {
    case AdviceModality.May:
    case AdviceModality.Can:
    case AdviceModality.Might:
    case AdviceModality.Could: return true;
    default: return false;
  }
}

/** This Action's sole qualifier is WITH the meal; an optional direct
 * Object refers to the same medicine, not to a separately selected drug,
 * procedure Site, material, opaque Object or another timing. */
export function sameMedicationMeal(action: AdviceFrame): boolean {
  if (action.predicate.semanticClass !== "administration" || !action.args.length || action.args.length > 2) return false;
  let meal = false;
  for (const argument of action.args) {
    if (argument.role === AdviceArgumentRole.Object && registeredMedicationMaterialReference(argument)) continue;
    if (meal || argument.role !== AdviceArgumentRole.Time || argument.relation !== AdviceRelation.With ||
        argumentEventTiming(argument) !== EventTiming.Meal) return false;
    meal = true;
  }
  return meal;
}

/** The registered separable operation has already selected an elapsed
 * After argument, which times the action rather than prescribing a course. */
export function selectedElapsedManipulation(action: AdviceFrame, withCadence = false): AdviceArgument | undefined {
  const original = selectedActionOrigin(action), definition = selectedLexicalActionDefinition(original);
  if (definition?.realizer !== "separable-object-relation" || !definition.procedural ||
      definition.definesDose || definition.primaryAdministrationHead || definition.administrationMethod ||
      action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
      original.args.length < 1 || original.args.length > 2) return;
  const duration = original.args[original.args.length - 1], object = original.args.length === 2 ? original.args[0] : undefined;
  if (duration.role !== AdviceArgumentRole.Duration || duration.relation !== AdviceRelation.After ||
      !duration.quantity?.unit || duration.span?.end !== original.span.end ||
      object && (object.role !== AdviceArgumentRole.Object || !object.span || object.quantity ||
        object.administrationSiteReference || object.medicationReferenceI18n || object.span.end > duration.span.start)) return;
  if (withCadence ? action.args.length !== original.args.length + 1 : action.args.length !== original.args.length) return;
  if (action.args[0] !== original.args[0] || object && action.args[1] !== duration) return;
  const cadence = withCadence ? action.args[action.args.length - 1] : undefined;
  if (cadence ? !isCadenceArgument(cadence) || !cadence.span || cadence.span.start < original.span.end ||
      cadence.span.end !== action.span.end : duration.span.end !== action.span.end) return;
  return duration;
}

/** An intrinsic withholding directive is not affirmative care even when
 * its surface is an imperative and its Object has no selected Dose. */
export function affirmativeProcedure(frame: AdviceFrame, definition?: MedicationInstructionActionDefinition): boolean {
  return !!definition?.procedural && frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
    frame.predicate.semanticClass !== "withhold-administration";
}

/** A procedure can close on its own clock, registered Event or selected object
 * duration. Both chart receivers use the original frame, not its wording. */
export function closedProcedureTimeFrame(action: AdviceFrame, options?: ParseOptions): boolean {
  const range = action.span;
  const def = frameActionDefinition(action, options);
  if (!def || !affirmativeProcedure(action, def) || def.definesDose || def.primaryAdministrationHead || !action.args.length)
    return false;
  let localTime = false, duration = false;
  for (let i = 0; i < action.args.length; i++) {
    const arg = action.args[i];
    if (!arg.span || arg.span.start < range.start || arg.span.end > range.end ||
        arg.role === AdviceArgumentRole.Amount || arg.medicationReferenceI18n || arg.administrationSiteReference)
      return false;
    if (arg.role === AdviceArgumentRole.Duration && arg.quantity) duration = true;
    else if (arg.role === AdviceArgumentRole.Time &&
        (argumentEventTiming(arg) || isClockTimeArgument(arg) || arg.authoredPhrase && arg.normalized)) localTime = true;
  }
  // A complete object-duration procedure selects its own interval,
  // just as it can select its own clock after an independent boundary.
  return localTime || duration && def.argumentParser === "object-duration" && action.args[0].role === AdviceArgumentRole.Object;
}

/** A selected companion is already an argument of the same Action.
 * Its local row is evidence, not another Action or medication occurrence. */
export function selectedMaterialEvent(event: HpsgEventSelection | undefined, owner: AdviceFrame | undefined,
  acceptsExclusion = false): HpsgEventSelection | undefined {
  return selectedCompanionEvent(event, owner, acceptsExclusion, false);
}

/** A registered With argument may be literal when no provider supplies
 * its Material concept. It remains advice owned by the same Action. */
export function selectedApplicationCompanionEvent(event: HpsgEventSelection | undefined,
  owner: AdviceFrame | undefined): HpsgEventSelection | undefined {
  return selectedCompanionEvent(event, owner, false, true);
}

/** One original application keeps its explicitly selected Site, one
 * companion and a separate complete cadence. No participant supplies an Amount. */
export function selectedCadencedApplication(s: HpsgSynsem, end: number) {
  const { head, valence, cont } = s;
  const action = valence.instructionActions?.length === 1 && valence.instructionActions[0];
  const timing = valence.temporal?.recurrenceRanges, source = head.schedule?.sourceRanges;
  if (!action || !head.method?.applicationVerb || head.method.requiresPreparation || head.method.doseReference ||
      head.dose || valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      cont.utterance || cont.condition || cont.guard || cont.coordinationMarker || cont.clinicalAdjunct ||
      valence.site?.actionOwner !== action || valence.site.coordination || action.polarity || action.modality ||
      action.force !== AdviceForce.Sequence || action.args.length !== 2 || action.args[0].role !== AdviceArgumentRole.Site ||
      !selectedActionOwnsMethod(action, head.method) || !valence.temporal?.independentCadence ||
      timing?.length !== 1 || source?.length !== 1 || !equalStructuredValues(timing[0], source[0]) ||
      action.span.end > timing[0].start || timing[0].end !== end || cont.eventSelections?.length !== 1) return;
  const event = selectedApplicationCompanionEvent(cont.eventSelections[0], action);
  if (event && !event.arguments![0].quantity) return event;
}

function selectedCompanionEvent(event: HpsgEventSelection | undefined, owner: AdviceFrame | undefined,
  acceptsExclusion: boolean, allowsLiteral: boolean): HpsgEventSelection | undefined {
  if (!owner || event?.owner !== owner || event.kind !== "complement" || event.representation !== "instruction" ||
      event.daughters.length !== 1 || event.arguments?.length !== 1 || event.timing || event.condition ||
      event.instruction?.attachment !== "administration" || event.instruction.frames?.length !== 1) return;
  const arg = event.arguments[0], constituent = event.daughters[0];
  if (!arg.span || arg.span.end !== event.source.end || arg.span.start < event.source.start ||
      (arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Substance &&
        !(allowsLiteral && arg.role === AdviceArgumentRole.Object && !arg.conceptId &&
          !arg.medicationReferenceI18n && !arg.administrationSiteReference && !arg.quantity)) ||
      (arg.relation !== AdviceRelation.With && !(acceptsExclusion && arg.relation === AdviceRelation.Without)) ||
      constituent.relation !== arg.relation || constituent.nominal.action ||
      constituent.nominal.actionSynsem || constituent.quantity || constituent.unresolved ||
      owner.args.indexOf(arg) < 0 || event.instruction.frames[0].args.length !== 1 ||
      event.instruction.frames[0].args[0] !== arg) return;
  return event;
}

/** A closed independent Site row may select a separately measured With
 * participant. The typed medium and optional intrinsic elapsed argument are
 * local procedure arguments, not an authored medication Amount or cadence. */
export function selectedLocatedMaterialProcedure(source: HpsgSynsem, action: AdviceFrame): AdviceArgument | undefined {
  const rows = source.valence.instructions, row = rows?.[0];
  const [site, medium, elapsed] = action.args;
  const origin = intrinsicActionDirective(action)?.frame;
  if (!row || row.attachment !== "independent" || row.frames?.length !== 1 || row.frames[0] !== action ||
      source.head.method || source.head.dose || source.head.schedule || action.force !== AdviceForce.Sequence ||
      action.polarity || action.modality || action.args.length !== (elapsed ? 3 : 2) ||
      !site?.span || site.span.start < action.span.start || site.role !== AdviceArgumentRole.Site || site.relation ||
      site.medicationReferenceI18n || site.administrationSiteReference || selectedActionDoseArgument(action) ||
      !medium?.span || !medium.quantity || !selectedMaterialNominal(medium) ||
      medium.relation !== AdviceRelation.With || site.span.end > medium.span.start ||
      medium.medicationReferenceI18n || medium.administrationSiteReference ||
      !origin || selectedActionOrigin(origin) !== selectedActionOrigin(action) ||
      selectedActionAttachment(action, undefined, undefined, medium) !== "procedure") return;
  if (elapsed ? !elapsed.span || elapsed.span.start < medium.span.end || elapsed.span.end !== action.span.end ||
      elapsed !== selectedActionLocalDuration(action) : medium.span.end !== action.span.end) return;
  const events = source.cont.eventSelections;
  if (events?.length) {
    const event = events.length === 1 && selectedMaterialEvent(events[0], action);
    if (!event || event.arguments?.[0] !== medium || rows?.length !== 2 || rows[1] !== event.instruction) return;
  } else if (rows?.length !== 1) return;
  return medium;
}

/** The affirmative preparation selected a direct substance or container. Its identity
 * is not a dose or a reference to one, and no preposition is required. */
export function directPreparationNominal(action: AdviceFrame, arg: AdviceArgument | undefined, options?: ParseOptions): boolean {
  if (!arg || action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
      action.predicate.semanticClass !== "prepare" || arg !== action.args[0] ||
      arg.relation || !arg.span || arg.quantity ||
      arg.medicationReferenceI18n || arg.administrationSiteReference ||
      !(arg.role === AdviceArgumentRole.Substance && selectedMaterialNominal(arg) ||
        arg.role === AdviceArgumentRole.Container && (arg.conceptId || arg.coding?.code)) ||
      selectedActionDoseArgument(action)) return false;
  const definition = frameActionDefinition(action, options);
  return !!definition?.procedural && !definition.definesDose && !definition.acceptsAmount &&
    !definition.primaryAdministrationHead && !definition.administrationMethod;
}

/** A complete selected participant belongs to its own Action, not to the
 * medication's Amount. A selected local Time qualifies the same material
 * Action; time alone, an open nominal or a reference is not this proof. */
export function selectedMaterialAdvice(source: HpsgSynsem, action: AdviceFrame, options?: ParseOptions): boolean {
  if (selectedLocatedMaterialProcedure(source, action)) return true;
  let owned = false;
  for (const row of source.valence.instructions ?? []) {
    if (row.attachment === "independent" && row.frames?.length === 1 && row.frames[0] === action) {
      owned = true;
      break;
    }
  }
  // The finite ingestion directive may have selected a complete but
  // uncoded Object. Its independently emitted advice row and locally
  // selected Time still belong to that Action, not the neighboring dose.
  if (owned && action.force === AdviceForce.Sequence && !action.polarity && !action.modality &&
      action.predicate.semanticClass === "ingest" && action.args.length === 2 &&
      !source.head.dose && !source.head.method && !source.head.schedule &&
      source.valence.instructionDirectives?.length === 1) {
    const directive = source.valence.instructionDirectives[0];
    const [object, time] = action.args;
    if (directive.frame === action && intrinsicActionDirective(action)?.frame === action &&
        directive.activityForm !== "nonfinite" &&
        !directive.dependent && !directive.complementRelation &&
        object.role === AdviceArgumentRole.Object && object.span && object.span.start > action.span.start &&
        !hasAdviceArgumentFacts(object) && !object.medicationReferenceI18n &&
        !object.administrationSiteReference && !registeredMedicationMaterialReference(object) &&
        !selectedActionDoseArgument(action) &&
        time.role === AdviceArgumentRole.Time && time.span && object.span.end <= time.span.start &&
        time.span.end === action.span.end && (argumentEventTiming(time) || isClockTimeArgument(time))) return true;
  }
  // An independent lexical Action's direct material cannot select the
  // medication. Its typed local arguments retain the scope already assigned
  // by that same Action; the receiver need not reimplement their grammar.
  const direct = action.args[0];
  const governor = direct?.relation === AdviceRelation.With ? frameActionDefinition(action, options) : undefined;
  const selected = direct && (!direct.relation || governor?.procedural && !governor.primaryAdministrationHead) && !direct.quantity &&
    selectedMaterialNominal(direct) &&
    intrinsicActionDirective(action)?.frame === action && !selectedActionDoseArgument(action);
  // A registered procedural head can own its WITH material and local
  // complements without emitting a separate display instruction.
  if (!owned && !(selected && (governor || directPreparationNominal(action, direct, options)) && !source.valence.instructions?.length &&
      source.valence.instructionDirectives?.length === 1 && source.valence.instructionDirectives[0].frame === action)) return false;
  // A single independent row can locate the Action at a Site and
  // select its WITH material before the same head's intrinsic Duration.
  // The registered role owns that complement even without a coded noun.
  const medium = action.args[1], elapsed = action.args[2];
  const located = owned && source.valence.instructions?.length === 1 && action.args.length === 3 &&
    !source.head.method && !source.head.dose && !source.head.schedule &&
    direct.role === AdviceArgumentRole.Site && !direct.relation && direct.span &&
    medium.relation === AdviceRelation.With && !medium.quantity && medium.span &&
    (medium.role === AdviceArgumentRole.Substance || medium.role === AdviceArgumentRole.Material) &&
    elapsed.quantity && elapsed.span && elapsed.span.end === action.span.end &&
    direct.span.end <= medium.span.start && medium.span.end <= elapsed.span.start &&
    elapsed === selectedActionLocalDuration(action) && intrinsicActionDirective(action)?.frame === action &&
    selectedActionAttachment(action, undefined, undefined, medium) === "procedure";
  let material = !!located;
  for (const arg of action.args) {
    if (!arg.span || arg.span.start < action.span.start || action.span.end < arg.span.end ||
        arg.medicationReferenceI18n || arg.administrationSiteReference) return false;
    if (located) continue;
    if (selected && arg !== direct && arg.role !== AdviceArgumentRole.Amount &&
        (hasAdviceArgumentFacts(arg) || arg.normalized || arg.authoredPhrase) &&
        selectedActionAttachment(action, source.head.dose, source.head.method, arg) === "procedure") continue;
    if (arg.role === AdviceArgumentRole.Time &&
        (argumentEventTiming(arg) || isClockTimeArgument(arg) || isCadenceArgument(arg))) continue;
    if (!selectedMaterialNominal(arg)) return false;
    material = true;
  }
  return material;
}

type RetainedClinicalSource = IndependentActionSource | NativeProcedureSequenceSource;

/** An immutable numeric lookup row. Branches retain actual values; growing
 * one source copies only its search paths, never the earlier Event prefix. */
interface SourceKeyBranch<T> {
  readonly lower?: SourceKeyBranch<T>;
  readonly upper?: SourceKeyBranch<T>;
  readonly value?: T;
}
interface SourceKeyIndex<T> { readonly size: number; readonly root: SourceKeyBranch<T> }
function sourceValue<T>(index: SourceKeyIndex<T> | undefined, key: number): T | undefined {
  if (!index || key < 0 || key >= index.size) return;
  let node: SourceKeyBranch<T> | undefined = index.root;
  let low = 0, width = index.size;
  while (node && width > 1) {
    width /= 2;
    if (key < low + width) node = node.lower;
    else { low += width; node = node.upper; }
  }
  return node?.value;
}
function withSourceValue<T>(index: SourceKeyIndex<T> | undefined, key: number, value: T): SourceKeyIndex<T> {
  let size = index?.size ?? 1, root = index?.root;
  while (key >= size) { if (root) root = { lower: root }; size *= 2; }
  const path: { node: SourceKeyBranch<T> | undefined; lower: boolean }[] = [];
  let node = root, low = 0, width = size;
  while (width > 1) {
    width /= 2;
    const lower = key < low + width;
    path.push({ node, lower });
    if (lower) node = node?.lower;
    else { low += width; node = node?.upper; }
  }
  let result: SourceKeyBranch<T> = { value };
  for (let i = path.length - 1; i >= 0; i--) {
    const prior = path[i];
    result = prior.lower ? { lower: result, upper: prior.node?.upper } :
      { lower: prior.node?.lower, upper: result };
  }
  return { size, root: result };
}
// Merge the same numeric lookup without replaying either retained child.
// One-sided branches are shared. Equal roots still merge their values:
// duplicate source records keep their original occurrences and order.
function mergeSourceIndex<T>(left: SourceKeyIndex<T> | undefined,
  right: SourceKeyIndex<T> | undefined, merge: (left: T, right: T) => T): SourceKeyIndex<T> | undefined {
  if (!left) return right;
  if (!right) return left;
  let size = left.size, rightSize = right.size;
  let first = left.root, second = right.root;
  while (size < rightSize) { first = { lower: first }; size *= 2; }
  while (rightSize < size) { second = { lower: second }; rightSize *= 2; }
  type Build = { lower?: SourceKeyBranch<T>; upper?: SourceKeyBranch<T>; value?: T };
  const root: Build = {};
  const pending: { left: SourceKeyBranch<T>; right: SourceKeyBranch<T>; output: Build; width: number }[] =
    [{ left: first, right: second, output: root, width: size }];
  while (pending.length) {
    const item = pending.pop()!;
    if (item.width === 1) {
      const a = item.left.value, b = item.right.value;
      item.output.value = a === undefined ? b : b === undefined ? a : merge(a, b);
      continue;
    }
    const width = item.width / 2;
    if (item.left.lower && item.right.lower) {
      const lower: Build = {};
      item.output.lower = lower;
      pending.push({ left: item.left.lower, right: item.right.lower, output: lower, width });
    } else item.output.lower = item.left.lower ?? item.right.lower;
    if (item.left.upper && item.right.upper) {
      const upper: Build = {};
      item.output.upper = upper;
      pending.push({ left: item.left.upper, right: item.right.upper, output: upper, width });
    } else item.output.upper = item.left.upper ?? item.right.upper;
  }
  return { size, root };
}
function joinSourceBucket<T>(left: SourceVector<T>, right: SourceVector<T>): SourceVector<T> {
  return new JoinedVector(left, right);
}
function mergeSourceBuckets<T>(left: SourceKeyIndex<SourceVector<T>>,
  right: SourceKeyIndex<SourceVector<T>>): SourceKeyIndex<SourceVector<T>> {
  return mergeSourceIndex(left, right, joinSourceBucket)!;
}

type SourceEventBucket = SourceVector<HpsgEventSelection>;
interface SourceEventRow {
  readonly extents: SourceKeyIndex<SourceKeyIndex<SourceEventBucket>>;
  // Character end then start; token extents keep their separate coordinates.
  readonly ranges: SourceKeyIndex<SourceKeyIndex<SourceEventBucket>>;
  readonly owners: SourceKeyIndex<SourceEventBucket> | undefined;
}
// One fixed observational namespace for each original immutable Event vector.
// Numeric keys only locate actual candidates. Only the independent producer
// proves that this Event owner index also contains every current Action.
const sourceEventRows = new WeakMap<object, SourceEventRow>();
export function retainedEvents(source: RetainedClinicalSource) {
  return "procedure" in source ? source.procedure.events : source.events;
}
function appendSourceEvent(prior: SourceEventRow | undefined, event: HpsgEventSelection): SourceEventRow {
  const start = event.start, end = event.end;
  const origin = event.owner && selectedActionOrigin(event.owner);
  const ends = sourceValue(prior?.extents, start);
  const previous = sourceValue(ends, end), owned = origin && sourceValue(prior?.owners, origin.span.start);
  const range = event.source;
  const rangeStarts = sourceValue(prior?.ranges, range.end);
  const previousRange = sourceValue(rangeStarts, range.start);
  const item: SourceEventBucket = [event];
  return {
    extents: withSourceValue(prior?.extents, start,
      withSourceValue(ends, end, previous ? new JoinedVector(previous, item) : item)),
    ranges: withSourceValue(prior?.ranges, range.end,
      withSourceValue(rangeStarts, range.start, previousRange ? new JoinedVector(previousRange, item) : item)),
    owners: origin ? withSourceValue(prior?.owners, origin.span.start,
      owned ? new JoinedVector(owned, item) : item) : prior?.owners
  };
}
function mergeSourceEventRows(left: SourceEventRow, right: SourceEventRow): SourceEventRow {
  return {
    extents: mergeSourceIndex(left.extents, right.extents, mergeSourceBuckets)!,
    ranges: mergeSourceIndex(left.ranges, right.ranges, mergeSourceBuckets)!,
    owners: mergeSourceIndex(left.owners, right.owners, joinSourceBucket)
  };
}
function sourceEventRow(source: RetainedClinicalSource): SourceEventRow | undefined {
  const column = retainedEvents(source);
  if (!column) return;
  const events = column instanceof JoinedVector && column.values ? column.values : column;
  return foldPhaseRow(events, sourceEventRows, appendSourceEvent, mergeSourceEventRows);
}
function someSourceEvents(bucket: SourceEventBucket | undefined, accepts: (event: HpsgEventSelection) => unknown): boolean {
  if (!bucket) return false;
  if (Array.isArray(bucket)) {
    for (const event of bucket) if (accepts(event)) return true;
    return false;
  }
  // Joined buckets retain every equal-key record in original source order.
  const cursor = new SourceCursor(bucket);
  for (let event = cursor.next(); event; event = cursor.next()) if (accepts(event)) return true;
  return false;
}

/** Exact original Event-extent query on either retained Event column.
 * Native wrappers still observe their complete original Sign. */
export function sourceEventMatches(source: NativeUnificationSource, start: number, end: number,
  accepts?: (event: HpsgEventSelection) => unknown): boolean {
  const matches = (event: HpsgEventSelection) => event.start === start && event.end === end &&
    (!accepts || accepts(event));
  if (source.nativeSign) return !!source.nativeSign.synsem.cont.eventSelections?.some(matches);
  if ("semantic" in source) return !!source.semantic.cont.eventSelections?.some(matches);
  const row = sourceEventRow(source);
  return someSourceEvents(sourceValue(sourceValue(row?.extents, start), end), matches);
}

/** Original Event source character range; token extents remain a separate key. */
export function sourceEventRangeMatches(source: NativeUnificationSource, start: number, end: number,
  accepts?: (event: HpsgEventSelection) => unknown): boolean {
  const matches = (event: HpsgEventSelection) => event.source.start === start && event.source.end === end &&
    (!accepts || accepts(event));
  if (source.nativeSign) return !!source.nativeSign.synsem.cont.eventSelections?.some(matches);
  if ("semantic" in source) return !!source.semantic.cont.eventSelections?.some(matches);
  const row = sourceEventRow(source);
  return someSourceEvents(sourceValue(sourceValue(row?.ranges, end), start), matches);
}


/** Original character-end query with the selected argument's latest start. */
export function sourceEventEndsAt(source: NativeUnificationSource, end: number, latestStart: number): boolean {
  const matches = (event: HpsgEventSelection) => event.source.end === end && event.source.start <= latestStart;
  if (source.nativeSign) return !!source.nativeSign.synsem.cont.eventSelections?.some(matches);
  if ("semantic" in source) return !!source.semantic.cont.eventSelections?.some(matches);
  const starts = sourceValue(sourceEventRow(source)?.ranges, end);
  if (!starts) return false;
  // Every occupied leaf is a nonempty actual Event bucket. Its least numeric
  // key answers the inequality without enumerating Events or retaining a query.
  let node = starts.root, start = 0, width = starts.size;
  while (width > 1) {
    width /= 2;
    if (node.lower) node = node.lower;
    else { node = node.upper!; start += width; }
  }
  return start <= latestStart;
}

type SourceActionBucket = SourceVector<AdviceFrame>;
type SourceActionRow = SourceKeyIndex<SourceKeyIndex<SourceActionBucket>>;
const sourceActionRows = new WeakMap<object, SourceActionRow>();

function appendSourceAction(prior: SourceActionRow | undefined, action: AdviceFrame): SourceActionRow {
  const range = selectedActionOrigin(action).span;
  const ends = sourceValue(prior, range.start), previous = sourceValue(ends, range.end);
  const item: SourceActionBucket = [action];
  return withSourceValue(prior, range.start,
    withSourceValue(ends, range.end, previous ? new JoinedVector(previous, item) : item));
}
function mergeSourceActionRows(left: SourceActionRow, right: SourceActionRow): SourceActionRow {
  return mergeSourceIndex(left, right, mergeSourceBuckets)!;
}
/** The fixed Action index shares the original ordered fold and its certified
 * prefix rows. Its composition merges numeric indexes without source replay. */
function procedureActionRow(column: SourceVector<AdviceFrame>): SourceActionRow | undefined {
  const actions = column instanceof JoinedVector && column.values ? column.values : column;
  return foldPhaseRow(actions, sourceActionRows, appendSourceAction, mergeSourceActionRows);
}

/** Procedure Actions are an independent column: duration Actions can have no
 * Event. Both origin endpoints locate candidates; exact identity still decides. */
function procedureActionMatches(source: NativeProcedureSequenceSource, origin: AdviceFrame,
  accepts: (action: AdviceFrame) => boolean): boolean {
  const row = procedureActionRow(source.procedure.actions);
  const bucket = sourceValue(sourceValue(row, origin.span.start), origin.span.end);
  if (!bucket) return false;
  if (Array.isArray(bucket)) {
    for (const action of bucket) if (accepts(action)) return true;
    return false;
  }
  const cursor = new SourceCursor(bucket);
  for (let action = cursor.next(); action; action = cursor.next()) if (accepts(action)) return true;
  return false;
}

/** Exact current Action membership, separately from lexical-origin equality.
 * Ordinary semantics keep their original occurrence index. A retained
 * Procedure reads Actions directly, never an inferred Event/Action pairing. */
export function sourceHasAction(source: HpsgSynsem | NativeUnificationSource, frame: AdviceFrame): boolean {
  const actual = nativeSourceMeaning(source);
  if (!("producing" in actual)) {
    const actions = actual.valence.instructionActions;
    return !!actions && selectedActionOccurrences(actions).current(frame) === frame;
  }
  if ("procedure" in actual)
    return procedureActionMatches(actual, selectedActionOrigin(frame), action => action === frame);
  const row = sourceEventRow(actual);
  return someSourceEvents(sourceValue(row?.owners, selectedActionOrigin(frame).span.start),
    event => event.owner === frame);
}

/** The independent producer pairs every Action with one owned Event. The
 * Procedure producer instead retains its own complete Action column. */
export function sourceHasActionOrigin(source: NativeUnificationSource, owner: AdviceFrame | undefined): boolean {
  if (!owner) return false;
  if (source.nativeSign)
    return !!source.nativeSign.synsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner);
  if ("semantic" in source)
    return !!source.semantic.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner);
  if ("procedure" in source)
    return procedureActionMatches(source, owner, action => selectedActionOrigin(action) === owner);
  const row = sourceEventRow(source);
  return someSourceEvents(sourceValue(row?.owners, owner.span.start),
    event => selectedActionOrigin(event.owner!) === owner);
}



/** A registered verbal alias and its own direct Site form an independent
 * command after coordination. Consult only the selected lexical noun, either
 * before or after the Site has joined its argument. */
export function selectedVerbalActivitySite(nominal: HpsgEventNominal, site?: HpsgSiteFeature): boolean {
  if (!site || site.locativeGovernor &&
      (nominal.siteValence !== "action" || site.locativeGovernor !== AdviceRelation.To) ||
      site.actionOwner || site.administrationOwner ||
      nominal.kind !== "activity" || nominal.action || nominal.actionSynsem ||
      nominal.eventPhase || nominal.specificity === 4) return false;
  const argument = nominal.argument;
  const head = nominal.locations?.length ? argument?.components?.[0] : undefined;
  const coding = head?.role === "head" ? head.coding : argument?.coding;
  if (!coding?.code) return false;
  const activity = getMedicationInstructionConcept(coding.code, coding.system);
  return activity?.role === AdviceArgumentRole.Activity &&
    (activity.verbalAliases?.indexOf(nominal.lead) ?? -1) >= 0;
}

// The shorter verbal Activity cannot borrow the preceding temporal
// relation while shedding its own treatment Site. A locative can stay
// on the Site or join as the last marker of the left daughter.
export function detachedVerbalTreatmentSite(left: HpsgConditionInput, right: HpsgConditionInput): boolean {
  const site = right.synsem.valence.site, events = left.synsem.cont.eventSelections;
  if (!site?.treatmentLocus || !site.range || !events ||
      right.synsem.head.method || right.synsem.head.dose || right.synsem.valence.instructionActions?.length ||
      right.synsem.cont.coordinationMarker || right.synsem.cont.guard || right.synsem.cont.condition) return false;
  for (const event of events) {
    if (event.kind !== "coordination") continue;
    const last = event.daughters[event.daughters.length - 1];
    if (!last?.bare || last.nominal.siteValence !== "action" || last.nominal.end !== event.end ||
        last.relation !== "before" && last.relation !== "after") continue;
    if (event.end !== right.span.start) {
      if (event.end + 1 !== right.span.start || left.synsem.cont.coordinationMarker ||
          left.synsem.cont.instructionRelationMarkers?.some(marker => marker.sourceRange.end > event.source.end) ||
          (site.nominalRange ?? site.range).start !== conditionInputToken(right.tokens, 0)?.sourceStart) continue;
      const connector = conditionInputToken(left.tokens, left.tokens.length - 1)!;
      if (!connector || resolveActionRelationSurface(normalizeTokenLower(connector))!== AdviceRelation.To) continue;
    }
    if (selectedVerbalActivitySite(last.nominal, site)) return true;
  }
  return false;
}

/** A relative clause extends the anatomical complement, without extending
 * the lexical head. A provisional untyped Object is refined only when its
 * whole span is exactly that restricted constituent. */
export function selectsCompleteSite(frame: AdviceFrame, site: HpsgSiteFeature): boolean {
  const arg = frame.args[0];
  if (frame.args.length !== 1 || !site.range || !arg.span || arg.quantity ||
      arg.span.start > site.range.start) return false;
  const targets = site.coordination?.targets;
  const restrictions = targets?.length ? targets[targets.length - 1].restrictions : site.restrictions;
  // The original spatial production retains its coded head's own range.
  // The lexical Action selects this head, while its extent includes the
  // independently registered landmark. Neither becomes a second command.
  const head = site.lookupRequest?.range;
  if (site.spatialRelation && head && !restrictions?.length && !targets?.length &&
      site.lookupRequest?.spatialRelation === site.spatialRelation &&
      arg.role === AdviceArgumentRole.Site && arg.coding?.code && arg.coding.code === site.coding?.code &&
      arg.coding.system === site.coding.system && arg.span.start === head.start && arg.span.end === head.end &&
      site.range.start === head.start && site.range.end === frame.span.end) return true;
  const end = restrictions?.length ? restrictions[restrictions.length - 1].range?.end : site.range.end;
  return arg.span.end === end && (arg.role === AdviceArgumentRole.Site ||
    arg.role === AdviceArgumentRole.Object && arg.span.start === site.range.start &&
      !arg.conceptId && !arg.coding && !arg.relation && Boolean(restrictions?.length));
}

const actionDirectives = new WeakMap<AdviceFrame, HpsgInstructionDirective>();

/** Lexical prefix/head facts carry no inherited scope. */
export function registerIntrinsicActionDirective(frame: AdviceFrame, facts: Omit<HpsgInstructionDirective, "frame">): HpsgInstructionDirective {
  const directive = { frame, ...facts };
  actionDirectives.set(frame, directive);
  return directive;
}
export function intrinsicActionDirective(frame: AdviceFrame): HpsgInstructionDirective | undefined {
  return actionDirectives.get(selectedActionOrigin(frame));
}

const actionLexicalValences = new WeakMap<AdviceFrame, {
  dose?: HpsgDoseFeature; localDuration?: AdviceArgument; nominal?: AdviceArgument;
  definition?: MedicationInstructionActionDefinition; administrationMethod?: boolean }>();

/** These are intrinsic argument licenses of a lexical head. They assign no
 * scope to neighboring candidates or to any unselected source interval. */
export function registerActionLexicalValence(
  frame: AdviceFrame, dose?: HpsgDoseFeature, localDuration?: AdviceArgument, nominal?: AdviceArgument,
  definition?: MedicationInstructionActionDefinition, administrationMethod?: boolean
): void {
  actionLexicalValences.set(frame, { dose, localDuration, nominal, definition, administrationMethod });
}

/** The selected lexical head, including a caller's private definition. An
 * indexed daughter reads this same occurrence without reconstructing a
 * vocabulary from surface strings or requiring a separate parser context. */
export function selectedLexicalActionDefinition(frame: AdviceFrame): MedicationInstructionActionDefinition | undefined {
  return actionLexicalValences.get(selectedActionOrigin(frame))?.definition;
}

/** A provider selected a real, unmeasured Container on a procedure
 * that cannot define an independent medication administration. */
export function selectedUndosedContainer(frame: AdviceFrame): boolean {
  const first = frame.args[0];
  if (first?.role !== AdviceArgumentRole.Container || !first.span || !(first.conceptId || first.coding?.code)) return false;
  const head = selectedLexicalActionDefinition(frame);
  return !!head?.procedural && head.argumentParser === "container-activity" && !head.primaryAdministrationHead &&
    !head.administrationMethod && !head.definesDose && !head.acceptsAmount;
}

/** A quantified Event can be bounded without a For governor.
 * The bare duration must follow that actual Event on this Repeat. */
function eventCourseAt(frame: AdviceFrame, index: number): boolean {
  const arg = frame.args[index];
  if (!arg) return false;
  if (repeatCourse(arg)) return true;
  if (arg.role !== AdviceArgumentRole.Duration || arg.relation || !arg.quantity?.unit || !arg.span) return false;
  for (let i = 0; i < index; i++) {
    const event = frame.args[i];
    if (event.authoredPhrase && isLocalRepeatEvent(event) && event.span && event.span.end <= arg.span.start) return true;
  }
  return false;
}

/** A procedure may select an Amount without introducing a Dose. Only
 * the very argument licensed by this head carries that distinction. */
export function selectedProcedureAmount(frame: AdviceFrame): AdviceArgument | undefined {
  // A lexical provider can publish a selected point or list of
  // points before its own Amount. Stop at the first other role.
  let index = 0;
  while (index < frame.args.length && (frame.args[index].role === AdviceArgumentRole.Time ||
      isIndicatedRepeatEvent(frame.args[index]) ||
      frame.predicate.semanticClass === "repeat" && repeatAccompaniment(frame.args[index]))) index++;
  // A provider can also publish its local course before the
  // Amount, even when the recurrence has yet to attach.
  if (!index && frame.predicate.semanticClass === "repeat" && frame.args.length === 2 &&
      repeatCourse(frame.args[0]) && frame.args[0].span && frame.args[1].span &&
      frame.args[1].span.end <= frame.args[0].span.start) index++;
  // The point can already have closed with a local course.
  if (index && frame.predicate.semanticClass === "repeat" && eventCourseAt(frame, index)) {
    index++;
    // A meal or other companion can follow the course as well.
    while (index < frame.args.length && repeatCadenceAdjunct(frame.args[index])) index++;
  }
  const amount = frame.args[index];
  if (amount?.role !== AdviceArgumentRole.Amount || !amount.quantity?.unit) return;
  const origin = selectedActionOrigin(frame), license = actionLexicalValences.get(origin);
  return license && !license.dose && origin.args.indexOf(amount) >= 0 ? amount : undefined;
}

/** Original direct anatomical complement of a finite procedure. It can
 * license a care reading of a polysemous Method but not choose it over a
 * real medication: the receiving sign still has to bind this very Site. */
export function unmeasuredDirectCareSite(frame: AdviceFrame): AdviceArgument | undefined {
  const origin = selectedActionOrigin(frame), site = origin.args[0];
  if (origin.polarity || origin.modality || origin.force !== AdviceForce.Sequence ||
      origin.args.length !== 1 || site?.role !== AdviceArgumentRole.Site || site.relation || site.quantity ||
      !site.span || site.span.end !== origin.span.end || site.administrationSiteReference || site.medicationReferenceI18n ||
      !site.coding?.code && !site.conceptId) return;
  return site;
}
/** A head which may define a Dose can still select an unmeasured procedure.
 * Use the very lexical occurrence that accepted its arguments, not the absence
 * of a dose on the exported row or another Action with the same name. */
export function procedureWithoutSelectedDose(frame: AdviceFrame, definition: MedicationInstructionActionDefinition): boolean {
  if (!definition.definesDose) return true;
  if (definition.acceptsAmount !== true || definition.primaryAdministrationHead || definition.administrationMethod) return false;
  const lexical = actionLexicalValences.get(selectedActionOrigin(frame));
  if (!lexical || lexical.dose) return false;
  for (const arg of frame.args) if (arg.role === AdviceArgumentRole.Amount) return false;
  return true;
}

/** An earlier preparation can retain its selected Amount even
 * after the primary dose has been filled by a later Action. */
export function selectedPreparationArgument(frame: AdviceFrame): AdviceArgument | undefined {
  const binding = actionLexicalValences.get(selectedActionOrigin(frame))?.dose?.actionBinding;
  if (binding?.preparation && !binding.administration && frame.args.indexOf(binding.argument) >= 0) return binding.argument;
}

/** A lexical Dose only belongs to this selected Action if its
 * actual Amount is still present after complement selection. */
export function selectedActionDoseArgument(frame: AdviceFrame): AdviceArgument | undefined {
  const dose = actionLexicalValences.get(selectedActionOrigin(frame))?.dose;
  const binding = dose?.actionBinding;
  if (!dose?.unit || dose.defaulted || dose.attachmentClass !== "administration" || !binding) return;
  const amount = binding.argument;
  if (amount.role === AdviceArgumentRole.Amount && frame.args.indexOf(amount) >= 0) return amount;
}

/** The selected method may contain several actual source heads of one method. */
export function originOwnsSourceRange(origin: AdviceFrame, source: TextRange): boolean {
  if (!(origin.span.start <= source.start && source.end <= origin.span.end)) return false;
  const args = origin.args;
  for (let i = 0, length = args.length; i < length; i++) {
    if (!(i in args)) continue;
    const argument = args[i];
    if (argument.role === AdviceArgumentRole.Activity && argument.span &&
        argument.span.start <= source.start && source.end <= argument.span.end) return false;
  }
  return true;
}

function originOwnsMethod(origin: AdviceFrame, method: HpsgMethodFeature): boolean {
  const ranges = method.sourceRanges;
  if (ranges) {
    for (let i = 0, length = ranges.length; i < length; i++) {
      if (i in ranges && originOwnsSourceRange(origin, ranges[i])) return true;
    }
    return false;
  }
  return method.sourceRange ? originOwnsSourceRange(origin, method.sourceRange) : false;
}

/** Only the binding that actually consumed this lexical argument
 * can account for its absence on the selected action. */
export function dischargedActionArgument(action: AdviceFrame, argument: AdviceArgument): boolean {
  return (selectedActionBinding(action)?.dischargedArguments?.indexOf(argument) ?? -1) >= 0;
}

export function selectedActionOwnsMethod(frame: AdviceFrame, method: HpsgMethodFeature): boolean {
  if (method.actionOwner) {
    // The constructor chose this occurrence, not another reading of its origin.
    return selectedActionDescendsFrom(frame, method.actionOwner);
  }
  return originOwnsMethod(selectedActionOrigin(frame), method);
}

/** A named Method owner is authoritative. An earlier lexical Method with
 * no selected Action owner can nominate only one actual source occurrence. */
function selectedMethodOccurrence(actions: readonly AdviceFrame[], method: HpsgMethodFeature): AdviceFrame | undefined {
  if (method.actionOwner) {
    const selected = selectedActionOccurrences(actions).current(method.actionOwner);
    return selected && originOwnsMethod(selectedActionOrigin(selected), method) ? selected : undefined;
  }
  let selected: AdviceFrame | undefined;
  for (const action of actions) {
    if (!selectedActionOwnsMethod(action, method)) continue;
    if (selected && selected !== action) return undefined;
    selected = action;
  }
  return selected;
}

/** The bare Method's original Action selects one local Time beyond its
 * current lexical extent. An already selected nominal, prepared reference or
 * separate Amount is not discharged by a coincidentally adjacent Time. */
export function selectedBareMethodTime(sign: HpsgSign) {
  const { head, valence } = sign.synsem;
  const actions = valence.instructionActions, method = head.method;
  const owner = actions?.length === 1 ? actions[0] : undefined;
  const argument = owner?.args.length === 1 ? owner.args[0] : undefined;
  const from = sign.tokens[0]?.sourceStart, end = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  if (sign.type !== "method-sign" || !method?.sourceRange || method.headClass !== "administration" ||
      method.doseReference || head.dose || head.schedule || sign.selectedNominalDaughter ||
      !owner || owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence ||
      !selectedActionOwnsMethod(owner, method) || from === undefined || end === undefined ||
      method.sourceRange.start !== from || method.sourceRange.end !== end ||
      argument?.role !== AdviceArgumentRole.Time || !argument.span || argument.quantity ||
      argument.span.start < end || argument.span.end !== owner.span.end) return;
  return { owner, argument, range: argument.span, after: end };
}

/** Carry the complete selected original Event daughter before a consumer
 * decides which Method argument it can discharge. A Time and a Substance
 * may use the same surface governor; their original daughters stay distinct. */
export function directUnownedEventSelection(sign: HpsgSign) {
  const events = sign.synsem.cont.eventSelections, event = events?.length === 1 ? events[0] : undefined;
  if (!event || event.owner || event.start !== sign.span.start || event.end !== sign.span.end ||
      event.source.start !== sign.tokens[0]?.sourceStart || event.source.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return;
  if (event.kind === "complement") {
    if (sign.type !== "event-complement-phrase" || event.coordination || event.daughters.length !== 1) return;
  } else if (event.kind === "relation-coordination") {
    if (sign.type !== "event-coordination-phrase" || !event.coordination || event.daughters.length < 2) return;
  } else return;
  // Keep the actual lexical daughters and coverage rather than taking a
  // structurally similar argument from an overlapping Event reading.
  if (sign.tokens.length !== sign.consumedTokenIndices.length) return;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.tokens[i].index) return;
  return event;
}

export function directUnownedEventDaughter(sign: HpsgSign) {
  const event = directUnownedEventSelection(sign);
  if (event?.kind === "complement") return { event, daughter: event.daughters[0] };
}

/** A recommendation's marked Method still selects its own Time. The
 * instruction-only sibling names the same event but cannot license the
 * medication's schedule. Match the original argument, including coding and
 * source, before publishing the registered Method + Event deduction. */
export function selectedRecommendationEvent(left: HpsgSign, right: HpsgSign) {
  const { head, valence } = left.synsem;
  if (left.type !== "head-marker-phrase" || head.method?.headClass !== "administration" || head.method.doseReference ||
      head.dose || head.schedule || valence.instructionActions?.length !== 1) return;
  const owner = valence.instructionActions[0], expected = owner.args[0];
  if (owner.modality !== AdviceModality.Should || owner.polarity || !selectedActionOwnsMethod(owner, head.method) ||
      owner.args.length !== 1 || expected.role !== AdviceArgumentRole.Time || !expected.span || expected.quantity) return;
  const point = directUnownedEventDaughter(right);
  if (!point || point.daughter.unresolved) return;
  const { event } = point, arg = event.timing?.arguments.length === 1 && event.timing.arguments[0];
  if (event.representation === "schedule" && !event.condition && !event.initialActivity && !event.administration &&
      arg && sameCoordinatedTime(arg, expected)) return { owner, event };
}

/** The selected registered meal Event, not a similarly worded Material.
 * This is a single unbound Time daughter; conditioned and quantified Events
 * retain their own ordinary attachments. */
export function selectedUnboundMealTime(sign: HpsgSign): AdviceArgument | undefined {
  const selected = directUnownedEventDaughter(sign);
  if (!selected) return;
  const { event, daughter } = selected;
  if (event.condition || event.initialActivity || event.immediateBase ||
      event.administration || event.representation !== "schedule") return;
  const timing = event.timing, anchors = timing?.anchors;
  const arg = timing?.arguments.length === 1 ? timing.arguments[0] : undefined;
  if (!daughter.quantity && !daughter.cadence && !daughter.recurring && !daughter.unresolved && !daughter.immediateSource &&
      arg?.span && !arg.quantity && arg.role === AdviceArgumentRole.Time &&
      arg.relation === daughter.relation && arg.normalized === EventTiming.Meal &&
      daughter.nominal.event?.timing === EventTiming.Meal &&
      (daughter.relation === AdviceRelation.With || daughter.relation === AdviceRelation.Before ||
        daughter.relation === AdviceRelation.After) &&
      anchors?.length === 1 && anchors[0].relation === daughter.relation && anchors[0].nominalEvent === EventTiming.Meal &&
      sign.synsem.head.schedule?.when?.length === 1 && sign.synsem.head.schedule.when[0] === anchors[0].event) return arg;
}

/** Match the retained source argument, not merely a schedule value. These
 * daughters are the original registered Meal Event or absolute Clock. */
export function matchesBareMethodTime(port: NonNullable<ReturnType<typeof selectedBareMethodTime>>, right: HpsgSign): boolean {
  const { argument: expected, range, after } = port;
  const start = right.tokens[0]?.sourceStart, end = right.tokens[right.tokens.length - 1]?.sourceEnd;
  if (start === undefined || start < after || range.start < start || range.end !== end ||
      right.synsem.cont.coordinationMarker || right.synsem.valence.instructionCondition ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  const meal = selectedUnboundMealTime(right);
  if (meal) return meal.role === expected.role && meal.relation === expected.relation &&
    meal.normalized === expected.normalized && meal.span!.start === range.start && meal.span!.end === range.end;
  const schedule = right.synsem.head.schedule, clocks = right.synsem.valence.temporal?.clocks;
  const clock = clocks?.length === 1 ? clocks[0] : undefined;
  if (right.type !== "schedule-sign" || !clock || clock.owner || clock.relation ||
      expected.relation !== AdviceRelation.On || clock.values.length !== 1 || schedule?.timeOfDay?.length !== 1 ||
      expected.normalized !== clock.values[0] || schedule.timeOfDay[0] !== clock.values[0] ||
      clock.sourceRange.start !== start || clock.sourceRange.end !== end) return false;
  const actual = clock.arguments?.length === 1 ? clock.arguments[0] : undefined;
  return actual?.role === expected.role && actual.relation === expected.relation &&
    actual.normalized === expected.normalized && actual.span?.start === range.start && actual.span.end === range.end;
}

/** An explicitly declared primary Method can wait for its own Amount
 * even if its registered Action concept is in the broader procedure class. */
export function lexicalMethodAmountOwner(sign: HpsgSign, method: HpsgMethodFeature,
  actions: readonly AdviceFrame[] | undefined, options?: ParseOptions): boolean {
  return sign.type === "method-sign" && actions?.length === 1 &&
    actions[0].span.start === sign.tokens[0]?.sourceStart &&
    actions[0].span.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd &&
    selectedActionOwnsMethod(actions[0], method) &&
    frameActionDefinition(actions[0], options)?.primaryAdministrationHead === true;
}

/** A transfer ends inside one alternative when both applications
 * select their own measured arguments on opposite sides of the link. */
export function independentApplicationChoice(left: HpsgSynsem, right: HpsgSynsem, link: TextRange): boolean {
  const a = left.head.dose?.actionBinding, b = right.head.dose?.actionBinding;
  const first = a?.administration, second = b?.frame;
  if (!a?.preparation || !first || !b || b.preparation || b.administration || !second ||
      !a.argument.quantity || !b.argument.quantity || a.argument === b.argument ||
      !a.argument.span || !b.argument.span || a.argument.span.end > first.span.start ||
      first.span.end > link.start || second.span.start < link.end || b.argument.span.start < second.span.start ||
      a.frame.args.indexOf(a.argument) < 0 || second.args.indexOf(b.argument) < 0 ||
      first.polarity || second.polarity || first.modality || second.modality) return false;
  const x = left.valence.site, y = right.valence.site;
  return !!(x?.range && y?.range && x.actionOwner === first && y.actionOwner === second &&
    x.range.end <= link.start && link.end <= y.range.start &&
    left.head.method?.applicationVerb && selectedActionOwnsMethod(first, left.head.method) &&
    right.head.method?.applicationVerb && selectedActionOwnsMethod(second, right.head.method));
}

/** The native factor certifies positive, disjoint Action and origin spans.
 * Origin identity is already retained by the immutable Action binding. Keep
 * the certificate on the actual ordered members, without copying a parallel
 * origin column at every prefix. */
const orderedActionSources = new WeakMap<readonly AdviceFrame[], JoinedVector<AdviceFrame>>();

/** Both operands carry the original ordered/disjoint Action proof. Keep
 * their actual source vectors until a native consumer requests an array. */
export function joinOrderedActionSources(
  left: SourceVector<AdviceFrame>, right: SourceVector<AdviceFrame>
): JoinedVector<AdviceFrame> {
  return new JoinedVector(Array.isArray(left) ? orderedActionSources.get(left) ?? left : left,
    Array.isArray(right) ? orderedActionSources.get(right) ?? right : right);
}

/** Publish a dense native array while retaining its exact source proof. */
export function materializeOrderedActionSource(source: JoinedVector<AdviceFrame>): AdviceFrame[] {
  const actions = materialize(source);
  orderedActionSources.set(actions, source);
  phasePrefixes.set(actions, source.left);
  return actions;
}

export function orderedActionMembers(left: AdviceFrame[], right: AdviceFrame[]): AdviceFrame[] {
  const source = joinOrderedActionSources(left, right);
  // This ordinary consumer requests both arrays now. Keep its original
  // concat result without retaining every concrete prefix on the source DAG.
  const actions = left.concat(right);
  orderedActionSources.set(actions, source);
  phasePrefixes.set(actions, source.left);
  return actions;
}

export function hasOrderedActionOrigins(actions: readonly AdviceFrame[]): boolean {
  return orderedActionSources.has(actions);
}

// The original origin array operator is also used by directive source proofs.
export function originPosition(origins: readonly AdviceFrame[], target: AdviceFrame): number {
  const index = firstActionPast(origins, target.span.start, 0);
  return origins[index] === target ? index : -1;
}

function firstOrderedOriginPast(actions: readonly AdviceFrame[], position: number): number {
  const highEnd = actions.length;
  if (!highEnd || selectedActionOrigin(actions[0]).span.end > position) return 0;
  if (highEnd === 1 || selectedActionOrigin(actions[1]).span.end > position) return 1;
  let low = 2, high = highEnd;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (selectedActionOrigin(actions[middle]).span.end <= position) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Exact original occurrence lookup on a certified ordered Action source. */
export function orderedOriginPosition(actions: readonly AdviceFrame[], target: AdviceFrame): number {
  const index = firstOrderedOriginPast(actions, target.span.start);
  return index < actions.length && selectedActionOrigin(actions[index]) === target ? index : -1;
}

/** A single nonempty Method range fits at most one ordered origin.
 * Explicit owners still require exact predecessor lookup. A compound
 * Method still selects the first frame covering any of its ranges. */
export function methodOwnerPosition(actions: readonly AdviceFrame[], method: HpsgMethodFeature): number {
  if (!hasOrderedActionOrigins(actions) || method.actionOwner) {
    for (let i = 0; i < actions.length; i++) if (selectedActionOwnsMethod(actions[i], method)) return i;
    return -1;
  }
  const range = method.sourceRange;
  if (!method.sourceRanges && range && range.start < range.end) {
    const i = firstOrderedOriginPast(actions, range.start);
    return i < actions.length && originOwnsSourceRange(selectedActionOrigin(actions[i]), range) ? i : -1;
  }
  for (let i = 0; i < actions.length; i++) if (originOwnsMethod(selectedActionOrigin(actions[i]), method)) return i;
  return -1;
}

/** A selected Method or preparation and its numeric daughter can
 * differ only in whether the registered unit owns its period. The
 * selected owner must still contain the very same Amount argument. */
export function selectedClauseDose(
  sign: HpsgSign, role: "administration" | "preparation" = "administration"
): HpsgDoseFeature | undefined {
  const { head: { dose, method }, valence } = sign.synsem;
  if (!dose?.unit || dose.actionBinding || dose.defaulted || dose.attachmentClass === "procedure" ||
      dose.clinicalQuantity || dose.divisionCount !== undefined || !valence.instructionActions?.length ||
      (role === "preparation" ? !!method : method?.headClass !== "administration" || !method.sourceRange)) return dose;
  const ranges = valence.temporal?.doseRanges;
  if (ranges?.length !== 1) return dose;
  for (const frame of valence.instructionActions) {
    if (method && !selectedActionOwnsMethod(frame, method)) continue;
    const lexical = actionLexicalValences.get(selectedActionOrigin(frame))?.dose;
    const binding = lexical?.actionBinding, arg = binding?.argument;
    if (frame.polarity !== AdvicePolarity.Negate && frame.force !== AdviceForce.Warning &&
        frame.force !== AdviceForce.Caution && lexical && lexical.attachmentClass !== "procedure" &&
        binding && (role === "preparation" ? binding.preparation && !binding.administration : !binding.preparation) &&
        arg?.role === AdviceArgumentRole.Amount &&
        arg.span?.start === ranges[0].start && frame.args.indexOf(arg) >= 0 &&
        selectedUnitPeriod(sign, dose.unit, arg.span.end, ranges[0].end) &&
        lexical.unit === dose.unit && lexical.value === dose.value &&
        lexical.comparator === dose.comparator && equalStructuredValues(lexical.range, dose.range)) {
      return { ...dose, actionBinding: binding };
    }
  }
  return dose;
}

/** A number-only daughter may carry the full selected binding without
 * the attachment class of its lexical preparation. */
export function intrinsicPreparationAmount(dose: HpsgDoseFeature): HpsgDoseFeature | undefined {
  const binding = dose.actionBinding;
  if (!binding?.preparation || binding.administration) return;
  const lexical = actionLexicalValences.get(selectedActionOrigin(binding.frame))?.dose;
  return lexical?.attachmentClass === "procedure" && lexical.actionBinding?.argument === binding.argument &&
    lexical.value === dose.value && lexical.unit === dose.unit && lexical.comparator === dose.comparator &&
    equalStructuredValues(lexical.range, dose.range) ? lexical : undefined;
}

/** Intrinsic Duration valence belongs to the selected authored head. */
export function selectedActionLocalDuration(frame: AdviceFrame): AdviceArgument | undefined {
  return actionLexicalValences.get(selectedActionOrigin(frame))?.localDuration;
}

/** One actual selected owner decides the scope of its selected complement. */
export function selectedActionAttachment(
  owner: AdviceFrame, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined, argument?: AdviceArgument
): "administration" | "procedure" {
  if (owner.polarity === AdvicePolarity.Negate || owner.force === AdviceForce.Warning ||
      owner.force === AdviceForce.Caution) return "procedure";
  // A course head can continue the medication's own Time. A directional
  // Activity argument still needs the actual Method or Dose owner below
  // before its event can also schedule an administration.
  if (owner.predicate.semanticClass === "course" &&
      !(argument?.role === AdviceArgumentRole.Activity &&
        (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After)))
    return "administration";
  const origin = selectedActionOrigin(owner), binding = dose?.actionBinding;
  const bound = binding && selectedActionOrigin(binding.administration ?? binding.frame);
  if (binding?.preparation && binding.administration) {
    if (selectedActionOrigin(binding.frame) === origin && bound !== origin) return "procedure";
    // The complete elapsed Activity remains local to the actual prepared-use
    // head while an independently selected cadence schedules its consumption.
    if (bound === origin && argument?.role === AdviceArgumentRole.Activity) {
      const args = owner.args;
      for (let i = 0, length = args.length; i < length; i++) {
        if (!(i in args)) continue;
        const value = args[i];
        if (value.role === AdviceArgumentRole.Duration && value.quantity &&
            value.relation === argument.relation) return "procedure";
      }
    }
  }
  // A selected medication reference continues the same measured dose. Its
  // original administration retains its own authored temporal complements;
  // a preparation remains local to the separately named consuming head.
  if (binding?.administration && !binding.preparation &&
      selectedActionOrigin(binding.frame) === origin) return dose?.attachmentClass ?? "administration";
  if (method && selectedActionOwnsMethod(owner, method)) return method.headClass ?? "administration";
  if (bound === origin) return dose?.attachmentClass ?? "administration";
  return "procedure";
}

/** A composed procedure can retain the very Manner selected by
 * its PRN daughter even after projection into a measured member. */
export function ownsProcedureIndication(frame: AdviceFrame, manner: AdviceArgument): boolean {
  return selectedActionBinding(frame)?.localPrn === manner;
}

/** A selected procedure owns two adjacent complements. Its cadence
 * constraint points at the actual Time, and the indication is the
 * independently bound Manner on that very same Action. */
export function procedureIndicationAfter(
  action: AdviceFrame, cadence: HpsgScheduleConstraintDaughter
): TextRange | undefined {
  const time = cadence.argument;
  if (cadence.selectedScope !== "procedure" || cadence.owner !== action ||
      time?.role !== AdviceArgumentRole.Time || time.span?.start !== cadence.sourceRange.start ||
      time.span.end !== cadence.sourceRange.end) return;
  const index = action.args.indexOf(time);
  if (index < 0) return;
  const manner = action.args[index + 1];
  if (manner?.role === AdviceArgumentRole.Manner && manner.span &&
      time.span.end <= manner.span.start && ownsProcedureIndication(action, manner)) return manner.span;
}

/** A trailing indication can select a procedure's direct complement
 * or its following cadence. At a measured boundary the actual source
 * must also establish adjacency for a bare indication. */
export function directProcedureIndication(owner: AdviceFrame, v: HpsgSynsem["valence"],
  sourceText?: (start: number, end: number) => string): boolean {
  const { prn, temporal } = v, recurrences = temporal?.recurrenceRanges;
  if (!prn?.enabled || prn.conditional || !prn.sourceRange ||
      prn.instructionArguments?.length !== 1 || owner.force !== AdviceForce.Sequence ||
      owner.polarity === AdvicePolarity.Negate || owner.modality ||
      owner.predicate.semanticClass === "administration" ||
      owner.args.length > 1 || selectedActionAttachment(owner, undefined, undefined) !== "procedure") return false;
  const nominal = owner.args[0], manner = prn.instructionArguments[0];
  if (manner.role !== AdviceArgumentRole.Manner || manner.span?.start !== prn.sourceRange.start ||
      manner.span.end !== prn.sourceRange.end) return false;
  if (sourceText && nominal?.role === AdviceArgumentRole.Site && !nominal.relation &&
      nominal.span?.end === owner.span.end && (nominal.conceptId || nominal.coding?.code) &&
      owner.span.end <= prn.sourceRange.start && !sourceText(owner.span.end, prn.sourceRange.start).trim()) return true;
  if (!temporal?.independentCadence || recurrences?.length !== 1) return false;
  const recurrence = recurrences[0];
  // Repeat can select an overt object, a measured amount or the
  // preceding dose. In each case the calendar precedes its Manner.
  const repeat = owner.predicate.semanticClass === "repeat";
  if (nominal ? nominal.relation || nominal.span?.end !== owner.span.end ||
      nominal.role !== AdviceArgumentRole.Site && !(repeat &&
        (nominal.role === AdviceArgumentRole.Amount || nominal.role === AdviceArgumentRole.Object)) : !repeat)
    return false;
  return owner.span.end <= recurrence.start && recurrence.end <= prn.sourceRange.start;
}

/** A PRN selected by Repeat owns its adjacent cadence. An
 * Immediate antecedent can also supply the prior point when the
 * PRN follows the interval. A standing regimen remains independent. */
export function repeatIndicationWithCadence(
  target: HpsgSynsem, action: AdviceFrame, antecedent: HpsgSynsem = target
): boolean {
  if (action.predicate.semanticClass !== "repeat" || action.polarity === AdvicePolarity.Negate) return false;
  const { prn, temporal } = target.valence;
  // The PRN can already have joined this exact occurrence when a
  // following meal Event closes. It still selects the intervening Time.
  const local = selectedActionBinding(action)?.localPrn;
  if (local?.span && action.args.indexOf(local) >= 0) {
    const end = local.span.end, start = local.span.start, nominal = action.args[0].span;
    // A cadence inside the locally indicated action is no more
    // available to another Dose than a cadence after that indication.
    return !!(target.valence.relativeInterval && end <= target.valence.relativeInterval.sourceRange.start ||
      temporal?.independentCadence && temporal.recurrenceRanges?.some(time => end <= time.start ||
        nominal && nominal.end <= time.start && time.end <= start && action.args.some(isIndicatedRepeatEvent)));
  }
  // An unframed predicate can select the direct nominal before
  // Repeat takes it as Object. The same range cannot license a
  // second Dose with the previously administered Method.
  const nominal = action.args[0]?.span;
  const interval = target.valence.relativeInterval;
  if (nominal && target.valence.instructionConditionAntecedents?.some(guard =>
      guard.prnReading && !guard.frames.length && guard.targetStart === nominal.start &&
      nominal.end <= guard.targetEnd && guard.targetEnd <= guard.sourceStart &&
      // Only a point already inside the guarded nominal belongs to
      // this occurrence. A later schedule can license a separate Dose.
      (action.args.length === 2 && isLocalRepeatEvent(action.args[1]) &&
        action.args[1].span?.end === guard.targetEnd ||
        interval && (guard.sourceEnd <= interval.sourceRange.start ||
          nominal.end <= interval.sourceRange.start && interval.sourceRange.end <= guard.targetEnd &&
          action.args.some(arg => isElapsedRepeatReference(arg) && arg.relation === interval.relation &&
            arg.span?.end === interval.sourceRange.end)) ||
        temporal?.recurrenceRanges?.some(time => guard.sourceEnd <= time.start ||
          nominal.end <= time.start && time.end <= guard.targetEnd)))) return true;
  const span = prn?.sourceRange;
  const end = nominal?.end ?? action.span.end;
  return !!(span && prn.enabled && !prn.conditional && end <= span.start &&
    prn.instructionArguments?.some(argument => argument.role === AdviceArgumentRole.Manner &&
      argument.span?.start === span.start && argument.span.end === span.end) &&
    (interval && (span.end <= interval.sourceRange.start || interval.sourceRange.end <= span.start) ||
      // A local Duration after the Event still leaves the
      // indication on the same procedure.
      action.span.end <= span.start && action.args.some(isIndicatedRepeatEvent) &&
        action.args.some((arg, i) => arg.span?.end === action.span.end && eventCourseAt(action, i)) ||
      action.args.some(arg => (isElapsedRepeatReference(arg) || repeatCadenceAdjunct(arg)) &&
        arg.span?.end === action.span.end && action.span.end <= span.start) ||
      temporal?.independentCadence && temporal.recurrenceRanges?.some(time =>
        span.end <= time.start || antecedent.head.schedule?.when?.[0] === EventTiming.Immediate &&
          end <= time.start && time.end <= span.start) ||
      action.args.some(argument => argument.role === AdviceArgumentRole.Time &&
        argument.span && span.end <= argument.span.start)));
}

/** The actual indication closes this Repeat before its elapsed
 * complement. A generic Manner cannot license that complement. */
export function indicatedRepeatHead(frame?: AdviceFrame): AdviceFrame | undefined {
  if (frame?.predicate.semanticClass !== "repeat") return;
  const indication = selectedActionBinding(frame)?.localPrn;
  if (indication?.span?.end === frame.span.end && frame.args[frame.args.length - 1] === indication &&
      (frame.args.length === 1 || frame.args.length === 2 &&
        (repeatObject(frame.args[0]) || frame.args[0].role === AdviceArgumentRole.Amount))) return frame;
}

/** Only the actual offset and Activity daughter pair can fill this
 * Time. A duration since administration or a course is independent. */
export function measuredRepeatActivity(action: AdviceFrame, event: HpsgEventSelection): AdviceArgument | undefined {
  if (action.predicate.semanticClass !== "repeat" || !event.arguments?.length) return;
  const measure = event.arguments.find(arg => arg.role === AdviceArgumentRole.Duration && arg.quantity &&
    (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After));
  if (measure && action.args.indexOf(measure) >= 0) return event.arguments.find(arg =>
    arg.role === AdviceArgumentRole.Activity && arg.relation === measure.relation && action.args.indexOf(arg) >= 0);
}

/** A locally indicated Repeat can select a Substance in addition
 * to its nominal. It remains a material argument, never a Time. */
export function selectedPrnRepeatMaterial(action: AdviceFrame): AdviceArgument | undefined {
  if (action.predicate.semanticClass !== "repeat" || action.args.length !== 3 ||
      action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate || action.modality) return;
  const [first, second, manner] = action.args;
  if (selectedActionBinding(action)?.localPrn !== manner || !manner.span) return;
  const material = repeatAccompaniment(second) ? second : repeatAccompaniment(first) ? first : undefined;
  const nominal = material === second ? first : selectedProcedureAmount(action);
  if (material?.span && nominal?.span && (nominal.role === AdviceArgumentRole.Amount ||
      nominal.role === AdviceArgumentRole.Object) && nominal.span.end <= material.span.start &&
      material.span.end <= manner.span.start && manner.span.end === action.span.end) return material;
}

/** A local indication and a Time selected by the very same Repeat.
 * A generic manner or a separate object is not evidence of a dose. */
export function selectedPrnRepeatTime(action: AdviceFrame): AdviceArgument | undefined {
  if (action.predicate.semanticClass !== "repeat") return;
  const binding = selectedActionBinding(action);
  if (!binding?.localPrn) return;
  const indication = binding.localPrn;
  const index = action.args.indexOf(indication);
  if (index < 0) return;
  const time = action.args[index + 1];
  // A course bounds the preceding Time without displacing it as
  // the argument selected by a trailing local indication.
  let end = index;
  // Provider valence may put the selected procedural Amount last,
  // even though its source precedes the governed Time and course.
  if (end > 1 && action.args[end - 1].role === AdviceArgumentRole.Amount &&
      selectedProcedureAmount(action) === action.args[end - 1]) end--;
  if (end && eventCourseAt(action, end - 1)) end--;
  if (end === 1 && isIndicatedRepeatEvent(action.args[0])) return action.args[0];
  // One date can restrict a list of clock positions. All of them
  // qualify the same cadence, including a Repeat without a nominal.
  let cadence = end;
  while (cadence > 1 && repeatCadenceAdjunct(action.args[cadence - 1])) cadence--;
  if (cadence < end && isCadenceArgument(action.args[cadence - 1])) return action.args[cadence - 1];
  // A governed Substance can follow a clock as well as an
  // interval. Its presence does not displace the local Time.
  if (end >= 2 && repeatAccompaniment(action.args[end - 1]) && isIndicatedRepeatEvent(action.args[end - 2]))
    return action.args[end - 2];
  if (end >= 2 && isElapsedRepeatReference(action.args[end - 1]) &&
      isIndicatedRepeatEvent(action.args[end - 2])) return action.args[end - 2];
  if (end === 1 || end === 2) {
    const prior = action.args[end - 1];
    if (isElapsedRepeatReference(prior) || isCadenceArgument(prior)) return prior;
  }
  if (end >= 2) {
    const prior = action.args[end - 1];
    if (isIndicatedRepeatEvent(prior)) return prior;
    if (prior.role === AdviceArgumentRole.Amount && isIndicatedRepeatEvent(action.args[end - 2]))
      return action.args[end - 2];
  }
  if (index <= 1 && time && (isCadenceArgument(time) || isElapsedRepeatReference(time))) return time;
  for (const event of binding.events) {
    const activity = measuredRepeatActivity(action, event);
    if (activity && indication.span &&
        (indication.span.end <= event.source.start || event.source.end <= indication.span.start)) return activity;
  }
}

/** Two explicitly disjoined Repeat predicates can contrast intervals.
 * A bare second operand cannot donate its cadence to an administration. */
export function prnRepeatChoice(synsem: HpsgSynsem): boolean {
  const actions = synsem.valence.instructionActions;
  if (actions?.length !== 2 || actions[1].predicate.semanticClass !== "repeat" ||
      actions[1].polarity === AdvicePolarity.Negate || !selectedPrnRepeatTime(actions[0])) return false;
  return !!synsem.valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction" &&
    selectedActionOrigin(edge.left) === selectedActionOrigin(actions[0]) &&
    selectedActionOrigin(edge.right) === selectedActionOrigin(actions[1]));
}

/** The direct adjunct and the completed utterance select the same
 * lexical PRN daughter. The argument array is local to this construction. */
export function selectLocalActionAdjuncts(
  owner: AdviceFrame, arguments_: AdviceArgument[], end: number,
  sourceText: (start: number, end: number) => string, prn: HpsgSynsem["valence"]["prn"]
): AdviceFrame {
  if (prn?.enabled && !prn.conditional) for (let i = 0; i < arguments_.length; i++) {
    const argument = arguments_[i];
    // A PRN can be localized only when its entire reason is known.
    // A single coded subphrase does not license removing the remainder.
    if (argument.role === AdviceArgumentRole.Manner && (prn.instructionArguments?.indexOf(argument) ?? -1) >= 0) {
      const component = argument.components?.length === 1 ? argument.components[0] : undefined;
      const reason = component?.coding && component.text === prn.reasonText && prn.reasons?.length === 1
        ? defaultSymptomForWording(component.coding.system, component.coding.code, component.text) : undefined;
      if (reason?.i18n || !prn.reasonText && !component) {
        const { authoredPhrase, ...selected } = argument;
        arguments_[i] = { ...selected,
          i18n: localAsNeededLabels(reason?.i18n, reason?.text, component?.text) };
      }
    }
  }
  const span = { start: owner.span.start, end };
  // A local Time can attach before or after the same head is marked.
  // A localized PRN still owns a separate mutable indication binding.
  const frame = selectedTimeAction(owner, owner, { ...owner,
    args: [...owner.args, ...arguments_], span, sourceText: sourceText(span.start, span.end) },
    prn ? undefined : arguments_[0]);
  if (prn?.enabled && !prn.conditional && prn.instructionArguments?.length) {
    const manner = arguments_.find(argument => argument.role === AdviceArgumentRole.Manner);
    // A reason after the cadence refines the preceding PRN. The
    // original indication still licenses that cadence on this Repeat.
    if (manner) {
      const binding = selectedActionBinding(frame)!;
      if (owner.predicate.semanticClass !== "repeat" || !binding.localPrn ||
          owner.args.indexOf(binding.localPrn) < 0) publishSelectedActionIndication(frame, manner);
    }
  }
  return frame;
}

/** Actual PRN, count and cadence daughters fill the adjacent local action's
 * manner valence. Their selected owner determines execution before projection. */
/** A marked delimiter acquired by the adjunct itself (for example the
 * comma in ", PRN") may precede its selected argument. Only whitespace
 * and actual tokens of that adjunct can lie between the target and the
 * argument; unrelated words still reject the attachment. */
function adjunctOwnsGap(
  adjunct: HpsgConditionInput, from: number, to: number,
  sourceText: (start: number, end: number) => string
): boolean {
  if (to < from) return false;
  let cursor = from;
  const tokens = new SourceCursor(adjunct.tokens);
  for (let token = tokens.next(); token !== undefined; token = tokens.next()) {
    if (token.sourceEnd <= cursor || token.sourceStart >= to) continue;
    if (token.sourceStart < cursor || sourceText(cursor, token.sourceStart).trim()) return false;
    cursor = token.sourceEnd;
  }
  return !sourceText(cursor, to).trim();
}

/** An already selected local PRN on a dependent measured Repeat is
 * also the owner of its following For duration. This cannot promote
 * the Repeat to a new administration or bound the earlier Immediate. */
function dependentIndicatedRepeatCourse(target: HpsgSynsem, options?: ParseOptions): AdviceFrame | undefined {
  const actions = target.valence.instructionActions, { dose, schedule } = target.head;
  const binding = dose?.actionBinding;
  if (actions?.length !== 2 || !binding || !!binding.preparation ||
      dose.defaulted || schedule?.when?.length !== 1 || schedule.when[0] !== EventTiming.Immediate ||
      target.valence.prn || target.valence.instructionCondition || target.cont.utterance) return;
  const [initial, repeat] = actions, link = target.cont.instructionRelations?.[0];
  if (repeat.predicate.semanticClass !== "repeat" || repeat.force !== AdviceForce.Sequence || repeat.modality ||
      repeat.polarity || repeat.args.length !== 3 || frameActionDefinition(repeat, options)?.definesDose ||
      target.cont.instructionRelations?.length !== 1 || !link?.implicit || link.kind !== AdviceRelation.Then ||
      !link.from.action || !link.to.action || initial.span.end > link.sourceRange.start ||
      link.sourceRange.end > repeat.span.start ||
      selectedActionOrigin(link.from.action) !== selectedActionOrigin(initial) ||
      selectedActionOrigin(link.to.action) !== selectedActionOrigin(repeat) ||
      selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(initial)) return;
  const [amount, cadence, need] = repeat.args;
  if (amount.role === AdviceArgumentRole.Amount && amount.quantity?.unit && amount.span &&
      isCadenceArgument(cadence) && cadence.span && cadence.span.start >= amount.span.end &&
      need.role === AdviceArgumentRole.Manner && selectedActionBinding(repeat)?.localPrn === need &&
      need.span?.end === repeat.span.end && need.span.start >= cadence.span.end) return repeat;
}

export function selectedActionAdjunctDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem,
  sourceText?: (start: number, end: number) => string, indicationMarker?: TextRange, options?: ParseOptions
): { left: HpsgSynsem; right: HpsgSynsem; consumedTokenIndices: number[] } | undefined {
  const bind = (targetSign: HpsgConditionInput, adjunctSign: HpsgConditionInput, target: HpsgSynsem, adjunct: HpsgSynsem) => {
    const prn = adjunct.valence.prn, temporal = adjunct.valence.temporal;
    let constraints = temporal?.constraints;
    const schedule = adjunct.head.schedule;
    const references = target.valence.instructionReferences;
    const clocks = references?.length && temporal?.clocks?.length === 1 &&
      !temporal.clocks[0].owner && !temporal.clocks[0].relation &&
      temporal.clocks[0].arguments?.length ? temporal.clocks[0] : undefined;
    // A procedure that selected a local PRN can also license its
    // adjacent recurrence. Both daughters must share the actual owner.
    const cadences = temporal?.independentCadence && schedule?.period !== undefined &&
      (references?.length || prn?.instructionArguments?.length ||
        target.valence.instructionActions?.some(action => selectedActionBinding(action)?.localPrn)) &&
      schedule.periodUnit !== undefined && !schedule.when?.length && (!schedule.timeOfDay?.length || clocks)
      ? temporal.recurrenceRanges : undefined;
    const duration = temporal?.durations?.length === 1 ? temporal.durations[0] : undefined;
    // A previously closed procedure may also take a For bound. Require
    // the same owner's selected cadence and indication in either order. The
    // independent medication and its own bound remain separate.
    const courseClaim = !references?.length && duration && !prn && !cadences && !clocks && !constraints?.length &&
      !adjunct.valence.instructionActions?.length && target.valence.temporal?.constraints?.length === 1
      ? target.valence.temporal.constraints[0] : undefined;
    const procedure = courseClaim?.owner;
    const indication = procedure && selectedActionBinding(procedure)?.localPrn;
    // A recurrence or a measured Activity can already be local to
    // Repeat. Its offset and the prospective course occupy distinct slots.
    const timed = duration && !prn && !references?.length && !cadences && !clocks && !constraints?.length &&
      !target.head.schedule && target.valence.instructionActions?.length === 1 &&
      !adjunct.valence.instructionActions?.length ? target.valence.instructionActions[0] : undefined;
    // A closed indication can intervene between the cadence and its
    // course. Only the very Repeat selected by that condition may
    // take a duration across it. Observed states keep their own span.
    const repeat = timed?.predicate.semanticClass === "repeat" && timed.force === AdviceForce.Sequence &&
      !timed.modality && !timed.polarity ? timed : undefined;
    const activity = repeat && target.cont.eventSelections?.find(event =>
      event.owner === repeat && event.source.end === repeat.span.end && measuredRepeatActivity(repeat, event));
    const guard = repeat && target.cont.scopedAdministrations?.length === 1 &&
      target.valence.instructionConditionAntecedents?.length === 1 ? target.valence.instructionConditionAntecedents[0] : undefined;
    const need = repeat && guard && guard.prnReading && !guard.alternative &&
      duration && guard.followingCourse?.start === duration.sourceRange.start &&
      guard.followingCourse.end === duration.sourceRange.end &&
      guard.frames.length === 1 && guard.targetStart === repeat.span.start && guard.targetEnd === repeat.span.end &&
      guard.targetEnd <= guard.sourceStart &&
      selectedActionOccurrences([repeat]).current(guard.frames[0]) === repeat ? guard : undefined;
    // An activity can have a complete Object, cadence and clock before
    // the following course arrives. No medication can own that bound.
    const scheduledObject = timed?.predicate.semanticClass === "activity" &&
      timed.force === AdviceForce.Sequence && !timed.modality && !timed.polarity &&
      !target.head.method && !target.head.dose && timed.args[0]?.role === AdviceArgumentRole.Object &&
      timed.args.some(isCadenceArgument) && timed.args.some(isLocalRepeatEvent) ? timed : undefined;
    const eventCourse = repeat && (activity ||
      (need || selectedPrnRepeatTime(repeat)) && repeat.args.some(isIndicatedRepeatEvent) ||
      repeat.args.some(isCadenceArgument) && (need || repeat.args.some(isLocalRepeatEvent))) ? repeat : scheduledObject;
    const indicatedCourse = duration && !schedule?.timeOfDay?.length && !schedule?.when?.length &&
      !schedule?.period && !prn && !constraints?.length && !references?.length &&
      !adjunct.valence.instructionActions?.length ? dependentIndicatedRepeatCourse(target, options) : undefined;
    const localCourse = courseClaim && procedure && indication?.span &&
      procedure.args.indexOf(indication) >= 0 && courseClaim.selectedScope === "procedure" &&
      courseClaim.argument && procedure.args.indexOf(courseClaim.argument) >= 0 &&
      (indication.span.end === procedure.span.end && courseClaim.sourceRange.end <= indication.span.start ||
       courseClaim.sourceRange.end === procedure.span.end && indication.span.end <= courseClaim.sourceRange.start) &&
      courseClaim.value.period !== undefined && courseClaim.value.periodUnit !== undefined ? procedure :
      eventCourse ?? indicatedCourse;
    const bound = (references?.length || localCourse) && duration?.kind === "duration" && !duration.selectedScope && !duration.followsCourse &&
      !duration.phaseOrigin && !duration.treatmentOrigin && (duration.relation === AdviceRelation.For || need && !duration.relation) &&
      schedule?.duration !== undefined && schedule.durationUnit !== undefined &&
      (!schedule.durationMaxUnit || schedule.durationMaxUnit === schedule.durationUnit)
      ? duration : undefined;
    if (!prn?.instructionArguments?.length && !constraints?.some(value => value.argument && !value.owner) &&
        !cadences?.length && !bound && !clocks) return undefined;
    if (!sourceText || targetSign.span.end !== adjunctSign.span.start ||
        adjunct.head.method || adjunct.head.dose ||
        adjunct.valence.site || adjunct.cont.condition) return undefined;
    const arguments_: AdviceArgument[] = [];
    for (const value of constraints ?? []) if (value.argument && !value.owner) arguments_.push(value.argument);
    for (const argument of prn?.instructionArguments ?? []) arguments_.push(argument);
    if (cadences?.length && schedule) {
      constraints = constraints?.slice() ?? [];
      for (const recurrence of cadences) {
        const argument = selectedCadenceTimeArgument(adjunct, recurrence, arguments_,
          sourceText(recurrence.start, recurrence.end));
        arguments_.push(argument);
        constraints.push({ sourceRange: recurrence, argument, value: {
          frequency: schedule.frequency, frequencyMax: schedule.frequencyMax,
          period: schedule.period, periodMax: schedule.periodMax, periodUnit: schedule.periodUnit
        } });
      }
    }
    if (bound && schedule) {
      const span = bound.sourceRange;
      const quantity: NonNullable<AdviceArgument["quantity"]> = schedule.durationMax !== undefined
        ? { range: { low: schedule.duration!, high: schedule.durationMax }, unit: schedule.durationUnit }
        : { value: schedule.duration, unit: schedule.durationUnit };
      if (schedule.durationComparator) quantity.comparator = schedule.durationComparator;
      arguments_.push({ role: AdviceArgumentRole.Duration, relation: bound.relation ?? AdviceRelation.For, quantity,
        text: sourceText(span.start, span.end), span });
    }
    arguments_.sort((a, b) => (a.span?.start ?? 0) - (b.span?.start ?? 0));
    const clockSpan = clocks?.sourceRange;
    const first = arguments_[0]?.span ?? clockSpan;
    if (!first) return undefined;
    const actions = target.valence.instructionActions;
    let owner: AdviceFrame | undefined;
    for (const action of actions ?? []) {
      if (action.span.end <= first.start && (!owner || owner.span.end < action.span.end)) owner = action;
    }
    if (!owner || !actions || selectedActionAttachment(owner, target.head.dose, target.head.method)!== "procedure")
      return undefined;
    // A complete independent recurrence and its own count can constrain the
    // adjoining measured administration. A provisional procedure reading of
    // Repeat must not spend just the count and leave the cadence behind.
    const dose = target.head.dose, amount = owner.args[0], measured = target.valence.temporal?.doseRanges;
    const count = constraints?.length === 1 ? constraints[0] : undefined;
    const cadence = temporal?.recurrenceRanges?.length === 1 ? temporal.recurrenceRanges[0] : undefined;
    if (owner.predicate.semanticClass === "repeat" && owner.force === AdviceForce.Sequence && !owner.polarity &&
        !owner.modality && owner.args.length === 1 && acceptsElidedRepeatDose(frameActionDefinition(owner, options)) &&
        !!dose?.unit && !dose.defaulted && !dose.occurrenceMaximum &&
        dose.attachmentClass !== "procedure" && !target.head.schedule && !prn && !references?.length &&
        amount.span?.end === owner.span.end &&
        (dose.actionBinding?.frame === owner && dose.actionBinding.argument === amount ||
          amount.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(amount) && measured?.length === 1 &&
          measured[0].start === amount.span.start && measured[0].end === amount.span.end) &&
        schedule?.period && temporal?.independentCadence && count && !count.owner && !count.selectedScope &&
        (count.value.count !== undefined || count.value.countMax !== undefined) && cadence &&
        owner.span.end <= count.sourceRange.start && owner.span.end <= cadence.start &&
        (count.sourceRange.end <= cadence.start || cadence.end <= count.sourceRange.start)) return undefined;
    // A Repeat can retain a lexical PRN even under negation. This
    // selects its local adjunct without authorizing a medication dose.
    const localNeed = references?.length || owner.predicate.semanticClass === "repeat" ||
      (owner.polarity !== AdvicePolarity.Negate || owner.polaritySource === "shared") && !owner.modality;
    // A medication occurrence ceiling after a completed Repeat limits
    // the administered dose. It cannot be a second Time on the procedure.
    const localCalendar = cadences?.length && prn?.enabled;
    if (owner.predicate.semanticClass === "repeat" && owner.polarity !== AdvicePolarity.Negate &&
        (owner.args.length || localCalendar) && constraints?.some(value => !value.owner &&
          (value.value.countMax !== undefined && (localCalendar || owner.args.length === 1 || selectedPrnRepeatTime(owner)) ||
           value.occurrenceScope === "medication" ||
           value.occurrenceScope === "generic" && owner.args.length === 2 &&
           owner.span.end <= value.sourceRange.start &&
           (owner.args[0].role === AdviceArgumentRole.Amount && owner.args[0].quantity?.unit ||
            owner.args[0].role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(owner.args[0]))))) {
      const time = selectedPrnRepeatTime(owner) ?? owner.args[owner.args.length - 1];
      if (localCalendar || isElapsedRepeatReference(time) || isCadenceArgument(time)) return undefined;
    }
    // A reference makes this measured Action dependent on another actual
    // administration. Ordinary procedures can accompany a separately scheduled
    // medication; proximity alone never moves their neighboring cadence.
    if (cadences?.length || bound || clocks) {
      const occurrences = selectedActionOccurrences(actions);
      let selected = false;
      for (const reference of references ?? []) {
        if (occurrences.current(reference.frame) === owner && owner.args.indexOf(reference.argument) >= 0) {
          selected = true;
          break;
        }
      }
      if (bound && owner === localCourse) selected = true;
      if (!selected && localNeed && cadences?.length && !bound && !clocks) {
        const prior = selectedActionBinding(owner)?.localPrn;
        selected = Boolean(prior && prior.span?.end === owner.span.end && owner.args.indexOf(prior) >= 0 ||
          prn?.instructionArguments?.some(arg => arg.role === AdviceArgumentRole.Manner && arg.span &&
            arg.span.end <= cadences[0].start));
        if (!selected && !owner.args.length && actions?.[1] === owner && prnRepeatChoice(target))
          selected = true;
        if (!selected && !target.head.method && !target.head.dose && !target.head.schedule)
          selected = directProcedureIndication(owner, adjunct.valence);
      }
      if (!selected) return undefined;
    } else if (adjunct.valence.instructionActions?.length) return undefined;
    // The governing procedure must already own, or concurrently acquire,
    // the relevant cadence or indication before its bound closes.
    if (bound || clocks) {
      if (bound && owner.args.some(argument => argument.role === AdviceArgumentRole.Duration &&
          (!activity?.arguments || activity.arguments.indexOf(argument) < 0))) return undefined;
      const boundary = bound?.sourceRange ?? clocks!.sourceRange;
      const origin = selectedActionOrigin(owner);
      const ownsCadence = owner === eventCourse || cadences?.some(range => range.end <= boundary.start) ||
        target.valence.temporal?.constraints?.some(value => value.owner &&
          selectedActionOrigin(value.owner) === origin && value.selectedScope === "procedure" &&
          value.sourceRange.end === owner.span.end && value.value.period !== undefined &&
          value.value.periodUnit !== undefined);
      // The same modifier may already have joined this exact Action,
      // or it can arrive with its Duration as one daughter.
      const prior = bound && selectedActionBinding(owner)?.localPrn;
      const ownsPrn = bound && (prior && prior.span?.end === owner.span.end && owner.args.indexOf(prior) >= 0 ||
        prn?.enabled && !prn.conditional && prn.instructionArguments?.some(argument =>
          argument.role === AdviceArgumentRole.Manner && argument.span && argument.span.end <= boundary.start));
      if (!ownsCadence && !ownsPrn) return undefined;
    }
    let end = bound && need && owner === repeat ? need.sourceEnd : owner.span.end;
    if (indicationMarker) {
      // Only the actual marker of a complete trailing indication can
      // separate the last timed Repeat from its local Manner.
      if (owner.predicate.semanticClass !== "repeat" || owner.polarity === AdvicePolarity.Negate ||
          owner !== actions[actions.length - 1] || end !== conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)!.sourceEnd ||
          !prn?.sourceRange || prn.sourceRange.start !== first.start || prn.conditional ||
          !owner.args.some(arg => isElapsedRepeatReference(arg) || isIndicatedRepeatEvent(arg) || isCadenceArgument(arg)) ||
          end > indicationMarker.start || indicationMarker.end > first.start ||
          sourceText(end, indicationMarker.start).trim()) return;
      end = indicationMarker.end;
    }
    for (const argument of arguments_) {
      if (!argument.span || argument.span.start < end ||
          !adjunctOwnsGap(adjunctSign, end, argument.span.start, sourceText))
        return undefined;
      end = argument.span.end;
    }
    // A coordinated Clock has a single lexical envelope including its
    // governor and conjunction. Retain its individual selected Time arguments.
    if (clocks && clockSpan) {
      if (end > clockSpan.start || !adjunctOwnsGap(adjunctSign, end, clockSpan.start, sourceText)) return undefined;
      for (const argument of clocks.arguments!) {
        if (!argument.span || argument.span.start < clockSpan.start || argument.span.end > clockSpan.end ||
            !argument.normalized || clocks.values.indexOf(argument.normalized) < 0) return undefined;
        arguments_.push(argument);
      }
      end = clockSpan.end;
    }
    // A later action may share the right constituent but never the adjunct.
    for (const action of adjunct.valence.instructionActions ?? [])
      if (action.span.start < end) return undefined;
    let selectedHead = adjunct.head;
    if (bound && schedule) {
      // Discharge only this exact local Duration. Keep independently selected
      // schedule/constraint daughters available to ordinary unification.
      const remaining = { ...schedule };
      delete remaining.duration; delete remaining.durationUnit; delete remaining.durationMax;
      delete remaining.durationMaxUnit; delete remaining.durationComparator;
      remaining.sourceRanges = schedule.sourceRanges?.filter(range =>
        range.start !== bound.sourceRange.start || range.end !== bound.sourceRange.end);
      const hasValue = Object.keys(remaining).some(key =>
        key !== "sourceRanges" && key !== "attachmentClass" && key !== "timingCode" &&
        remaining[key as keyof HpsgScheduleFeature] !== undefined);
      selectedHead = { ...adjunct.head, schedule: hasValue ? remaining : undefined };
    }
    const frame = selectLocalActionAdjuncts(owner, arguments_, end, sourceText, localNeed ? prn : undefined);
    // Rebind the selected reference and its temporal daughters together.
    // Event-local rows retain their own arguments, even with a common origin.
    const selected = publishSelectedActionOccurrences(target, target.head.method,
      actions.map(value => value === owner ? frame : value));
    const consumedTokenIndices: number[] = [], tokens = new SourceCursor(adjunctSign.tokens);
    for (let token = tokens.next(); token !== undefined; token = tokens.next()) {
      if (clockSpan && clockSpan.start <= token.sourceStart && token.sourceEnd <= clockSpan.end ||
          arguments_.some(argument => argument.span!.start <= token!.sourceStart && token!.sourceEnd <= argument.span!.end))
        consumedTokenIndices.push(token.index);
    }
    return {
      consumedTokenIndices,
      target: selected,
      adjunct: { ...adjunct, head: selectedHead, valence: { ...adjunct.valence,
        prn: prn?.instructionArguments?.length ? undefined : prn,
        ...(constraints?.length || bound ? { temporal: { ...temporal,
          ...(bound ? { durations: undefined } : {}),
          ...(cadences?.length ? { recurrenceRanges: undefined, independentFrequency: undefined,
            independentCadence: undefined } : {}),
          constraints: constraints?.map(value => value.argument && !value.owner
            ? { ...value, owner: frame, selectedScope: "procedure" as const } : value) } } : {}) } }
    };
  };
  const rightAdjunct = bind(left, right, leftSynsem, rightSynsem);
  if (rightAdjunct) return { left: rightAdjunct.target, right: rightAdjunct.adjunct,
    consumedTokenIndices: rightAdjunct.consumedTokenIndices };
  const leftAdjunct = bind(right, left, rightSynsem, leftSynsem);
  return leftAdjunct ? { left: leftAdjunct.adjunct, right: leftAdjunct.target,
    consumedTokenIndices: leftAdjunct.consumedTokenIndices } : undefined;
}

// Different proofs can refine the very same Action with the
// same selected arguments. Give that refinement a single owner before
// any of its occurrence references escape to a mother. Actual owners,
// predecessor bindings and argument aliases remain distinct.
const selectedRefinements = new WeakMap<HpsgUnificationContext, {
  ports: NativePortIndex; frames: AdviceFrame[]; arguments: AdviceArgument[]; events: HpsgEventSelection[]; eventSources: WeakMap<HpsgEventSelection, HpsgEventSelection>; eventBindings: EventBindingFact[]; argumentSelections: ActionSelectionFact[];
}>();

function refinementIndex(context: HpsgUnificationContext) {
  let table = selectedRefinements.get(context);
  if (!table) selectedRefinements.set(context, table = { ports: new NativePortIndex(), frames: [], arguments: [], events: [], eventSources: new WeakMap(), eventBindings: [], argumentSelections: [] });
  return table;
}

// Only locally constructed arguments enter this relation. A lexical
// or nominated Time, even with equal fields, retains its own identity.
export function selectedCalendarArgument(context: HpsgUnificationContext, action: AdviceFrame, arg: AdviceArgument): AdviceArgument {
  const table = refinementIndex(context);
  const key = table.ports.intern([{ kind: "nominal", origin: action }, { kind: "value", value: arg }]).id;
  return table.arguments[key] ??= arg;
}

/** Wording follows an already proved actual reference. It changes no
 * nominal argument facts, and its closed labels do not create another
 * argument occurrence for each proof of that same reference. */
export function refineSelectedArgumentWording(context: HpsgUnificationContext, argument: AdviceArgument,
  wording: Pick<AdviceArgument, "i18n" | "medicationReferenceI18n">): AdviceArgument {
  const table = refinementIndex(context);
  const key = table.ports.intern([
    { kind: "value", value: ["argument-wording", wording] },
    { kind: "nominal", origin: argument }
  ]).id;
  return table.arguments[key] ??= { ...argument, ...wording };
}

export function refineSelectedAction(context: HpsgUnificationContext, action: AdviceFrame,
  change: Partial<Pick<AdviceFrame, "predicate" | "span" | "sourceText" | "relation" | "args" |
    "polarity" | "polaritySource" | "force" | "modality">>): AdviceFrame {
  const copy = { ...action, ...change };
  const table = refinementIndex(context);
  const ports: NativeObservedPort[] = [
    { kind: "nominal", origin: action },
    { kind: "nominal", origin: copy.predicate },
    { kind: "value", value: [copy.span.start, copy.span.end, copy.sourceText, "relation" in copy, copy.relation,
      copy.force, "polarity" in copy, copy.polarity, "polaritySource" in copy, copy.polaritySource,
      "modality" in copy, copy.modality] }
  ];
  for (const origin of copy.args) ports.push({ kind: "nominal", origin });
  const key = table.ports.intern(ports).id;
  return table.frames[key] ??= preserveSelectedActionOrigin(action, copy);
}

/** Scope selects a new view of the same actual Event. Its owner, local
 * arguments, row, condition and administration references are constructor
 * inputs, not fresh names for each binary proof reaching that selection. */
export function refineSelectedEvent(context: HpsgUnificationContext, event: HpsgEventSelection,
  change: Pick<HpsgEventSelection, "owner" | "representation" | "arguments" | "instruction" | "administration"> &
    Partial<Pick<HpsgEventSelection, "condition" | "inheritedAdministration">>): HpsgEventSelection {
  const copy = { ...event, ...change }, table = refinementIndex(context);
  // A native scope changes only these declared fields. Its original selected
  // Event remains the source even when another binary proof scopes it twice.
  const source = table.eventSources.get(event) ?? event;
  const ports: NativeObservedPort[] = [
    { kind: "value", value: ["event-scope", copy.representation, "condition" in copy,
      "inheritedAdministration" in copy, copy.inheritedAdministration] },
    { kind: "nominal", origin: source },
    copy.owner ? { kind: "nominal", origin: copy.owner } : { kind: "absent" },
    copy.arguments ? { kind: "nominal", origin: copy.arguments } : { kind: "absent" },
    copy.instruction ? { kind: "nominal", origin: copy.instruction } : { kind: "absent" },
    copy.condition ? { kind: "nominal", origin: copy.condition } : { kind: "absent" },
    copy.administration ? { kind: "nominal", origin: copy.administration.head } : { kind: "absent" },
    copy.administration?.refines ? { kind: "nominal", origin: copy.administration.refines } : { kind: "absent" }
  ];
  const key = table.ports.intern(ports).id;
  let selected = table.events[key];
  if (!selected) {
    table.events[key] = selected = copy;
    table.eventSources.set(selected, source);
  }
  return selected;
}

export interface SelectedActionOccurrenceIndex {
  /** Ordered alternatives of an actual lexical origin; never a unique-owner key. */
  readonly origins: ReadonlyMap<AdviceFrame, readonly AdviceFrame[]>;
  get(frame: AdviceFrame): number | undefined;
  has(frame: AdviceFrame): boolean;
  current(frame: AdviceFrame): AdviceFrame | undefined;
}

/** A closed coordination can select an unframed right operand. Both the
 * Action and the row must still be actual daughters of the selected reading.
 * Their reference proof is shared by the direct Action and graph projections. */
export function selectedOpaqueCoordination(
  valence: HpsgSynsem["valence"], directive: HpsgInstructionDirective,
  occurrences: SelectedActionOccurrenceIndex
) {
  const tail = directive.unresolvedCoordinationTail, instruction = tail?.instruction;
  if (!tail?.closed || !instruction || instruction.frames?.length ||
      !valence.instructions || valence.instructions.indexOf(instruction) < 0) return undefined;
  const leftActionIndex = occurrences.get(directive.frame);
  return leftActionIndex === undefined ? undefined : { leftActionIndex, instruction, tail };
}

const selectedActionIndexes = new WeakMap<readonly AdviceFrame[], SelectedActionOccurrenceIndex>();

/** The selected Event and the extended Action share the new owner. Keep the
 * same association for a later mother that composes this Event again. */
export function extendLocalDuration(
  owner: AdviceFrame, event: HpsgEventSelection, duration: AdviceArgument, sourceText: string
): { frame: AdviceFrame; selected: HpsgEventSelection } {
  const frame = preserveSelectedActionOrigin(owner, { ...owner, args: owner.args.concat(duration),
    span: { start: owner.span.start, end: duration.span!.end }, sourceText });
  const selected = { ...event, owner: frame };
  const prior = selectedActionBinding(frame)!;
  replaceSelectedActionEvents(frame, prior.events.map(value => value.source === event.source ? selected : value));
  return { frame, selected };
}

/** Index an immutable selected reading. Exact membership wins; only actual
 * construction predecessors can name its current occurrence. A shared origin
 * retains every ordered alternative and cannot collapse competing refinements. */
export function selectedActionOccurrences(actions: readonly AdviceFrame[]): SelectedActionOccurrenceIndex {
  let index = selectedActionIndexes.get(actions);
  if (index) return index;

  // The published contract only distinguishes a unique position, repeated
  // references to one current frame, and ambiguous current frames.
  // Never allocate a position array for any of those outcomes.
  type Slot = number | AdviceFrame | null;
  let exact: Map<AdviceFrame, Slot> | undefined;
  let origins: Map<AdviceFrame, AdviceFrame[]> | undefined;
  const originGroups = () => {
    if (!origins) {
      origins = new Map();
      for (let i = 0; i < actions.length; i++) {
        const frame = actions[i], origin = selectedActionOrigin(frame);
        const bucket = origins.get(origin);
        if (bucket) bucket.push(frame); else origins.set(origin, [frame]);
      }
    }
    return origins;
  };
  const add = (map: Map<AdviceFrame, Slot>, key: AdviceFrame, at: number, current: AdviceFrame) => {
    const prior = map.get(key);
    if (prior === undefined) map.set(key, at);
    else if (prior !== null) map.set(key, (typeof prior === "number" ? actions[prior] : prior) === current ? current : null);
  };
  const slot = (frame: AdviceFrame): Slot | undefined => {
    if (actions.length === 1) {
      const action = actions[0];
      return selectedActionDescendsFrom(action, frame) ? 0 : undefined;
    }
    // The existing ordered source proves one current occurrence per origin.
    // Retrieve that candidate directly; only its exact constructor lineage
    // establishes membership. A point query does not need a prefix map.
    if (hasOrderedActionOrigins(actions)) {
      const at = orderedOriginPosition(actions, selectedActionOrigin(frame));
      return at >= 0 && selectedActionDescendsFrom(actions[at], frame) ? at : undefined;
    }
    if (!exact) {
      exact = new Map();
      for (let i = 0; i < actions.length; i++) add(exact, actions[i], i, actions[i]);
    }
    const own = exact.get(frame);
    if (own !== undefined) return own;
    // An origin narrows candidates; only the actual constructor lineage
    // establishes membership. Unrelated predecessor histories stay untouched.
    let inherited: Slot | undefined;
    const candidates = originGroups().get(selectedActionOrigin(frame));
    if (candidates) for (const action of candidates) {
      if (!selectedActionDescendsFrom(action, frame)) continue;
      if (inherited === undefined) inherited = exact.get(action);
      else if ((typeof inherited === "number" ? actions[inherited] : inherited) !== action) return null;
    }
    return inherited;
  };
  index = {
    get origins() { return originGroups(); },
    get(frame) {
      const value = slot(frame);
      return typeof value === "number" ? value : undefined;
    },
    has(frame) { return typeof slot(frame) === "number"; },
    current(frame) {
      const value = slot(frame);
      return typeof value === "number" ? actions[value] : value ?? undefined;
    }
  };
  selectedActionIndexes.set(actions, index);
  return index;
}

/** A previous signed conjunct's completed Amount survives in its Action
 * valence. It is not a Dose constraint on a different measured conjunct. */
export function localSignedMeasure(s: HpsgSynsem, selectedList = false): AdviceFrame | undefined {
  const dose = s.head.dose, binding = dose?.actionBinding;
  if (dose?.attachmentClass !== "procedure" || !binding ||
      binding.preparation && (!selectedList || binding.administration)) return;
  const actions = s.valence.instructionActions;
  const amounts = s.valence.instructionAmounts;
  if (!actions?.length || !amounts?.length) return;
  // A left-to-right series appends its current quantity last.
  let present = false;
  for (let i = amounts.length - 1; i >= 0; --i) {
    const live = amounts[i].dose.actionBinding;
    if (live?.argument === binding.argument && selectedActionOrigin(live.frame) === selectedActionOrigin(binding.frame)) {
      present = true;
      break;
    }
  }
  if (!present) return;
  const owner = selectedActionOccurrences(actions).current(binding.frame);
  return owner?.polarity === AdvicePolarity.Negate && owner.args.indexOf(binding.argument) >= 0 ? owner : undefined;
}



/** Exact source parameters of the current selected Site/Action reading.
 * The carrier retains their correlated original support separately. */
export interface SelectedSiteOwnerView {
  readonly site?: HpsgSiteFeature;
  readonly tail?: AdviceFrame;
  readonly ownerAtTail: boolean;
}

/** Observe actual current native owners, never a same-origin substitute.
 * No Site owner or no current Action is an explicit negative observation. */
export function selectedSiteOwnerView(
  valence: Pick<HpsgSynsem["valence"], "site" | "instructionActions">
): SelectedSiteOwnerView {
  const site = valence.site, actions = valence.instructionActions;
  const tail = actions?.[actions.length - 1];
  const ownerAtTail = Boolean(site?.actionOwner && tail &&
    selectedActionOccurrences(actions!).current(site.actionOwner) === tail);
  return { site, tail, ownerAtTail };
}

/** The caller proves the existing independent-Action AND certificate:
 * nonempty ordered/disjoint Actions, no Method, and local Site owners.
 * This advances only that source view; later scope/Amount refinements
 * require their actual current operation. No Action prefix is rebuilt. */
export function appendIndependentSiteOwnerViews(
  left: SelectedSiteOwnerView & { readonly tail: AdviceFrame },
  right: SelectedSiteOwnerView & { readonly tail: AdviceFrame }
): SelectedSiteOwnerView & { readonly tail: AdviceFrame } {
  return { site: right.site ?? left.site, tail: right.tail, ownerAtTail: !!right.site && right.ownerAtTail };
}

/** The selected weekday must still supply the scheduled Calendar field. */
export function scheduledWeekday(s: HpsgSynsem): TextRange | undefined {
  const days = s.head.schedule?.dayOfWeek;
  if (!days?.length) return undefined;
  // A weekday can already fill the explicit administration’s own Time
  // slot. A different action cannot lend its calendar to this choice.
  const binding = s.head.dose?.actionBinding;
  return s.valence.temporal?.constraints?.find(day =>
    day.value.dayOfWeek === days && (!day.owner || day.selectedScope === "administration" &&
      day.owner === (binding?.administration ?? binding?.frame)))?.sourceRange;
}

/** Read the one existing weekday Time owned by this selected occurrence.
 * Constraint owners resolve through the caller's immutable occurrence index;
 * an origin match never substitutes for the actual current Action. */
export function selectedActionWeekdayTime(
  action: AdviceFrame, constraints: readonly HpsgScheduleConstraintDaughter[] | undefined,
  occurrences: SelectedActionOccurrenceIndex, point?: string
): AdviceArgument | undefined {
  let time: AdviceArgument | undefined;
  for (const argument of action.args) {
    if (argument.role !== AdviceArgumentRole.Time) continue;
    // A selected withholding clock occupies a distinct argument. It
    // cannot discharge a weekday, and no second clock is licensed here.
    if (point && isClockTimeArgument(argument) && argument.normalized === point &&
        !argument.quantity && argument.span && (!argument.relation || argument.relation === AdviceRelation.On)) {
      point = undefined;
      continue;
    }
    if (time) return undefined;
    time = argument;
  }
  // The governor may express the day with On or In. Require the same
  // selected weekday, complete span and procedural owner in either case.
  if (!time?.span || time.relation !== AdviceRelation.On && time.relation !== AdviceRelation.In ||
      !constraints?.length) return undefined;
  let start = Infinity, end = -Infinity, nominalStart = Infinity, nominalEnd = -Infinity;
  for (const constraint of constraints) {
    if (!constraint.owner || occurrences.current(constraint.owner) !== action ||
        constraint.selectedScope !== "procedure" || !constraint.value.dayOfWeek?.length) return undefined;
    const phrase = constraint.sourceRange;
    start = Math.min(start, phrase.start);
    end = Math.max(end, phrase.end);
    // The calendar phrase owns its governor; the Action's Time argument
    // can select the nominal inside it. Both come from this same daughter.
    const nominals = constraint.value.sourceRanges;
    if (nominals?.length) {
      for (const range of nominals) {
        if (range.start < phrase.start || range.end > phrase.end) return undefined;
        nominalStart = Math.min(nominalStart, range.start);
        nominalEnd = Math.max(nominalEnd, range.end);
      }
    } else {
      nominalStart = Math.min(nominalStart, phrase.start);
      nominalEnd = Math.max(nominalEnd, phrase.end);
    }
  }
  return time.span.start === start && time.span.end === end ||
    time.span.start === nominalStart && time.span.end === nominalEnd ? time : undefined;
}

export interface SelectedEventChange {
  readonly before: HpsgEventSelection;
  readonly after: HpsgEventSelection;
}

/** The same authored Action may discharge a provisional complement
 * before or after a delimiter attaches. Share only the exact selection:
 * same predecessor, ordered discharged arguments and actual arguments.
 * A binding with Event carriers has its own ownership transitions. */
interface TimeRefinement {
  removed?: readonly AdviceArgument[];
  result: AdviceFrame;
}
const timedRefinements = new WeakMap<AdviceFrame, WeakMap<AdviceArgument, TimeRefinement>>();
function sameArguments(a: readonly AdviceArgument[], b: readonly AdviceArgument[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
export function selectedTimeAction(
  source: AdviceFrame, base: AdviceFrame, next: AdviceFrame, time: AdviceArgument | undefined,
  removed?: readonly AdviceArgument[]
): AdviceFrame {
  if (!time || time.role !== AdviceArgumentRole.Time || selectedActionBinding(base)?.events.length)
    return preserveSelectedActionOrigin(base, next);
  let times = timedRefinements.get(source);
  if (!times) timedRefinements.set(source, times = new WeakMap());
  const known = times.get(time);
  if (known && (known.removed === removed ||
      known.removed && removed && sameArguments(known.removed, removed))) {
    const frame = known.result;
    if (frame.span.start === next.span.start && frame.span.end === next.span.end &&
        frame.relation === next.relation && frame.sourceText === next.sourceText &&
        sameArguments(frame.args, next.args)) return frame;
  }
  const result = preserveSelectedActionOrigin(base, next);
  times.set(time, { removed, result });
  return result;
}

export function selectActionArguments(frame: AdviceFrame, discharged: readonly AdviceArgument[]): AdviceFrame {
  if (!discharged.length) return frame;
  const excluded = new Set(discharged);
  const args = frame.args.filter(argument => !excluded.has(argument));
  if (args.length === frame.args.length) return frame;
  const prior = selectedActionBinding(frame), next = { ...frame, args };
  recordSelectedActionRefinement(frame, next, { events: prior?.events ?? [],
    sourceText: prior?.sourceText, selectedArguments: prior?.selectedArguments,
    dischargedArguments: [...(prior?.dischargedArguments ?? []), ...discharged] });
  return next;
}


/** A selected complement reading belongs to its exact role/source occurrence.
 * Retaining that daughter allows other readings of the same authored head to
 * compose without restoring a provisional lexical relation. */
interface ActionSelectionFact { frame?: AdviceFrame; binding?: BoundAction }

function selectedArgumentFact(context: HpsgUnificationContext | undefined,
  frame: AdviceFrame, selected: AdviceArgument): ActionSelectionFact | undefined {
  if (!context) return undefined;
  const table = refinementIndex(context), prior = selectedActionBinding(frame);
  const key = table.ports.intern([
    { kind: "value", value: "argument-selection" },
    { kind: "nominal", origin: frame }, { kind: "nominal", origin: selected },
    prior ? { kind: "nominal", origin: prior } : { kind: "absent" }
  ]).id;
  return table.argumentSelections[key] ??= {};
}

export function selectActionArgument(frame: AdviceFrame, selected: AdviceArgument,
  context?: HpsgUnificationContext): AdviceFrame {
  if (!selected.span) return frame;
  const fact = selectedArgumentFact(context, frame, selected);
  if (fact?.frame && selectedActionBinding(fact.frame) === fact.binding) return fact.frame;
  const matches = (argument: AdviceArgument) => argument.role === selected.role && argument.span &&
    argument.span.start === selected.span!.start && argument.span.end === selected.span!.end;
  const index = frame.args.findIndex(matches);
  if (index < 0) return frame;
  const prior = selectedActionBinding(frame);
  const argument = frame.args[index];
  const args = frame.args.slice();
  args[index] = selected;
  // A bare selected Time does not inherit a summary already expressed by the
  // other, governed Time daughter. All per-argument and source annotations stay.
  const relation = selected.role === AdviceArgumentRole.Time && !selected.relation &&
    frame.relation && args.some((value, position) => position !== index &&
      value.role === AdviceArgumentRole.Time && value.relation === frame.relation)
    ? undefined : frame.relation;
  if (argument === selected && relation === frame.relation) return frame;
  const next = { ...frame, args, relation };
  recordSelectedActionRefinement(frame, next, { events: prior?.events ?? [],
    sourceText: prior?.sourceText, dischargedArguments: prior?.dischargedArguments,
    selectedArguments: [...(prior?.selectedArguments ?? []).filter(value => !matches(value)), selected] });
  if (fact) { fact.frame = next; fact.binding = selectedActionBinding(next); }
  return next;
}

/** Head selection discharges an adjunct row only for its actual independent
 * owner. Canonical-head wording remains a selected administration adjunct. */
export function composeInstructionManners(
  left: readonly HpsgInstructionManner[] | undefined,
  right: readonly HpsgInstructionManner[] | undefined,
  actions: readonly AdviceFrame[] | undefined, method: HpsgMethodFeature | undefined
): { manners?: readonly HpsgInstructionManner[]; consumed?: ReadonlySet<CanonicalAdditionalInstructionExpr> } {
  if (!left?.length && !right?.length) return {};
  const members = left?.length && right?.length ? [...new Set([...left, ...right])] : left ?? right!;
  if (!actions?.length || !method?.sourceRange) return { manners: members };
  const index = selectedActionOccurrences(actions);
  const heads = method.sourceRanges ?? [method.sourceRange];
  let consumed: Set<CanonicalAdditionalInstructionExpr> | undefined;
  const manners = members.filter(member => {
    const origin = selectedActionOrigin(member.frame), position = index.get(member.frame);
    if (position === undefined || actions[position].args.indexOf(member.argument) < 0 ||
        heads.some(range => origin.span.start <= range.start && range.end <= origin.span.end)) return true;
    (consumed ??= new Set()).add(member.instruction);
    return false;
  });
  return { manners: consumed ? manners.length ? manners : undefined : members, consumed };
}

function supportConditionCoversArguments(
  support: HpsgInstructionSupport, frame: AdviceFrame, start: number, end: number
): boolean {
  return frame.polarity !== "negate" && !frame.modality && frame.args.length > 0 &&
    support.sourceRange.end <= start && frame.span.end <= end && frame.args.every(argument =>
      (argument.role === "object" || argument.role === "theme") && !argument.coding?.code &&
      !argument.conceptId && argument.span && start <= argument.span.start && argument.span.end <= end);
}

function supportCondition(
  support: HpsgInstructionSupport, adjunct: HpsgClinicalAdjunctFeature | undefined, frame: AdviceFrame
): HpsgInstructionSupport {
  if (support.condition || !adjunct?.condition || adjunct.withholding) return support;
  const range = adjunct.localRanges.find(candidate =>
    supportConditionCoversArguments(support, frame, candidate.start, candidate.end));
  return range ? { ...support, condition: { predicate: adjunct.condition, sourceRange: range } } : support;
}

/** A selected typed complement cannot also close over a different action.
 * Its actual support head, or that head's bound administration, owns it. */
export function selectedSupportConditionsCompatible(
  supports: readonly HpsgInstructionSupport[] | undefined,
  conditions: readonly HpsgClosedInstructionCondition[] | undefined
): boolean {
  if (!supports?.length || !conditions?.length) return true;
  for (const support of supports) for (const condition of conditions) {
    const origin = selectedActionOrigin(support.frame);
    // A later condition on another action cannot reopen a completed support
    // complement as an additional action target.
    if (support.condition && support.condition.sourceRange.end <= condition.sourceStart &&
        condition.frames.some(frame => selectedActionOrigin(frame) === origin) &&
        condition.frames.some(frame => selectedActionOrigin(frame) !== origin)) return false;
    if (!condition.clinicalGuard || !condition.clinicalCondition ||
        !supportConditionCoversArguments(support, support.frame, condition.sourceStart, condition.sourceEnd)) continue;
    const administration = support.administration && selectedActionOrigin(support.administration);
    if (!condition.frames.some(frame => {
      const selected = selectedActionOrigin(frame);
      return selected === origin || selected === administration;
    })) return false;
  }
  return true;
}

/** The support head and condition are actual opposite daughters. Their selected
 * complement can refer to the measured administration when its head is present. */
export function composeInstructionSupports(
  left: readonly HpsgInstructionSupport[] | undefined,
  right: readonly HpsgInstructionSupport[] | undefined,
  leftCondition: HpsgClinicalAdjunctFeature | undefined,
  rightCondition: HpsgClinicalAdjunctFeature | undefined,
  actions: AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined
): { supports?: readonly HpsgInstructionSupport[]; actions?: AdviceFrame[] } {
  if (!left?.length && !right?.length) return { actions };
  const index = actions?.length ? selectedActionOccurrences(actions) : undefined;
  const members = new Map<AdviceFrame, HpsgInstructionSupport>();
  for (const [supports, condition] of [[left, rightCondition], [right, leftCondition]] as const)
    for (const support of supports ?? []) {
      const origin = selectedActionOrigin(support.frame), position = index?.get(support.frame);
      const selected = supportCondition(support, condition, position === undefined ? support.frame : actions![position]);
      const previous = members.get(origin);
      if (!previous?.administration && (!previous?.condition || selected.condition)) members.set(origin, selected);
    }
  if (!actions?.length) return { actions, supports: [...members.values()] };
  const binding = dose?.actionBinding;
  const administration = binding && selectedActionOrigin(binding.administration ?? binding.frame);
  const selectedAdministration = administration && index!.has(administration) && method?.sourceRange &&
    administration.span.start <= method.sourceRange.start && method.sourceRange.end <= administration.span.end
    ? administration : undefined;
  let excluded: Set<number> | undefined;
  for (const [origin, support] of members) {
    const position = index!.get(origin);
    if (position === undefined) continue;
    if (support.administration) { (excluded ??= new Set()).add(position); continue; }
    if (!support.condition || !selectedAdministration || origin === selectedAdministration ||
        selectedAdministration.span.end > support.sourceRange.start) continue;
    members.set(origin, { ...support, administration: selectedAdministration });
    (excluded ??= new Set()).add(position);
  }
  return { supports: [...members.values()],
    actions: excluded ? actions.filter((_, position) => !excluded!.has(position)) : actions };
}

/** A relative-interval daughter binds the exact measured head. Its provisional
 * uncoded Activity is replaced by that interval in this head-complement mother. */
export function composeRelativeInterval(
  interval: HpsgDurationComplement | undefined, actions: AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  schedule: HpsgScheduleFeature | undefined
): { interval?: HpsgDurationComplement; actions?: AdviceFrame[] } {
  const binding = dose?.actionBinding;
  if (!interval || !actions?.length || !binding || !method?.sourceRange ||
      !schedule?.relativeAdministrationInterval)
    return { interval, actions };
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  const position = selectedActionOccurrences(actions).get(binding.administration ?? binding.frame);
  if (position === undefined || owner.span.start > method.sourceRange.start ||
      method.sourceRange.end > owner.span.end || interval.sourceRange.end > method.sourceRange.start)
    return { interval, actions };
  const frame = actions[position];
  const discharged = frame.args.filter(argument => argument.role === "activity" &&
    !argument.conceptId && !argument.coding && !argument.codings?.length && !argument.components?.length &&
    !argument.i18n && !argument.quantity && argument.span && argument.relation === interval.relation &&
    interval.sourceRange.start <= argument.span.start && argument.span.end <= interval.sourceRange.end);
  const selected = selectActionArguments(frame, discharged);
  if (selected === frame) return { actions };
  const result = actions.slice(); result[position] = selected;
  return { actions: result };
}

/** The Event and its following reminder are separate original daughters of one
 * measured Action. A provisional lexical Time which borrowed the reminder's
 * final extent cannot supersede either; a registered whole nominal still can. */
export function selectPositionBesideReminder(value: HpsgSynsem, reminder: HpsgSynsem, context: HpsgUnificationContext): HpsgSynsem {
  const slot = reminder.head.schedule, actions = value.valence.instructionActions;
  const gap = slot?.sourceRanges?.[0], row = reminder.valence.instructions?.[0];
  if (slot?.timingReference !== "previous" || !gap || slot.sourceRanges?.length !== 1 ||
      reminder.valence.instructions?.length !== 1 || !row?.coding || !context.sourceText ||
      row.text !== context.sourceText(gap.start, gap.end) || actions?.length !== 1) return value;
  const action = actions[0], binding = value.head.dose?.actionBinding;
  if (action.polarity || action.modality || !binding || binding.preparation || !value.head.method ||
      !selectedActionOwnsMethod(action, value.head.method) || !selectedActionDescendsFrom(action, binding.administration ?? binding.frame)) return value;
  for (const event of value.cont.eventSelections ?? []) {
    const timing = event.timing, typed = timing?.arguments[0];
    if (event.kind !== "complement" || event.representation !== "schedule" || !event.owner ||
        !selectedActionDescendsFrom(action, event.owner) || event.daughters.length !== 1 ||
        !typed?.span || timing?.arguments.length !== 1 || typed.role !== AdviceArgumentRole.Time || !typed.normalized ||
        typed.span.end !== event.source.end || event.source.end > gap.start ||
        context.sourceText(event.source.end, gap.start).trim() ||
        !value.head.schedule?.when || !equalStructuredValues(value.head.schedule.when, timing.schedule.when)) continue;
    for (let i = 0; i < action.args.length; i++) {
      const provisional = action.args[i];
      if (provisional.role !== typed.role || provisional.normalized !== typed.normalized ||
          provisional.relation !== typed.relation || provisional.span?.start !== typed.span.start ||
          provisional.span.end !== gap.end || provisional.text !== context.sourceText(typed.span.start, gap.end) ||
          Object.keys(provisional).some(k => k !== "role" && k !== "text" && k !== "span" && k !== "relation" && k !== "normalized")) continue;
      const args = action.args.slice(); args[i] = typed;
      const frame = refineSelectedAction(context, action, { args });
      return publishSelectedActionOccurrences(value, value.head.method, [frame]);
    }
  }
  return value;
}

/** Called only by the selected repeated-event refinement construction. */
export function selectRefiningActionTime(
  actions: AdviceFrame[], frame: AdviceFrame, events: readonly HpsgEventSelection[]
): AdviceFrame[] {
  const discharged = frame.args.filter(argument => argument.role === "time" && argument.span &&
    events.some(event => event.source.start <= argument.span!.start && argument.span!.end <= event.source.end));
  const selected = selectActionArguments(frame, discharged);
  if (selected === frame) return actions;
  const position = selectedActionOccurrences(actions).get(frame);
  if (position === undefined) return actions;
  const result = actions.slice(); result[position] = selected; return result;
}

/** A local preparation result does not itself administer or measure
 * the product. The next actual treatment still selects the recipient. */
export function selectedResultativePreparation(action: AdviceFrame): boolean {
  return action.predicate.semanticClass === "apply" && action.force === AdviceForce.Sequence &&
    action.polarity !== AdvicePolarity.Negate && !action.modality && !!action.args.length &&
    action.args.every(argument => argument.role === AdviceArgumentRole.Result && !argument.quantity);
}

/** The intervening unmeasured process retains its own anatomical argument.
 * Borrowing the preparation Amount requires a separate treatment target. */
export function selectedReciprocalPreparation(
  action: AdviceFrame, use: AdviceFrame | undefined, locus: HpsgSiteFeature | undefined, localDose?: HpsgDoseFeature
): boolean {
  if (!use || !locus || locus.actionOwner !== use || action.args.length !== 2 ||
      action.span.end > use.span.start || action.relation || action.predicate.semanticClass !== "apply" ||
      action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate || action.modality)
    return false;
  const [site, manner] = action.args;
  if (site.role !== AdviceArgumentRole.Site || site.relation || !site.coding?.code ||
      site.quantity || manner.quantity || !isReciprocalManner(manner)) return false;
  // The selected application itself can establish a treatment target
  // at a coded anatomy. Require both the locative argument and its Site
  // projection to select the same nominal. A bare location cannot do so.
  const recipient = use.args.find(argument => argument.role === AdviceArgumentRole.Site);
  if (!locus.treatmentLocus && (!recipient?.span || !recipient.coding?.code || !locus.range ||
      !locus.locativeGovernor || recipient.relation !== locus.locativeGovernor ||
      recipient.span.start > locus.range.start || recipient.span.end !== locus.range.end ||
      locus.coding?.code !== recipient.coding.code || locus.locationOnly || locus.lookupRequest?.isProbe ||
      codingSystemWithSnomedDefault(locus.coding) !== codingSystemWithSnomedDefault(recipient.coding) ||
      locus.attachmentClass !== "administration" || locus.coordination || locus.spatialRelation ||
      locus.restrictions?.length || use.polarity || use.modality || use.force !== AdviceForce.Sequence)) return false;
  // A separately measured application keeps its own Amount even at the same site.
  if (localDose && !localDose.defaulted && !localDose.unresolvedAmount &&
      use.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)) return true;
  if (!recipient || locus.coordination || site.conceptId && site.conceptId === recipient.conceptId) return false;
  // A bare anaphoric locus has neither an anatomical Coding nor a lexical
  // route of its own. A treatment qualifier can supply the latter.
  const target = locus.coding ?? recipient.coding;
  return target?.code ? target.code !== site.coding.code ||
    codingSystemWithSnomedDefault(target) !== codingSystemWithSnomedDefault(site.coding) : Boolean(locus.routeHint);
}

/** A plain indication can follow a complete Site or close a provisional
 * untyped extent. A coded whole cannot discharge an internal suffix. */
export function selectedApplicationNeed(patient: AdviceFrame,
  site: HpsgSynsem["valence"]["site"], prn: HpsgSynsem["valence"]["prn"]): AdviceArgument | undefined {
  if (site?.spatialRelation || prn?.reasonText || prn?.lookupRequest || prn?.lookupRequests?.length || prn?.reasons?.length) return;
  return selectedApplicationManner(patient, site, prn);
}

function selectedApplicationManner(patient: AdviceFrame,
  site: HpsgSynsem["valence"]["site"], prn: HpsgSynsem["valence"]["prn"],
  after = site?.range?.end): AdviceArgument | undefined {
  const range = site?.range, source = prn?.sourceRange;
  const need = prn?.instructionArguments?.length === 1 && prn.instructionArguments[0];
  const arg = patient.args[0];
  if (!prn?.enabled || !source || prn.conditional || prn.triggerPhase || !need ||
      need.role !== AdviceArgumentRole.Manner || need.span?.start !== source.start || need.span.end !== source.end ||
      !site || !range || site.actionOwner && site.actionOwner !== patient || site.coordination ||
      site.restrictions?.length || site.locationOnly || patient.polarity || patient.modality ||
      patient.force !== AdviceForce.Sequence ||
      patient.args.length !== 1 || arg.role !== AdviceArgumentRole.Site || !arg.span ||
      arg.span.start > range.start || arg.span.end !== patient.span.end) return;
  if (arg.span.end === range.end && range.end <= source.start) return arg;
  if (arg.span.end !== source.end || arg.authoredPhrase || arg.sourceId || arg.sourceExtensions?.length ||
      hasAdviceArgumentFacts({ ...arg, relation: undefined }) || after === undefined ||
      after < range.end || after > source.start || arg.text.length !== arg.span.end - arg.span.start ||
      arg.text.slice(after - arg.span.start, source.start - arg.span.start).trim() ||
      arg.text.slice(source.start - arg.span.start) !== need.text) return;
  return arg;
}

/** A complete anatomical nominal can select a coded spatial complement.
 * The outer relation belongs to the actual Action, the inner relation
 * to the lexical Site. Keep both extents and both distinct targets. */
export function selectedSpatialApplication(site: HpsgSynsem["valence"]["site"], arg: AdviceArgument): boolean {
  const inner = site?.spatialRelation, range = site?.range, nominal = site?.nominalRange;
  const head = site?.lookupRequest?.range, owner = site?.actionOwner;
  if (!inner?.sourceText || !inner.relationCoding?.code || !inner.targetCoding?.code ||
      !head || !range || !nominal || !site?.coding?.code || !owner ||
      !arg.relation || arg.relation !== owner.relation || site.locativeGovernor && site.locativeGovernor !== arg.relation ||
      arg.role !== AdviceArgumentRole.Site || hasAdviceArgumentFacts({ ...arg, relation: undefined }) ||
      owner.args.length !== 1 || owner.args[0] !== arg ||
      arg.span?.start !== nominal.start || arg.span.end < nominal.end || nominal.end !== range.end ||
      range.start !== head.start || head.end <= range.start || head.start < nominal.start ||
      site.lookupRequest?.spatialRelation !== inner) return false;
  const offset = range.end - nominal.start - inner.sourceText.length;
  return offset > head.end - nominal.start &&
    !arg.text.slice(head.end - nominal.start, offset).trim() &&
    arg.text.slice(offset, range.end - nominal.start) === inner.sourceText;
}

/** Deliberately uncoded registered anatomy has the same topical Site
 * port as its coded sibling. A speculative raw-text look-up does not. */
export function declaredApplicationSite(site: HpsgSiteFeature, siteMap?: ParseOptions["siteCodeMap"]): boolean {
  if (site.treatmentLocus || site.coding?.code) return true;
  const lookup = site.lookupRequest;
  if (!lookup?.canonical || lookup.isProbe || site.routeHint !== RouteCode["Topical route"]) return false;
  const registered = resolveBodySiteAnatomyDefinition(lookup.canonical, siteMap);
  return !!registered && !registered.coding?.code && registered.routeHint === site.routeHint;
}

/** An adjacent, complete anatomical daughter can finish an already
 * positioned application. It contributes the actual Site, not a new dose
 * or an argument of the selected Time. */
export function selectPostposedApplicationSite(left: HpsgConditionInput, right: HpsgConditionInput,
  value: HpsgSynsem, sourceText: HpsgUnificationContext["sourceText"], siteMap?: ParseOptions["siteCodeMap"]): HpsgSynsem {
  const method = left.synsem.head.method, original = left.synsem.valence.instructionActions?.[0];
  const schedule = left.synsem.head.schedule, site = right.synsem.valence.site;
  const selected = value.valence.site, owner = value.valence.instructionActions?.[0];
  if (!sourceText || !method?.applicationVerb || !schedule || !original || !owner || !selected ||
      method.headClass !== "administration" || value.head.method !== method ||
      left.synsem.valence.site || left.synsem.valence.instructionActions?.length !== 1 ||
      left.synsem.cont.guard || left.synsem.cont.condition || left.synsem.cont.utterance || left.synsem.valence.prn ||
      left.synsem.cont.coordinationMarker || left.synsem.cont.instructionRelationMarkers?.length ||
      left.synsem.valence.instructionConditionAntecedents?.length ||
      value.valence.instructionActions?.length !== 1 || original.polarity || original.modality ||
      original.force !== AdviceForce.Sequence || !selectedActionOwnsMethod(original, method) ||
      !selectedActionDescendsFrom(owner, original) || selected.actionOwner ||
      right.synsem.head.dose || right.synsem.head.method || right.synsem.head.schedule ||
      !site?.range || !site.locativeGovernor && !site.treatmentLocus || !declaredApplicationSite(site, siteMap) ||
      site.destination || site.locationOnly || site.coordination || site.spatialRelation || site.restrictions?.length ||
      site.actionOwner || site.administrationOwner || site.lookupRequest?.isProbe ||
      !(original.args.every(argument => argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Time))) return value;
  const before = conditionInputToken(left.tokens, left.tokens.length - 1)!;
  const first = conditionInputToken(right.tokens, 0)!, last = conditionInputToken(right.tokens, right.tokens.length - 1)!;
  const nominal = site.nominalRange ?? site.range;
  if (left.span.end !== right.span.start || nominal.start < first.sourceStart || nominal.end !== last.sourceEnd ||
      !schedule.sourceRanges?.some(range => range.end === before.sourceEnd) ||
      !equalStructuredValues(selected.range, site.range) ||
      !equalStructuredValues(selected.coding, site.coding) || right.synsem.valence.instructionActions?.length ||
      original.span.end > nominal.end || owner.args.some(argument =>
        !argument.span || argument.span.end > first.sourceStart)) return value;
  const argument: AdviceArgument = { role: AdviceArgumentRole.Site, text: sourceText(nominal.start, nominal.end),
    normalized: site.text, span: nominal, relation: site.locativeGovernor,
    coding: site.coding, codings: site.coding ? [site.coding] : undefined, i18n: site.i18n };
  const frame = selectLocalActionAdjuncts(owner, [argument], nominal.end, sourceText, undefined);
  return publishSelectedAdministrationAction({ ...value, valence: { ...value.valence,
    site: { ...selected, actionOwner: frame, attachmentClass: "administration" } } }, method, frame, [frame]);
}

/** A provisional Site may include the following modifier. Only a complete
 * selected daughter of the same application can discharge that suffix.
 * Keep the original Action source and publish its exact selected occurrence. */
export function selectPreparedApplicationSite(s: HpsgSynsem, tokens?: HpsgSign["tokens"]): HpsgSynsem {
  const binding = s.head.dose?.actionBinding, patient = binding?.administration;
  const { site, prn, temporal, instructionActions: actions } = s.valence;
  if (!binding?.preparation || !patient || !site?.range || site.actionOwner !== patient || !site.coding?.code ||
      site.coordination || site.restrictions?.length || site.locationOnly || site.destination ||
      site.attachmentClass !== "administration" || !s.head.method?.applicationVerb ||
      !selectedActionOwnsMethod(patient, s.head.method) || patient.force !== AdviceForce.Sequence ||
      patient.polarity || patient.modality || patient.args.length !== 1 || !actions ||
      actions[actions.length - 1] !== patient || actions.indexOf(binding.frame) < 0 ||
      binding.frame.args.indexOf(binding.argument) < 0) return s;
  const arg = patient.args[0], span = arg.span, end = site.range.end;
  if (!span || arg.role !== AdviceArgumentRole.Site ||
      (site.spatialRelation ? !selectedSpatialApplication(site, arg) :
        !site.locativeGovernor || arg.relation !== site.locativeGovernor) ||
      span.start > site.range.start || span.end <= end || span.end !== patient.span.end || arg.authoredPhrase ||
      arg.sourceId || arg.sourceExtensions?.length || arg.text.length !== span.end - span.start ||
      hasAdviceArgumentFacts({ ...arg, relation: undefined })) return s;
  if (!selectedApplicationManner(patient, site, prn)) {
    const clocks = temporal?.clocks, clock = clocks?.[0];
    if (!tokens || !clock || clocks?.length !== 1 || clock.selectedScope !== "administration" ||
        clock.owner && clock.owner !== patient || clock.sourceRange.start < end ||
        clock.sourceRange.end > span.end || !s.head.schedule?.timeOfDay?.length) return s;
    // A selected clock can be bare or introduced by its lexical governor.
    let until = end;
    for (const token of tokens) {
      if (token.sourceEnd <= end) continue;
      if (token.sourceStart >= clock.sourceRange.start) break;
      if (until !== end || token.sourceStart < end || token.sourceEnd > clock.sourceRange.start ||
          !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(token))) return s;
      until = token.sourceEnd;
    }
    if (arg.text.slice(until - span.start, clock.sourceRange.start - span.start).trim()) return s;
    until = clock.sourceRange.end;
    for (const constraint of temporal?.constraints ?? []) {
      const range = constraint.sourceRange;
      if (range.end <= end || range.start >= span.end) continue;
      if (range.start < until || range.end > span.end || constraint.selectedScope === "procedure" ||
          constraint.owner && constraint.owner !== patient ||
          arg.text.slice(until - span.start, range.start - span.start).trim()) return s;
      until = range.end;
    }
    for (const duration of temporal?.durations ?? []) {
      const range = duration.sourceRange;
      if (range.end <= end || range.start >= span.end) continue;
      if (duration.kind !== "duration" || duration.pairedRange || duration.phaseOrigin || duration.followsCourse ||
          range.start < until || range.end > span.end || s.head.schedule.duration === undefined ||
          !s.head.schedule.sourceRanges?.some(r => r.start === range.start && r.end === range.end) ||
          arg.text.slice(until - span.start, range.start - span.start).trim()) return s;
      until = range.end;
    }
    if (until !== span.end && !selectedApplicationManner(patient, site, prn, until)) return s;
  }
  const text = arg.text.slice(0, end - span.start);
  const target = { ...arg, text, normalized: text.toLowerCase(), span: { start: span.start, end } };
  const selected = actions.slice();
  selected[selected.length - 1] = preserveSelectedActionOrigin(patient, { ...patient, args: [target] });
  return publishSelectedActionOccurrences(s, s.head.method, selected);
}

function localApplicationNeed(s: HpsgSynsem, patient: AdviceFrame) {
  if (s.cont.guard || s.valence.instructionCondition || s.valence.instructionReferences?.length ||
      s.head.schedule && !s.head.schedule.sourceRanges?.every(range => range.end <= patient.span.start)) return;
  return selectedApplicationNeed(patient, s.valence.site, s.valence.prn);
}

/** The original Event can realize several Time arguments of one Method.
 * Its own ordered daughters, not the number of event envelopes, identify
 * what was selected. A disjunction is not a standing list of all positions. */
export function conjunctiveSupportArguments(owner: AdviceFrame, event: HpsgEventSelection | undefined, first = 0): boolean {
  const terms = event?.timing?.arguments;
  if (!event || event.kind !== "coordination" || event.coordination !== "conjunction" ||
      event.representation !== "schedule" || event.condition || event.initialActivity ||
      event.owner && selectedActionOrigin(event.owner) !== selectedActionOrigin(owner) ||
      event.administration && (!event.owner || event.administration.head.start !== owner.span.start ||
        event.administration.head.end !== owner.span.end || !!event.administration.refines) ||
      !terms || terms.length < 2 || terms.length !== owner.args.length - first ||
      event.daughters.length !== terms.length || event.source.end !== owner.span.end) return false;
  for (let i = 0; i < terms.length; i++) {
    const expected = owner.args[first + i], actual = terms[i];
    if (expected.role !== AdviceArgumentRole.Time || actual.role !== expected.role || !expected.span || !actual.span ||
        expected.span.start !== actual.span.start || expected.span.end !== actual.span.end || expected.quantity || actual.quantity ||
        expected.relation !== actual.relation || !actual.normalized || actual.normalized !== (argumentEventTiming(expected) ?? expected.normalized) ||
        expected.coding && !equalStructuredValues(actual.coding, expected.coding)) return false;
  }
  return true;
}

/** A transfer may have closed on its actual application before the
 * support head arrives. A local Activity qualifies that application
 * without setting an independent cadence. Preserve competing times,
 * explicit alternatives and any second administration. */
export function boundApplicationSupport(a: HpsgSynsem, b: HpsgSynsem): boolean {
  const binding = a.head.dose?.actionBinding, patient = binding?.administration;
  if (binding?.preparation !== "amount" || !patient || patient !== a.valence.site?.actionOwner ||
      !a.head.method?.applicationVerb || !b.head.method?.supportVerb || !b.head.schedule ||
      b.head.dose || b.valence.site || a.valence.instructionSupports?.length ||
      a.head.dose?.attachmentClass !== "administration" || a.cont.condition || b.cont.condition ||
      a.cont.clinicalAdjunct || b.cont.clinicalAdjunct && !b.cont.clinicalAdjunct.programBoundary ||
      b.valence.prn || a.valence.prn && !localApplicationNeed(a, patient)) return false;
  const schedule = a.head.schedule;
  if (schedule) {
    if (!schedule.activityTiming?.length) return false;
    for (const key in schedule)
      if (key !== "activityTiming" && key !== "sourceRanges" && key !== "attachmentClass") return false;
  }
  return true;
}

/** Both Method sources govern Events. The support selecting this
 * application cannot also emit a separate instruction. */
export function applicationSupportDaughters(left: HpsgSynsem, right: HpsgSynsem,
  application: AdviceFrame, use: AdviceFrame): { left: HpsgSynsem; right: HpsgSynsem } {
  const selected = left.head.method!, sourceRange = right.head.method!.sourceRange!;
  return {
    left: { ...left, head: { ...left.head, method: { ...selected, sourceRanges: [selected.sourceRange!, sourceRange] } } },
    right: { ...right, valence: { ...right.valence, instructionSupports: [
      { frame: use, sourceRange, administration: application }
    ] } }
  };
}

/** A disjunction internal to the actual day operands cannot also
 * coordinate their governor with the following consumption head. */
export function preparationDayChoice(s: HpsgSynsem) {
  const marker = s.cont.coordinationMarker;
  if (marker?.coordination !== "disjunction" || marker.implicit || !marker.sourceRange) return;
  const binding = s.head.dose?.actionBinding, days = s.valence.temporal?.constraints;
  const week = s.head.schedule?.dayOfWeek, link = marker.sourceRange;
  if (!binding?.preparation || binding.administration || binding.frame.polarity ||
      binding.frame.modality || !days?.length || !week?.length) return;
  // A single OR joins two calendar constituents. Each operand can
  // contribute several days, including a range or a conjunction.
  let split = 0, end = binding.frame.span.end;
  for (const day of days) {
    if (day.owner || day.selectedScope || !day.value.dayOfWeek?.length ||
        day.sourceRange.start < end || !day.value.dayOfWeek.every(value => week.indexOf(value) >= 0)) return;
    end = day.sourceRange.end;
    if (end <= link.start) split++;
    else if (day.sourceRange.start < link.end) return;
  }
  if (!split || split === days.length ||
      !week.every(value => days.some(day => day.value.dayOfWeek!.indexOf(value) >= 0))) return;
  return { link, days, split };
}

/** The recurrence of a measured vehicle can follow its completed Action,
 * before the first daughter of its own weekday choice. It is not a
 * recurrence on a following independently measured medicine. */
export function selectedVehicleCalendarCadence(s: HpsgSynsem, choice = preparationDayChoice(s)) {
  const binding = s.head.dose?.actionBinding, span = binding?.argument.span;
  const ranges = s.valence.temporal?.recurrenceRanges, range = ranges?.length === 1 && ranges[0];
  if (choice && binding && span && range && binding.frame.span.end <= range.start &&
      range.end <= choice.days[0].sourceRange.start && selectedPreparationVehicle(binding.frame, span.end))
    return range;
}

interface PreparationExtent {
  ownsAmount: boolean;
  unconditionalEnd: number;
  plainConsumerEnd: number;
}

const preparationExtents = new WeakMap<readonly AdviceFrame[], WeakMap<AdviceFrame, PreparationExtent>>();

/** Index necessary interval obligations of one actual prepared Amount. A
 * pair-dependent local or reciprocal role remains available where declared.
 * This describes the existing selection rule, not a new grammar fast path. */
function preparationExtent(actions: readonly AdviceFrame[], preparation: AdviceFrame): PreparationExtent {
  let byPreparation = preparationExtents.get(actions);
  if (!byPreparation) preparationExtents.set(actions, byPreparation = new WeakMap());
  const prior = byPreparation.get(preparation);
  if (prior) return prior;
  const result = { ownsAmount: false, unconditionalEnd: Infinity, plainConsumerEnd: Infinity };
  for (const action of actions) {
    const origin = selectedActionOrigin(action);
    if (origin === preparation) { result.ownsAmount = true; continue; }
    if (preparation.span.end > origin.span.start) continue;
    if (action.polarity === AdvicePolarity.Negate || action.modality || action.args.some(argument => argument.quantity &&
        (argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Theme ||
         argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Substance ||
         argument.role === AdviceArgumentRole.Material))) {
      if (origin.span.start < result.unconditionalEnd) result.unconditionalEnd = origin.span.start;
    }
    // Apply remains a possible resultative/reciprocal operand until the
    // actual target and the method are known. A plain consumer offers no
    // support head or treated-locus alias for another intervening class.
    if (action.predicate.semanticClass !== "prepare" && action.predicate.semanticClass !== "apply" &&
        origin.span.start < result.plainConsumerEnd) result.plainConsumerEnd = origin.span.start;
  }
  byPreparation.set(preparation, result);
  return result;
}

/** A fully located Method may not use this prepared Amount when an
 * intervening selected operand excludes its consumption. This rejects the
 * singular Method–Amount reading, not independent utterance members.
 * An open participant, local procedural Amount, opaque/condition scope,
 * reference or a same-source time selector does not certify that conflict. */
export function closedPreparationConsumerConflict(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const dose = left.head.dose, binding = dose?.actionBinding, method = right.head.method;
  const actions = left.valence.instructionActions, site = right.valence.site, owner = site?.actionOwner;
  const requested = site?.lookupRequest;
  if (!binding?.preparation || binding.administration || dose!.attachmentClass === "procedure" ||
      left.head.method || right.head.dose || !method?.sourceRange || method.supportVerb ||
      method.procedureHead || method.headClass !== "administration" || method.doseReference ||
      !owner || !site?.range ||
      site.treatmentLocus && site.administrationOwner && site.administrationOwner !== owner ||
      !site.coding?.code && (!requested?.range || requested.isProbe || requested.range.start !== site.range.start ||
        requested.range.end !== site.range.end || requested.text !== site.text) ||
      !actions?.length || (right.valence.instructionActions?.indexOf(owner) ?? -1) < 0 || !selectedActionOwnsMethod(owner, method) ||
      owner.force !== AdviceForce.Sequence || owner.modality || owner.polarity ||
      left.valence.instructionReferences?.length || right.valence.instructionReferences?.length ||
      left.valence.opaqueInstruction || right.valence.opaqueInstruction ||
      left.valence.instructionCondition || right.valence.instructionCondition ||
      left.cont.scopedAdministrations?.length || right.cont.scopedAdministrations?.length ||
      left.nonlocal?.scopeRequirements?.length || right.nonlocal?.scopeRequirements?.length) return false;
  const source = selectedActionOrigin(owner);
  const preparation = selectedActionOrigin(binding.frame);
  if (preparation.span.end > source.span.start || !owner.args.some(argument =>
    argument.role === AdviceArgumentRole.Site && argument.span &&
    argument.span.start <= site.range!.start && argument.span.end === site.range!.end &&
    (site.coding?.code
      ? argument.coding?.code === site.coding.code && argument.coding?.system === site.coding.system
      : !argument.coding && !argument.codings?.length && !argument.administrationSiteReference &&
        Boolean(argument.conceptId && (argument.conceptId === requested?.canonical ||
          argument.normalized === requested?.normalized))))) return false;
  const extent = preparationExtent(actions, preparation);
  const excluded = extent.ownsAmount && (extent.unconditionalEnd < owner.span.start || extent.plainConsumerEnd < owner.span.start);
  return excluded;
}

/** A named Event can time a registered material reference without
 * introducing any periodicity. Its binding still has to select
 * the matching measured preparation and the same lexical Object. */
export function selectedIngestionTime(event: HpsgEventSelection): boolean {
  return !!event.timing && (event.daughters.some(d => d.recurring && d.nominal.kind === "event") ||
    !!(event.timing.schedule.when?.length || event.timing.schedule.eventAlternatives?.length) &&
    event.daughters.length > 0 && event.daughters.every(d => d.nominal.kind === "event" &&
      !!d.nominal.event && !d.quantity && !d.unresolved));
}

/** A selected Object can close the consuming Method without an
 * Event. A separate course bound must remain on the same Action. */
export function directIngestionObject(type: HpsgSign["type"], sourceEnd: number,
  schedule: HpsgScheduleFeature | undefined, action: AdviceFrame) {
  const [object, duration] = action.args;
  if (type !== "head-complement-phrase" || action.predicate.semanticClass !== "ingest" ||
      action.args.length > 2 || object?.role !== AdviceArgumentRole.Object || !object.span ||
      object.span.end !== sourceEnd || schedule) return false;
  return duration ? duration.role === AdviceArgumentRole.Duration && duration.relation === AdviceRelation.For &&
    !!duration.quantity && duration.span?.end === action.span.end && duration.span.start > object.span.end
    : action.span.end === object.span.end;
}

/** Resolve only the already selected anatomical Destination. Its own
 * code and the registered route must agree before transferring a measure. */
function anatomicalDestinationRoute(destination: AdviceArgument, siteMap?: ParseOptions["siteCodeMap"]) {
  if (!destination.conceptId) return;
  const anatomy = resolveBodySiteAnatomyDefinition(destination.conceptId, siteMap);
  if (!anatomy || (destination.coding?.code || anatomy.coding?.code) &&
      !codingEquivalent(destination.coding, anatomy.coding)) return;
  return routeHintFromAnatomy(anatomy, destination.conceptId);
}

/** The preparation/use mother selects its actual consumable nominal and
 * adjacent consuming head. Unknown gaps and another measured administration
 * cannot supply this complement. */
export interface PreparationUseBoundary {
  readonly adjacent: boolean;
  readonly complete: boolean;
  readonly leftSourceEnd: number;
  readonly rightSourceStart: number;
  readonly rightSourceEnd: number;
  readonly rightType: HpsgSign["type"];
}

/** The product and its final preparation material must be distinct
 * selected constituents even when the material itself is not measured. */
export function hasSeparatePreparationMaterial(owner: AdviceFrame, amount: AdviceArgument): boolean {
  const span = amount.span;
  return !!span && owner.args.some(a => a !== amount && a.span && a.span.start >= span.end &&
    a.span.end === owner.span.end && a.relation && selectedMaterialNominal(a));
}

/** An elapsed Wait with only its own original Duration cannot consume a
 * medication or change the identity of a prepared product. */
export function elapsedPreparationPause(frame: AdviceFrame): boolean {
  const arg = frame.args[0];
  return frame.predicate.semanticClass === "wait" && frame.force === AdviceForce.Sequence &&
    !frame.polarity && !frame.modality && frame.args.length === 1 && arg.role === AdviceArgumentRole.Duration &&
    !!arg.quantity && !!arg.span && arg.span.end === frame.span.end &&
    selectedActionOrigin(frame).args.indexOf(arg) >= 0;
}

export function preparationUseDaughters(
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem, boundary: PreparationUseBoundary, nativeExtent = false,
  siteMap?: ParseOptions["siteCodeMap"]
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const dose = leftSynsem.head.dose, binding = dose?.actionBinding;
  const method = rightSynsem.head.method;
  if (!dose || !binding?.preparation || binding.administration && !boundApplicationSupport(leftSynsem, rightSynsem) ||
      !boundary.adjacent || !boundary.complete) return undefined;
  const preparationActions = leftSynsem.valence.instructionActions;
  const preparationOwner = preparationActions && selectedActionOccurrences(preparationActions).current(binding.frame);
  if (!preparationOwner || preparationOwner.args.indexOf(binding.argument) < 0 &&
      !dischargedActionArgument(preparationOwner, binding.argument)) return undefined;
  // The original lexical extent locates the connector; only the already
  // selected preparation occurrence can give its Amount to a consuming head.
  const preparation = selectedActionOrigin(preparationOwner);
  const useActions = rightSynsem.valence.instructionActions;
  const use = method?.sourceRange && useActions && selectedMethodOccurrence(useActions, method);
  const preparedIngestion = !binding.administration && method?.headClass === "administration" &&
    !method.applicationVerb && !method.supportVerb && !method.doseReference && !rightSynsem.head.dose &&
    use?.predicate.semanticClass === "ingest" && use.force === AdviceForce.Sequence &&
    !use.modality && !use.polarity && !use.args.length && hasSeparatePreparationMaterial(preparation, binding.argument);
  if (nativeExtent && !binding.administration && preparationActions) {
    const extent = preparationExtent(preparationActions, preparation);
    const locus = rightSynsem.valence.site;
    const end = use?.span.start ?? Infinity;
    const dynamicLocal = method?.supportVerb || method?.applicationVerb && locus?.treatmentLocus &&
      locus.administrationOwner === use && locus.actionOwner?.force === AdviceForce.Sequence;
    if (!extent.ownsAmount || extent.unconditionalEnd < end || !dynamicLocal && !preparedIngestion && extent.plainConsumerEnd < end)
      return undefined;
  }
  // The direct object of a consuming head may refer to this prepared
  // material. Only the selected measured preparation supplies a referent.
  const locus = rightSynsem.valence.site;
  const applicationReference = method?.applicationVerb && method.headClass === "administration" && use &&
    !method.productFormKey && !method.doseReference && binding.preparation === "amount" &&
    locus?.range && locus.actionOwner === use && !locus.coordination && !locus.administrationTargetCount &&
    !locus.locationOnly && !locus.spatialRelation && !locus.restrictions?.length &&
    use.args.some(a => a.role === AdviceArgumentRole.Site && a.span && a.relation &&
      a.span.start <= locus.range!.start && a.span.end === locus.range!.end);
  const reference = (applicationReference || use?.predicate.semanticClass === "ingest") && use && !use.modality && !use.polarity &&
    !binding.frame.polarity && !binding.frame.modality && binding.frame.force === AdviceForce.Sequence &&
    use.force === AdviceForce.Sequence && !rightSynsem.head.dose && (applicationReference ||
    directIngestionObject(boundary.rightType, boundary.rightSourceEnd, rightSynsem.head.schedule, use) &&
      (leftSynsem.cont.instructionRelationMarkers?.some(m => m.kind === AdviceRelation.Then && !m.implicit) ||
       leftSynsem.cont.coordinationMarker?.coordination === "conjunction" && !leftSynsem.cont.coordinationMarker.implicit) ||
    rightSynsem.cont.eventSelections?.some(event => event.owner &&
      selectedActionDescendsFrom(use, event.owner) && selectedIngestionTime(event))) &&
    use.args.find(arg =>
      arg.span && arg.span.end <= boundary.rightSourceEnd &&
      registeredMedicationMaterialReference(arg));
  // A provisional Place is not evidence that this undosed application
  // consumes the prepared medicine. For an anatomical Destination the
  // selected recipient cannot contradict the original licensed route.
  if (binding.preparation === "amount" && !binding.administration && !reference && method?.applicationVerb &&
      !rightSynsem.head.dose) {
    for (const destination of preparation.args) {
      const source = selectedDestinationSource(destination);
      if (!source) continue;
      // A real vessel or mixing medium licenses the prepared material, not
      // a conflicting provider Time, Manner, or other non-location nominal.
      if (source === AdviceArgumentRole.Container || selectedMaterialNominal(destination)) continue;
      if (source !== AdviceArgumentRole.Destination && source !== AdviceArgumentRole.Site) return;
      const from = destination.coding?.code && anatomicalDestinationRoute(destination, siteMap);
      if (!from) continue;
      // A Method prefix can already own the original positive Apply and
      // its Site before a separate locative sign is attached. A conflicting
      // registered recipient on that very Action still disproves transfer.
      let to = locus && use && locus.actionOwner && selectedActionOrigin(locus.actionOwner) === selectedActionOrigin(use)
        ? locus.routeHint : undefined;
      if (!to && use) for (const arg of use.args) {
        if (arg.role !== AdviceArgumentRole.Site || !arg.conceptId) continue;
        const selected = resolveBodySiteAnatomyDefinition(arg.conceptId, siteMap);
        if (selected && (!arg.coding?.code && !selected.coding?.code || codingEquivalent(arg.coding, selected.coding))) {
          to = routeHintFromAnatomy(selected, arg.conceptId);
          if (to && to !== from) return;
        }
      }
      if (to && to !== from) return;
    }
  }
  if (method?.headClass === "procedure" && !reference) return undefined;
  // The selected application can share its actual treatment locus with
  // an intervening preparatory Action. Only that bound head is transparent
  // to the Amount. An unrelated procedure still needs its own license.
  const local = method?.applicationVerb && use && locus?.treatmentLocus &&
    locus.administrationOwner === use && locus.actionOwner?.force === AdviceForce.Sequence
    ? locus.actionOwner : undefined;
  // A generic support Method can supply Time to the actual application.
  // The measured preparation, located application and temporal arguments
  // must all be selected by these two daughters. Keep the specific head.
  const patient = leftSynsem.valence.site?.actionOwner, located = leftSynsem.head.method;
  let application: AdviceFrame | undefined;
  const prn = leftSynsem.valence.prn;
  const need = prn && patient && localApplicationNeed(leftSynsem, patient);
  if (patient && located?.applicationVerb && method?.supportVerb && use &&
      binding.preparation === "amount" && (binding.administration || dose.attachmentClass === "procedure") &&
      !rightSynsem.head.dose && !locus && !method.productFormKey && !method.doseReference &&
      !method.actionOwner && !method.sourceRanges && !rightSynsem.valence.instructionSupports?.length &&
      (!prn || need) && !rightSynsem.valence.prn && !leftSynsem.cont.guard && !rightSynsem.cont.guard &&
      patient.force === AdviceForce.Sequence && !patient.modality && !patient.polarity &&
      use.force === AdviceForce.Sequence && preparation.span.end <= patient.span.start &&
      patient.span.end <= use.span.start && selectedActionOwnsMethod(patient, located) &&
      preparation.args.some(arg => arg.role === AdviceArgumentRole.Destination && arg.span) &&
      patient.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span)) {
    const events = rightSynsem.cont.eventSelections;
    let complete = events?.length === 1 && events[0].owner === use && conjunctiveSupportArguments(use, events[0]);
    if (!complete && use.args.length && events?.length === use.args.length) {
      complete = true;
      for (let i = 0; i < events.length; i++) {
        const arg = use.args[i], event = events[i];
        if (arg.role !== AdviceArgumentRole.Time || !arg.span || event.owner !== use ||
            event.representation !== "schedule" || event.source.start > arg.span.start ||
            event.source.end !== arg.span.end) { complete = false; break; }
      }
    }
    if (complete) application = patient;
  }
  // Once discharged, the Amount cannot acquire a different recipient.
  if (binding.administration && !application) return;
  // An intervening unmeasured action retains its own arguments.
  const continuesPreparation = (action: AdviceFrame): boolean =>
    (action === local || action === application || action.predicate.semanticClass === "prepare" ||
      preparedIngestion && elapsedPreparationPause(action) ||
      // An intervening resultative process can still govern the prepared
      // amount. Its result provides no independent application recipient.
      method?.applicationVerb &&
        (selectedResultativePreparation(action) || selectedReciprocalPreparation(action, use, locus)) ||
      method?.supportVerb === true &&
      (action.predicate.semanticClass === "apply" || action.predicate.semanticClass === "cleanse") &&
      action.force !== AdviceForce.Warning && action.force !== AdviceForce.Caution) &&
    action.polarity !== "negate" && !action.modality &&
    !action.args.some(argument => argument.quantity &&
      (argument.role === "amount" || argument.role === "theme" || argument.role === "object" ||
       argument.role === "substance" || argument.role === "material"));
  if (preparationActions?.some(action => action !== preparationOwner &&
      preparation.span.end <= selectedActionOrigin(action).span.start &&
      (!use || selectedActionOrigin(action).span.start < use.span.start) &&
      !continuesPreparation(action))) return undefined;
  if (!method?.sourceRange) {
    const independent = rightSynsem.head.dose, route = rightSynsem.head.route;
    const amounts = rightSynsem.valence.temporal?.doseRanges, source = binding.argument.span;
    const local = leftSynsem.valence.temporal;
    if (!independent || independent.actionBinding || independent.attachmentClass === "procedure" ||
        independent.defaulted || !independent.unit || !amounts || amounts.length !== 1 ||
        !route?.sourceRange || route.attachmentClass === "procedure" || !source ||
        rightSynsem.valence.instructionActions?.length || leftSynsem.valence.prn?.enabled ||
        local?.recurrenceRanges?.length || local?.clocks?.length || local?.eventAnchors?.length ||
        preparation.span.end > amounts[0].start || preparation.span.end > route.sourceRange.start) return undefined;
    const connects = (range: TextRange | undefined) => range &&
      preparation.span.end <= range.start && range.end <= Math.min(amounts[0].start, route.sourceRange!.start);
    const daughters = [leftSynsem, rightSynsem];
    if (!daughters.some(daughter =>
        daughter.cont.instructionRelationMarkers?.some(marker => marker.kind === "then" && connects(marker.sourceRange)) ||
        daughter.cont.coordinationMarker?.coordination === "conjunction" &&
          connects(daughter.cont.coordinationMarker.sourceRange)) ||
        daughters.some(daughter => daughter.cont.instructionRelationMarkers?.some(marker =>
          marker.kind !== "then" && connects(marker.sourceRange)) ||
          daughter.cont.coordinationMarker && daughter.cont.coordinationMarker.coordination !== "conjunction" &&
            connects(daughter.cont.coordinationMarker.sourceRange))) return undefined;
    // The independent Amount and Route retain their own clinical source. The
    // selected preparation keeps its measured argument in its existing frame.
    return { left: { ...leftSynsem, head: { ...leftSynsem.head,
      dose: { ...dose, attachmentClass: "procedure" } }, valence: { ...leftSynsem.valence,
      temporal: local && { ...local, doseRanges: local.doseRanges?.filter(range =>
        range.start !== source.start || range.end !== source.end) } } }, right: rightSynsem };
  }
  const course = rightSynsem.head.schedule;
  // The complete consuming daughter may own a medication course. Its actual
  // Duration must remain distinct from an elapsed Activity/administration.
  const courseDuration = (argument: AdviceArgument) => argument.role === AdviceArgumentRole.Duration &&
    argument.span && course?.duration !== undefined && argument.quantity?.value === course.duration &&
    argument.quantity.unit === course.durationUnit && argument.quantity.comparator === course.durationComparator &&
    rightSynsem.valence.temporal?.durations?.some(duration => duration.kind === "duration" && !duration.selectedScope &&
      duration.sourceRange.start === argument.span!.start && duration.sourceRange.end === argument.span!.end);
  // A selected bound can follow the first complete Time or weekday.
  // Its source belongs to a later daughter; keep the argument on the
  // consuming Action until the temporal coordination selects the bound.
  const pendingCourse = (argument: AdviceArgument): boolean => {
    if (argument.role !== AdviceArgumentRole.Duration || !argument.quantity || argument.relation !== AdviceRelation.For ||
        !argument.span || !use || argument.span.end !== use.span.end ||
        argument.span.start <= boundary.rightSourceEnd ||
        !course || course.duration !== undefined || course.attachmentClass === "procedure") return false;
    const temporal = rightSynsem.valence.temporal;
    if (!temporal) return false;
    const day = temporal.constraints?.find(c => c.value.dayOfWeek?.length && c.selectedScope !== "procedure");
    if (!day || !course.dayOfWeek?.length) {
      // The first Clock fills the opening of a wider Time. Keep the
      // actual Duration on this Action for the coordination to close.
      const original = selectedActionOrigin(use);
      return !!temporal.clocks?.some(clock => clock.selectedScope !== "procedure" &&
        clock.sourceRange.end === boundary.rightSourceEnd &&
        original.args.some(a => a.role === AdviceArgumentRole.Time && a.span &&
          a.span.start >= clock.sourceRange.start && a.span.start < clock.sourceRange.end &&
          a.span.end > clock.sourceRange.end && a.span.end <= argument.span!.start));
    }
    const local = (t: { selectedScope?: string; sourceRange: TextRange }) => t.selectedScope !== "procedure" &&
      use.args.some(a => a.role === AdviceArgumentRole.Time && a.span &&
        a.span.start >= t.sourceRange.start && a.span.end <= t.sourceRange.end);
    return !!temporal.eventAnchors?.some(local) || !!temporal.clocks?.some(local);
  };
  // The same selected measured Activity can close a provisional Duration
  // before preparation binding selects its instruction representation.
  const activityDuration = (argument: AdviceArgument): boolean => {
    if (!use || argument.role !== AdviceArgumentRole.Duration || !argument.span || !argument.quantity) return false;
    for (const event of rightSynsem.cont.eventSelections ?? []) {
      if (!event.owner || !selectedActionDescendsFrom(use, event.owner)) continue;
      for (const daughter of event.daughters) {
        if (!daughter.quantity || !daughter.nominal.temporalActivity) continue;
        for (const selected of event.timing?.arguments ?? []) {
          if (selected.role === AdviceArgumentRole.Duration && selected.relation === daughter.relation &&
              (!argument.relation || argument.relation === selected.relation) &&
              selected.span?.start === argument.span.start && selected.span.end === argument.span.end &&
              sameArgumentQuantity(argument, selected)) return true;
        }
      }
    }
    return false;
  };
  if (!use || use.polarity === "negate" || use.modality || preparation.span.end > use.span.start ||
      rightSynsem.valence.instructionActions?.some(action => {
        const origin = selectedActionOrigin(action);
        return origin !== selectedActionOrigin(use) && preparation.span.end <= origin.span.start &&
          origin.span.end <= use.span.start && !continuesPreparation(action);
      }) || use.args.some(argument => argument !== reference && argument.role !== "time" && argument.role !== "meal_state" &&
        argument.role !== "manner" && argument.role !== "site" && argument.role !== "activity" &&
        !courseDuration(argument) && !activityDuration(argument) && !pendingCourse(argument) &&
        !(reference && argument.role === AdviceArgumentRole.Duration && argument.span &&
          argument.span.start >= boundary.rightSourceEnd) &&
        !(argument.role === "duration" && use.args.some(activity => activity.role === "activity" &&
          activity.relation === argument.relation)) &&
        !((argument.role === "substance" || argument.role === "material") &&
          relationHasSemanticClass(argument.relation, "accompaniment")) &&
        !(argument.role === "theme" && argument.conceptId === "product" &&
          !argument.quantity && !argument.relation))) return undefined;
  const connects = (range: TextRange | undefined) => range &&
    preparation.span.end <= range.start && range.end <= use.span.start;
  const connectiveDaughters = [leftSynsem, rightSynsem];
  const marked = connectiveDaughters.some(daughter =>
    daughter.cont.instructionRelationMarkers?.some(marker => marker.kind === "then" &&
      connects(marker.sourceRange)) || daughter.cont.coordinationMarker?.coordination === "conjunction" &&
      connects(daughter.cont.coordinationMarker.sourceRange));
  // Bare adjacent preparation/use heads also license consumption. An overt
  // contrasting/alternative/temporal connector cannot be silently replaced.
  const incompatible = connectiveDaughters.some(daughter =>
    daughter.cont.instructionRelationMarkers?.some(marker => marker.kind !== "then" && connects(marker.sourceRange)) ||
    daughter.cont.coordinationMarker && daughter.cont.coordinationMarker.coordination !== "conjunction" &&
      connects(daughter.cont.coordinationMarker.sourceRange));
  // Without a marker, the two selected lexical complements must
  // delimit the join. An opaque Destination cannot close the reference.
  const sourceSite = leftSynsem.valence.site;
  const adjacent = !marked && reference && applicationReference && sourceSite?.coding?.code &&
    sourceSite.range?.end === preparation.span.end && sourceSite.locativeGovernor &&
    preparation.span.end === boundary.leftSourceEnd &&
    use.span.start === boundary.rightSourceStart &&
    preparation.args.some(arg => arg.role === AdviceArgumentRole.Destination &&
      arg.span && arg.relation === sourceSite.locativeGovernor &&
      arg.span.start <= sourceSite.range!.start && arg.span.end === sourceSite.range!.end);
  if (reference ? (!marked && !adjacent) || incompatible : !marked && incompatible) return undefined;
  if (reference) {
    const { requiresPreparation: _open, ...selected } = method!;
    rightSynsem = { ...rightSynsem, head: { ...rightSynsem.head, method: { ...selected,
      headClass: "administration", doseReference: { frame: use, argument: reference } } } };
  }
  if (application) {
    const selected = leftSynsem.head.method!;
    if (!selected.sourceRange || selected.actionOwner || selected.sourceRanges || method.sourceRanges) return undefined;
    if (need && need.span?.end !== leftSynsem.valence.site?.range?.end) {
      const arg = need;
      const actions = leftSynsem.valence.instructionActions, index = actions?.indexOf(application);
      if (!arg?.span || !actions || index === undefined || index < 0) return;
      // Only the Site discharges the argument. The PRN remains an
      // administration feature and the original Action retains its source.
      const end = leftSynsem.valence.site!.range!.end;
      const text = arg.text.slice(0, end - arg.span.start);
      const target = { ...arg, text, normalized: text.toLowerCase(), span: { start: arg.span.start, end } };
      application = preserveSelectedActionOrigin(application, { ...application, args: [target] });
      const occurrences = actions.slice();
      occurrences[index] = application;
      leftSynsem = publishSelectedActionOccurrences(leftSynsem, selected, occurrences);
    }
    const pair = applicationSupportDaughters(leftSynsem, rightSynsem, application, use);
    leftSynsem = pair.left;
    rightSynsem = pair.right;
  }
  if (binding.administration) return { left: leftSynsem, right: rightSynsem };
  return { left: { ...leftSynsem, head: { ...leftSynsem.head, dose: { ...dose,
    attachmentClass: "administration",
    actionBinding: { ...binding, frame: preparationOwner, administration: application ?? use } } } }, right: rightSynsem };
}

/** A consuming head's selected Immediate remains local when another selected
 * temporal/PRN daughter supplies the executable trigger. Maximums and course
 * bounds alone do not supply such a trigger. */
function hasPreparedUseTrigger(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (schedule.when?.some(event => event !== EventTiming.Immediate) ||
    schedule.timeOfDay?.length || schedule.activityTiming?.length || schedule.frequency !== undefined ||
    schedule.period !== undefined || schedule.calendarEvents?.length || schedule.dayOfWeek?.length ||
    // The closed Course is an outer bound, not the time to consume a
    // preparation. Immediate remains local to this selected consumer.
    schedule.duration !== undefined && schedule.durationUnit !== undefined ||
    schedule.eventWindow));
}
/** Return the actual local Immediate argument selected by a prepared consumer. */
export function selectedPreparedUseImmediateArgument(
  dose: HpsgDoseFeature | undefined, owner: AdviceFrame | undefined, source: TextRange,
  asNeeded: boolean, left?: HpsgScheduleFeature, right?: HpsgScheduleFeature
): AdviceArgument | undefined {
  const binding = dose?.actionBinding, use = binding?.administration;
  if (!binding?.preparation || !use || !owner ||
      !asNeeded && !hasPreparedUseTrigger(left) && !hasPreparedUseTrigger(right) ||
      selectedActionOrigin(owner) !== selectedActionOrigin(use)) return undefined;
  return owner.args.find(value => value.role === AdviceArgumentRole.Time &&
    (value.conceptId === "immediacy" || argumentEventTiming(value) === EventTiming.Immediate) &&
    value.span?.start === source.start && value.span.end === source.end);
}

type PreparedUseEventAnchor = NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>[number];

/** The actual consuming head selects the scope of its Immediate daughter.
 * The schedule is subsequently projected from those selected anchors. */
export function selectPreparedUseTimeDaughters(
  dose: HpsgDoseFeature | undefined, anchors: PreparedUseEventAnchor[] | undefined,
  actions: AdviceFrame[] | undefined,
  asNeeded: boolean, left?: HpsgScheduleFeature, right?: HpsgScheduleFeature,
  method?: HpsgMethodFeature, sourceText?: (start: number, end: number) => string
): { anchors: PreparedUseEventAnchor[] | undefined; actions: AdviceFrame[] | undefined } | undefined {
  const binding = dose?.actionBinding, use = binding?.administration;
  if (!binding?.preparation || !use || !anchors?.length || !actions?.length ||
      !asNeeded && !hasPreparedUseTrigger(left) && !hasPreparedUseTrigger(right)) return undefined;
  const occurrences = selectedActionOccurrences(actions), selectedUse = occurrences.current(use);
  if (!selectedUse) return undefined;
  const useIndex = actions.indexOf(selectedUse);
  let changed = false, consumer = selectedUse;
  let selectedActions = actions;
  const selected = anchors.map(anchor => {
    if (anchor.event !== EventTiming.Immediate ||
        anchor.owner && occurrences.current(anchor.owner) !== selectedUse) return anchor;
    let owner = consumer;
    let argument = selectedPreparedUseImmediateArgument(dose, owner, anchor.sourceRange,
      asNeeded, left, right);
    if (!argument) {
      const lexical = anchor.lexicalArgument, source = lexical?.span;
      if (anchor.owner || anchor.relation || !sourceText || !method ||
          !selectedActionOwnsMethod(owner, method) || owner.polarity === AdvicePolarity.Negate || owner.modality ||
          lexical?.role !== AdviceArgumentRole.Time || lexical.relation ||
          lexical.conceptId !== "immediacy" && argumentEventTiming(lexical) !== EventTiming.Immediate ||
          !source || source.start !== anchor.sourceRange.start || source.end !== anchor.sourceRange.end ||
          owner.span.end > source.start || owner.args.some(value => value.span && overlaps(value.span, source)) ||
          actions.some(value => {
            const head = intrinsicActionDirective(value)?.head;
            return value !== selectedUse && head && owner.span.end <= head.start && head.end <= source.end;
          })) return anchor;
      // Only selected schedule daughters may intervene between this actual
      // consuming head and its lexical Time. Unknown source or another head
      // cannot supply the missing complement; the argument itself is retained.
      const ranges = [...(left?.sourceRanges ?? []), ...(right?.sourceRanges ?? [])]
        .filter(range => range.end > owner.span.end && range.start < source.start)
        .sort((a, b) => a.start - b.start);
      let covered = owner.span.end;
      for (const range of ranges) {
        if (range.start > covered && sourceText(covered, range.start).trim()) return anchor;
        covered = Math.max(covered, Math.min(range.end, source.start));
      }
      if (covered < source.start && sourceText(covered, source.start).trim()) return anchor;
      const span = { start: owner.span.start, end: source.end };
      owner = preserveSelectedActionOrigin(owner, { ...owner, args: owner.args.concat(lexical),
        span, sourceText: sourceText(span.start, span.end) });
      if (selectedActions === actions) selectedActions = actions.slice();
      selectedActions[useIndex] = consumer = owner;
      argument = lexical;
    }
    // The actual direct Immediate daughter has no temporal governor even when
    // the lexical frame inherited a relation from its preceding governed meal.
    if (!anchor.relation && argument.relation) {
      owner = selectActionArgument(owner, { ...argument, relation: undefined });
      if (owner !== consumer) {
        if (selectedActions === actions) selectedActions = actions.slice();
        selectedActions[useIndex] = consumer = owner;
      }
    }
    if (anchor.selectedScope === "procedure" && owner === anchor.owner) return anchor;
    changed = true;
    return { ...anchor, owner, selectedScope: "procedure" as const };
  });
  return changed || selectedActions !== actions
    ? { anchors: changed ? selected : anchors, actions: selectedActions } : undefined;
}

/** A postposed Immediate daughter closes the adjacent directional Event's
 * zero measure. Generic adjacency cannot also execute it as a stat occurrence.
 * The actual selected head has already separated prepared/procedural Time. */
export function selectedEventImmediacyCompatible(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem
): boolean {
  if (!synsem.head.schedule?.when?.some(event => event === EventTiming.Immediate) ||
      !synsem.cont.eventSelections?.length) return true;
  // An unmeasured head may still receive a prepared Amount whose actual
  // consuming valence makes Immediate procedural. Only its already owned
  // directional Time argument can exclude that independent Immediate reading.
  const dose = synsem.head.dose, binding = dose?.actionBinding;
  const administration = binding?.administration ?? binding?.frame;
  if (dose?.attachmentClass === "procedure") return true;
  for (const anchor of synsem.valence.temporal?.eventAnchors ?? []) {
    if (anchor.event !== EventTiming.Immediate || anchor.relation ||
        anchor.selectedScope !== "administration" || !anchor.owner) continue;
    const owner = selectedActionOrigin(anchor.owner);
    if (administration ? owner !== selectedActionOrigin(administration) :
        synsem.head.method?.headClass !== "administration" ||
        !selectedActionOwnsMethod(anchor.owner, synsem.head.method)) continue;
    for (const event of synsem.cont.eventSelections) {
      if (event.representation !== "schedule" || !event.owner ||
          selectedActionOrigin(event.owner) !== owner) continue;
      const last = event.daughters[event.daughters.length - 1];
      if (!last?.nominal.event || last.quantity || last.end !== event.end ||
          last.relation !== "before" && last.relation !== "after") continue;
      if (!administration && !anchor.owner.args.some(argument =>
          argument.role === AdviceArgumentRole.Time && argument.normalized === EventTiming.Immediate &&
          argument.relation === last.relation && argument.span?.start === anchor.sourceRange.start &&
          argument.span.end === anchor.sourceRange.end)) continue;
      const begins = (token: HpsgSign["tokens"][number]) =>
        token.index === event.end && token.sourceStart === anchor.sourceRange.start;
      const ends = (token: HpsgSign["tokens"][number]) =>
        token.index === event.end - 1 && token.sourceEnd === event.source.end;
      let began = false, ended = false;
      for (const source of [left, right]) {
        const cursor = new SourceCursor(source.tokens);
        for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
          if (begins(token)) began = true;
          if (ends(token)) ended = true;
          if (began && ended) return false;
        }
      }
    }
  }
  return true;
}

/** Publish the already selected consuming Action through its prepared Dose.
 * The preparation frame and Amount retain their original ownership. */
export function selectPreparedDoseAdministration(
  dose: HpsgDoseFeature | undefined, actions: readonly AdviceFrame[] | undefined
): HpsgDoseFeature | undefined {
  const binding = dose?.actionBinding, administration = binding?.administration;
  if (!dose || !binding?.preparation || !administration || !actions?.length) return dose;
  const origin = selectedActionOrigin(administration);
  for (const action of actions) {
    if (selectedActionOrigin(action) !== origin) continue;
    return action === administration ? dose : {
      ...dose, actionBinding: { ...binding, administration: action }
    };
  }
  return dose;
}

/** A carrier is licensed by the exact argument of its declared owner.
 * The caller chooses the lexical frame or its selected origin. */
export class ActionArgumentIndex {
  private readonly owners = new Map<AdviceFrame, Map<AdviceArgument, number>>();

  /** Return the earlier ordinal if this pair has already been offered. */
  add(owner: AdviceFrame, argument: AdviceArgument, ordinal = 0): number | undefined {
    let args = this.owners.get(owner);
    if (!args) this.owners.set(owner, args = new Map());
    const prior = args.get(argument);
    if (prior === undefined) args.set(argument, ordinal);
    return prior;
  }
}

/** A lexical argument may wait for its governor. At a selected terminal
 * slot only a single matching origin permits that argument. A contested
 * slot excludes every competing reading, including its first witness. */
export function selectedArgumentHeads(actions: readonly AdviceFrame[]) {
  let heads: Map<number, AdviceFrame | null> | undefined;
  return (frame: AdviceFrame) => {
    const origin = selectedActionOrigin(frame);
    const head = intrinsicActionDirective(origin)?.head;
    if (!head) return true;
    if (!heads) {
      heads = new Map();
      for (const action of actions) {
        const at = intrinsicActionDirective(action)?.head.end;
        if (at === undefined) continue;
        const owner = selectedActionOrigin(action), prior = heads.get(at);
        if (prior !== owner) heads.set(at, prior === undefined ? owner : null);
      }
    }
    const other = heads.get(head.end);
    return other === undefined || other === origin;
  };
}

export function selectedAmountActionsCompatible(
  amounts: readonly HpsgInstructionAmount[] | undefined,
  actions: readonly AdviceFrame[] | undefined
): boolean {
  if (!amounts?.length || !actions?.length) return true;
  const accepts = selectedArgumentHeads(actions);
  for (const amount of amounts) {
    const binding = amount.dose.actionBinding;
    if (binding && !accepts(binding.frame)) return false;
  }
  return true;
}

export function selectedMannerActionsCompatible(
  manners: readonly HpsgInstructionManner[] | undefined, actions: readonly AdviceFrame[] | undefined
): boolean {
  if (!manners?.length || !actions?.length) return true;
  const accepts = selectedArgumentHeads(actions);
  const argumentsByFrame = new Map<AdviceFrame, Set<AdviceArgument>>();
  let terminals: NativePortIndex | undefined;
  // A free adjunct has no lexical argument obligation. For a contested
  // head, test the declared terminal Manner by full structural value.
  for (const { frame, argument } of manners) {
    let args = argumentsByFrame.get(frame);
    if (!args) argumentsByFrame.set(frame, args = new Set(frame.args));
    if (!args.has(argument) || accepts(frame)) continue;
    if (!terminals) {
      terminals = new NativePortIndex();
      for (const action of actions) {
        const value = intrinsicActionDirective(action)?.terminalMethodManner;
        if (value) terminals.intern([{ kind: "value", value }]);
      }
    }
    if (terminals.lookup([{ kind: "value", value: argument }])) return false;
  }
  return true;
}

/** A dose daughter can discharge only the head named by its selected valence.
 * A preparation records its consuming head explicitly at construction time. */
export function doseBindingAcceptsMethod(
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): boolean {
  if (!dose?.actionBinding || !method?.sourceRange) return true;
  const owner = dose.actionBinding.administration ?? dose.actionBinding.frame;
  return owner.span.start <= method.sourceRange.start && method.sourceRange.end <= owner.span.end;
}

/** Identical repeated presentation of one standing schedule can close once.
 * Only source locations and attachment metadata are not clinical facts. */
export function sameStandingApplicationSchedule(a?: HpsgScheduleFeature, b?: HpsgScheduleFeature): boolean {
  if (!a || !b) return false;
  const { sourceRanges: aRanges, attachmentClass: aClass, ...first } = a;
  const { sourceRanges: bRanges, attachmentClass: bClass, ...second } = b;
  return !!aRanges?.length && !!bRanges?.length && aClass !== "procedure" && bClass !== "procedure" &&
    equalStructuredValues(first, second);
}

/** A measured general administration can name its actual patient Method
 * through an original unmeasured transfer. Do not let a second Amount,
 * schedule, provisional destination or signed/nonlocal instruction rebind it. */
export function measuredSupportTransferDaughter(left: HpsgSynsem, right: HpsgSynsem,
  siteMap?: ParseOptions["siteCodeMap"]): HpsgInstructionAmount | undefined {
  const dose = left.head.dose, binding = dose?.actionBinding, support = left.head.method;
  const method = right.head.method, site = right.valence.site, source = left.valence.instructionActions;
  let local = left.head.schedule;
  if (local?.attachmentClass === "procedure" && local.activityTiming?.length && local.sourceRanges?.length &&
      Object.keys(local).every(key => key === "attachmentClass" || key === "sourceRanges" || key === "activityTiming") &&
      local.sourceRanges.every(range => left.cont.eventSelections?.some(event =>
        event.representation === "instruction" && event.owner?.predicate.semanticClass === "prepare" &&
        equalStructuredValues(event.source, range) && source?.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(event.owner!))))) {
    // The preparation's own retained "before use" is not another
    // administration schedule competing with the patient's cadence.
    local = undefined;
  }
  if (!dose || !binding || binding.preparation || binding.administration || dose.attachmentClass === "procedure" ||
      !support?.supportVerb || !method?.applicationVerb || !method.sourceRange ||
      !local && !right.head.schedule || local && right.head.schedule &&
        !sameStandingApplicationSchedule(local, right.head.schedule) ||
      !site?.actionOwner || !declaredApplicationSite(site, siteMap) || !site.range || site.destination ||
      site.locationOnly || site.coordination || !source || source.length < 2 || right.head.dose ||
      left.valence.prn || right.valence.prn || left.cont.guard || right.cont.guard ||
      left.cont.utterance || right.cont.utterance || left.cont.condition || right.cont.condition ||
      left.valence.instructionCondition || right.valence.instructionCondition ||
      right.valence.instructionActions?.length !== 1) return;
  const head = selectedActionOrigin(binding.frame), patient = right.valence.instructionActions[0];
  if (selectedActionOrigin(source[0]) !== head || head.args.indexOf(binding.argument) < 0 ||
      !selectedActionOwnsMethod(head, support) || !selectedActionOwnsMethod(patient, method) ||
      selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(patient) ||
      patient.force !== AdviceForce.Sequence || patient.polarity || patient.modality ||
      patient.args.some(a => a.role !== AdviceArgumentRole.Site && a.role !== AdviceArgumentRole.Time) ||
      !patient.args.some(a => a.role === AdviceArgumentRole.Site && a.span?.end === site.range!.end)) return;
  const transfer = source[source.length - 1], destination = transfer.args[0];
  if (transfer.predicate.semanticClass !== "transfer" || transfer.args.length !== 1 ||
      destination.role !== AdviceArgumentRole.Destination || !destination.span || transfer.span.end > patient.span.start ||
      selectedDestinationSource(destination) !== AdviceArgumentRole.Container &&
        (!site.routeHint || anatomicalDestinationRoute(destination, siteMap) !== site.routeHint)) return;
  for (let i = 0; i < source.length; i++) {
    const action = source[i];
    if (action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
        i > 0 && i < source.length - 1 && (action.predicate.semanticClass !== "prepare" ||
          action.args.some(arg => !!arg.quantity))) return;
  }
  return { method, dose: { ...dose, attachmentClass: "administration", actionBinding: { ...binding, administration: patient } } };
}

/** A selected medication-reference daughter may discharge a prior measured
 * amount. Both source heads and the registered nominal remain in the phrase. */
export function bindReferencedActionDose(
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  actions: readonly AdviceFrame[] | undefined
): HpsgDoseFeature | undefined {
  const reference = method?.doseReference, binding = dose?.actionBinding;
  if (!reference || !binding || method?.headClass !== "administration" || doseBindingAcceptsMethod(dose, method) ||
      binding.frame.span.end > reference.frame.span.start ||
      reference.unit !== undefined && reference.unit !== dose.unit ||
      !actions?.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(binding.frame)) ||
      !actions.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(reference.frame))) return dose;
  return { ...dose, attachmentClass: "administration",
    actionBinding: { ...binding, administration: reference.frame } };
}

/** Discharge a provisional locative Object only when it is exhausted by
 * a selected anatomical constituent or by the actual Clock and Site. */
export function bindSelectedLocativeArgument(
  actions: AdviceFrame[], method: HpsgMethodFeature, clocks: readonly HpsgClockDaughter[] | undefined,
  site: HpsgSiteFeature, sourceText: (start: number, end: number) => string
): AdviceFrame[] {
  const range = site.range;
  if (!range || site.actionOwner || site.attachmentClass === "procedure") return actions;
  // A complete, governed anatomical constituent fills the same provisional
  // Object as one complete Time+Site pair. Do not discharge a Container,
  // a selected Material, or a partly recognized nominal.
  let locus = Boolean(site.coding?.code);
  if (!locus && site.locativeGovernor && site.coordination?.targets.length) {
    locus = true;
    for (const target of site.coordination.targets) if (!target.coding?.code) { locus = false; break; }
  }
  if (!(locus && site.locativeGovernor || clocks?.length && site.coding?.code)) return actions;
  for (let index = 0; index < actions.length; index++) {
    const owner = actions[index];
    if (owner.polarity === AdvicePolarity.Negate || owner.force === AdviceForce.Warning ||
        owner.force === AdviceForce.Caution || owner.modality || !selectedActionOwnsMethod(owner, method) ||
        intrinsicActionDirective(owner)?.directObjectRole === AdviceArgumentRole.Object) continue;
    const location = site.spatialRelation, arg = owner.args[0];
    if (location?.targetCoding?.code && location.targetText && arg?.span && arg.span.end < range.end &&
        selectsCompleteSite(owner, site)) {
      const text = sourceText(range.start, range.end);
      const target: PresentationArgument = { ...arg, text, normalized: text.toLowerCase(), span: range,
        components: [{ role: "head", text: arg.text, coding: arg.coding },
          { role: "qualifier", text: location.relationText, coding: location.relationCoding },
          { role: "qualifier", text: location.targetText, coding: location.targetCoding }],
        [argumentPresentation]: { kind: "spatial-site", base: arg, relation: location, targetLabels: location.targetCoding.i18n } };
      const selected = actions.slice();
      selected[index] = preserveSelectedActionOrigin(owner, { ...owner, args: [target] });
      return selected;
    }
    for (const object of owner.args) {
      const span = object.span;
      if (object.role !== AdviceArgumentRole.Object || !span || span.end !== range.end ||
          span.start > range.start || !relationHasSemanticClass(object.relation, "locative") ||
          object.authoredPhrase || object.sourceId || object.sourceExtensions?.length ||
          hasAdviceArgumentFacts({ ...object, relation: undefined })) continue;
      let complete = locus && span.start === range.start && object.relation === site.locativeGovernor;
      if (!complete && clocks && site.coding?.code && span.start < range.start) for (const clock of clocks) {
        const time = clock.arguments?.length === 1 ? clock.arguments[0] : undefined;
        if (clock.selectedScope !== "administration" || clock.owner && clock.owner !== owner ||
            time?.role !== AdviceArgumentRole.Time || time.relation !== object.relation ||
            time.span?.start !== span.start || time.span.end !== clock.sourceRange.end ||
            time.span.end > range.start || sourceText(time.span.end, range.start).trim()) continue;
        complete = true;
        break;
      }
      if (!complete) continue;
      let frame = selectActionArguments(owner, [object]);
      if (frame.relation === object.relation && !frame.args.some(arg => arg.relation === frame.relation))
        frame = preserveSelectedActionOrigin(frame, { ...frame, relation: undefined });
      const selected = actions.slice();
      selected[index] = frame;
      return selected;
    }
  }
  return actions;
}

/** The selected lexical route discharges the provisional nominal at that same
 * source occurrence. The actual primary head and its complete route survive. */
export function bindSelectedRouteArgument(
  actions: AdviceFrame[] | undefined, route: HpsgRouteFeature | undefined,
  method: HpsgMethodFeature | undefined
): AdviceFrame[] | undefined {
  const source = route?.sourceRange;
  if (!source || !method?.sourceRange || method.headClass === "procedure" || !actions?.length) return actions;
  // A route entailed by the head is not an independent argument daughter.
  if (source.start <= method.sourceRange.start && method.sourceRange.end <= source.end) return actions;
  for (let index = 0; index < actions.length; index++) {
    const owner = actions[index];
    if (!selectedActionOwnsMethod(owner, method)) continue;
    const nominal = owner.args.find(argument => argument.role === AdviceArgumentRole.Object &&
      !argument.quantity && !argument.coding && !argument.conceptId && argument.span &&
      argument.span.start === source.start && argument.span.end === source.end);
    if (!nominal) continue;
    const selected = selectActionArguments(owner, [nominal]);
    const result = actions.slice();
    result[index] = selected;
    return result;
  }
  return actions;
}

/** The selected primary method and its exact dose daughter fill a provisional
 * nominal in that same authored action. A lexical Object is never copied into
 * the final carrier beside the Amount that discharged it. */
export function bindSelectedDoseArgument(
  actions: AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined, unboundDoseRange?: TextRange, context?: HpsgUnificationContext
): AdviceFrame[] | undefined {
  const binding = dose?.actionBinding, source = binding?.argument.span;
  const nominal = binding?.nominal;
  // The selected measured nominal and Amount identify the same medication
  // quantity. Its generic medication noun is discharged by that actual head;
  // unknown or independently qualified nominal content remains an argument.
  if (actions?.length && binding && nominal && !binding.preparation &&
      dose?.attachmentClass !== "procedure" && !nominal.relation && !nominal.components?.length &&
      (nominal.conceptId === "product" || nominal.conceptId === "medication-dose" ||
        isMedicationDosageFormConcept(nominal.conceptId))) {
    const origin = selectedActionOrigin(binding.frame);
    const index = actions.findIndex(frame => selectedActionOrigin(frame) === origin);
    if (index >= 0) {
      const selected = selectActionArguments(actions[index], [nominal]);
      if (selected !== actions[index]) {
        const result = actions.slice();
        result[index] = selected;
        return result;
      }
    }
  }
  const reference = method?.doseReference;
  // The actual selected Amount/reference bond also licenses the existing
  // registered reference wording, without changing its authored text or code.
  if (reference && binding?.administration && actions?.length &&
      selectedActionOrigin(binding.administration) === selectedActionOrigin(reference.frame)) {
    const labels = registeredMedicationMaterialReference(reference.argument);
    const index = labels ? actions.findIndex(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(reference.frame)) : -1;
    const argument = index < 0 ? undefined : actions[index].args.find(value =>
      value.role === reference.argument.role && value.span && reference.argument.span &&
      value.span.start === reference.argument.span.start && value.span.end === reference.argument.span.end);
    if (labels && argument && !argument.medicationReferenceI18n) {
      const selected = actions.slice();
      const wording = { i18n: { ...labels, ...argument.i18n }, medicationReferenceI18n: labels };
      selected[index] = selectActionArgument(actions[index],
        context ? refineSelectedArgumentWording(context, argument, wording) : { ...argument, ...wording }, context);
      return selected;
    }
  }
  // A selected generic medication reference is filled by this same primary
  // head's following Amount. The nominal stays in authored source, while the
  // selected argument discharge prevents a second product beside that dose.
  if (!binding && reference && dose && unboundDoseRange && actions?.length &&
      method?.sourceRange && method.headClass !== "procedure" &&
      (dose.value !== undefined || dose.range) && !dose.clinicalQuantity &&
      !reference.argument.components?.length &&
      reference.frame.span.end <= unboundDoseRange.start &&
      (reference.unit === undefined || reference.unit === dose.unit) &&
      selectedActionOwnsMethod(reference.frame, method)) {
    const origin = selectedActionOrigin(reference.frame);
    const ownerIndex = actions.findIndex(frame => selectedActionOrigin(frame) === origin);
    if (ownerIndex >= 0) {
      const owner = actions[ownerIndex];
      const selected = selectActionArguments(owner, [reference.argument]);
      if (selected !== owner) {
        const result = actions.slice();
        result[ownerIndex] = selected;
        return result;
      }
    }
  }
  if (!actions?.length || !binding || !source || !method?.sourceRange || method.headClass === "procedure")
    return actions;
  const origin = selectedActionOrigin(binding.frame);
  if (method.sourceRange.start < origin.span.start || origin.span.end < method.sourceRange.end) return actions;
  const ownerIndex = actions.findIndex(frame => selectedActionOrigin(frame) === origin);
  if (ownerIndex < 0) return actions;
  const owner = actions[ownerIndex];
  const argumentIndex = owner.args.findIndex(argument =>
    (argument.role === "object" || argument.role === "theme") && !argument.conceptId && !argument.coding &&
    !argument.codings?.length && !argument.components?.length && !argument.relation &&
    argument.span?.start === source.start && argument.span.end === source.end);
  if (argumentIndex < 0) return actions;
  const args = owner.args.slice();
  args[argumentIndex] = binding.argument;
  const selected = actions.slice();
  selected[ownerIndex] = preserveSelectedActionOrigin(owner, { ...owner, args });
  return selected;
}

export interface ExplicitProcedureNominalRoute {
  readonly owner: AdviceFrame;
  readonly site: TextRange;
  readonly route: TextRange;
  readonly code: NonNullable<HpsgRouteFeature["code"]>;
}

/** Match the registered Method, Site and actual Route evidence on the same
 * closed, undosed Action. A same-code verb hint is not the explicit Route. */
export function retainsExplicitProcedureNominalRoute(synsem: HpsgSynsem, expected: ExplicitProcedureNominalRoute): boolean {
  const { method, route, dose } = synsem.head, site = synsem.valence.site, owner = site?.actionOwner;
  return !!owner && selectedActionOrigin(owner) === expected.owner && !!method?.procedureHead &&
    method.headClass === "administration" && !dose &&
    !owner.polarity && !owner.modality && selectedActionOwnsMethod(owner, method) &&
    !!site.range && site.range.end === expected.site.end &&
    (site.nominalRange ?? site.range).start === expected.site.start && route?.code === expected.code &&
    (equalStructuredValues(route.sourceRange, expected.route) ||
      !!route.sourceRanges?.some(range => equalStructuredValues(range, expected.route)));
}

/** An overt Route and its matching anatomical argument can complete the
 * selected Action's registered Method on the whole clause. A procedural
 * Method cannot take that Route from its owner. */
export function selectOwnedRouteMethod(synsem: HpsgSynsem): HpsgSynsem {
  const { dose, method, route } = synsem.head, { site, instructionActions: actions } = synsem.valence;
  if (!site?.actionOwner || site.administrationOwner || !site.range || dose ||
      (method && method.headClass !== "procedure") || !route?.sourceRange ||
      route.attachmentClass === "procedure" || route.productFormKey || route.sourceRanges ||
      route.code !== site.routeHint || !actions || actions.indexOf(site.actionOwner) < 0) return synsem;
  const owner = site.actionOwner, source = route.sourceRange, locus = site.range;
  const lexical = actionLexicalValences.get(selectedActionOrigin(owner));
  const definition = lexical?.administrationMethod && lexical.definition;
  const directive = intrinsicActionDirective(owner);
  if (!definition || !directive || owner.force !== AdviceForce.Sequence || owner.modality || owner.polarity ||
      directive.head.end > source.start || source.end > owner.span.end ||
      !owner.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span &&
        arg.span.start <= locus.start && locus.end <= arg.span.end) ||
      owner.args.some(arg => arg.span && arg.span.start < source.end && source.start < arg.span.end)) return synsem;
  const selected = registeredMethodFeature(definition, owner.predicate.lemma, "administration");
  selected.sourceRange = directive.head;
  selected.actionOwner = owner;
  return { ...synsem, head: { ...synsem.head, method: selected }, valence: { ...synsem.valence,
    site: { ...site, attachmentClass: "administration" } } };
}

/** A selected unsigned note and its original counted Amount cover this
 * provisional Object. A product, coded word or uncovered token is not text. */
export function measuredWordingObject(frame: AdviceFrame, amount: AdviceArgument,
  row: CanonicalAdditionalInstructionExpr, owner: TextRange, sourceText: (start: number, end: number) => string) {
  const range = row.evidence?.[0]?.spans?.[0], span = amount.span;
  if (!range || !span || frame.args.length !== 2 || !amount.quantity?.unit ||
      amount.role !== AdviceArgumentRole.Amount || span.start !== owner.start || span.end !== owner.end ||
      range.start < span.end || sourceText(span.end, range.start).trim() || frame.modality || frame.polarity ||
      frame.force !== AdviceForce.Sequence || frame.args.indexOf(amount) < 0) return;
  const object = frame.args[0] === amount ? frame.args[1] : frame.args[0], extent = object.span;
  return object.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(object) && !object.quantity &&
    unannotatedCoordinatedArgument(object) && !object.relation && extent?.start === span.start &&
    extent.end > range.start && extent.end <= range.end && extent.end === frame.span.end ? object : undefined;
}

/** Actual administration daughters exhaust a provisional direct nominal. Unknown
 * or qualified content remains an argument; only source gaps that are whitespace
 * may connect the selected Amount, Route and explicit PRN occurrences. */
export function completeSelectedAdministrationNominal(
  synsem: HpsgSynsem, sourceText?: (start: number, end: number) => string, completePreparation = false
): HpsgSynsem {
  const { dose, method, route } = synsem.head, { prn, instructionActions: actions } = synsem.valence;
  const binding = dose?.actionBinding, amount = binding?.argument, source = amount?.span;
  // A spatial Site can exhaust a provisional Object by itself or with
  // the same head's selected Amount. Every authored token must belong
  // to these daughters. Retain independent products and qualifiers.
  const site = synsem.valence.site;
  if (site?.spatialRelation?.targetCoding && site.spatialRelation.relationCoding &&
      site.range && !site.actionOwner && site.attachmentClass !== "procedure" &&
      method?.headClass === "administration" && actions?.length) {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (action.polarity === AdvicePolarity.Negate || action.force === AdviceForce.Warning ||
          action.force === AdviceForce.Caution || action.modality || !selectedActionOwnsMethod(action, method) ||
          intrinsicActionDirective(action)?.directObjectRole === AdviceArgumentRole.Object) continue;
      const object = action.args.find(arg => {
        if (arg.role !== AdviceArgumentRole.Object || arg.span?.end !== site.range!.end ||
            arg.authoredPhrase || arg.sourceId || arg.sourceExtensions?.length) return false;
        if (arg.span.start === site.range!.start) return !hasAdviceArgumentFacts(arg);
        return !!sourceText && !!binding && !!amount && !!source && dose?.attachmentClass !== "procedure" &&
          !site.administrationOwner && !site.destination && source.end <= site.range!.start &&
          action.args.indexOf(amount) >= 0 && selectedActionOrigin(action) === selectedActionOrigin(binding.frame) &&
          provisionalAmountObject(binding, arg) && !sourceText(source.end, site.range!.start).trim();
      });
      if (!object) continue;
      const selected = actions.slice(), frame = selectActionArguments(action, [object]);
      selected[i] = frame;
      return publishSelectedAdministrationAction({ ...synsem, valence: { ...synsem.valence,
        site: { ...site, actionOwner: frame, attachmentClass: "administration" } } }, method, frame, selected);
    }
  }
  if (sourceText && source && amount && binding && !binding.preparation && method?.headClass === "administration" &&
      actions?.length === 1 && selectedActionOwnsMethod(actions[0], method) && synsem.valence.instructions?.length === 1) {
    const row = synsem.valence.instructions[0];
    const template = measuredWordingTargets.get(row)?.get(selectedActionOrigin(actions[0]));
    const object = template?.amount === amount && measuredWordingObject(actions[0], amount, row, source, sourceText);
    if (object) {
      const frame = selectActionArguments(actions[0], [object]);
      const withholding = mapSelectedCarriers(synsem.valence.instructionWithholding, prior =>
        prior.requiresNegation && selectedActionOrigin(prior.frame) === selectedActionOrigin(actions[0]) ?
          { ...template.withholding, targetComplete: prior.targetComplete } : prior);
      return publishSelectedAdministrationAction({ ...synsem, valence: { ...synsem.valence, instructionWithholding: withholding } },
        method, frame, [frame]);
    }
  }
  // A provisional measured Object can be exactly the selected Amount
  // plus Route. Keep independent products and every uncovered source token.
  const routeRange = route?.sourceRange;
  if (sourceText && binding && !binding.preparation && source && amount?.quantity &&
      routeRange && routeRange.start >= source.end && route?.attachmentClass !== "procedure" &&
      !route?.productFormKey && dose?.attachmentClass !== "procedure" &&
      method?.headClass === "administration" && actions?.length) {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (action.args.indexOf(amount) < 0 || !selectedActionOwnsMethod(action, method)) continue;
      for (const arg of action.args) {
        if (arg.role !== AdviceArgumentRole.Object || arg.span?.start !== source.start ||
            arg.span.end !== routeRange.end || arg.authoredPhrase || arg.sourceId || arg.sourceExtensions?.length ||
            !equalStructuredValues(arg.quantity, amount.quantity) || hasAdviceArgumentFacts({ ...arg, quantity: undefined }) ||
            sourceText(source.end, routeRange.start).trim()) continue;
        const selected = actions.slice(), frame = selectActionArguments(action, [arg]);
        selected[i] = frame;
        return publishSelectedAdministrationAction(synsem, method, frame, selected);
      }
    }
  }
  if (!sourceText || !binding || amount?.role !== AdviceArgumentRole.Amount || !amount.quantity ||
      !source || !actions?.length || !completePreparation &&
      (!prn?.enabled || prn.conditional || !prn.sourceRange)) return synsem;
  // A preparation can select its own spatial Site, with or without an
  // indication. Even an uncoded target retains its selected wording on
  // the Site. A transfer Destination is a different argument.
  const spatial = binding.preparation === "amount" && !binding.administration && !method && !route &&
    site?.spatialRelation?.targetText && site.spatialRelation.relationCoding &&
    !site.destination && (!site.actionOwner || site.actionOwner === binding.frame) ? site.range : undefined;
  if (!spatial && (binding.preparation || dose?.attachmentClass === "procedure" ||
      method?.headClass !== "administration" || !route)) return synsem;
  const prnArgument = prn?.enabled && !prn.conditional && prn.sourceRange
    ? prn.instructionArguments?.find(argument =>
      argument.role === AdviceArgumentRole.Manner && argument.authoredPhrase &&
      argument.span?.start === prn.sourceRange!.start && argument.span.end === prn.sourceRange!.end)
    : undefined;
  const prnSource = prnArgument?.span;
  if (!prnSource && (!completePreparation || !spatial || dose?.attachmentClass === "procedure")) return synsem;
  const origin = selectedActionOrigin(binding.frame);
  const ownerIndex = actions.findIndex(frame => (spatial ? frame === binding.frame :
    selectedActionOrigin(frame) === origin && selectedActionOwnsMethod(frame, method!)) &&
    frame.args.indexOf(amount) >= 0);
  if (ownerIndex < 0) return synsem;
  const owner = actions[ownerIndex];
  const complements = spatial ? [spatial] : route!.sourceRanges ?? (route!.sourceRange ? [route!.sourceRange] : []);
  const ranges = [source, ...complements];
  if (prnSource) ranges.push(prnSource);
  if (spatial && synsem.head.schedule?.duration !== undefined) {
    for (const duration of synsem.valence.temporal?.durations ?? []) {
      if (duration.kind === "duration" && !duration.selectedScope && duration.sourceRange.start >= spatial.end)
        ranges.push(duration.sourceRange);
    }
  }
  ranges.sort((left, right) => left.start - right.start);
  // The complete selected PRN nominal also owns its exact registered FOR
  // reason. Its lookup occurrence and constituent coding must both agree;
  // another condition with the same code is not this occurrence.
  const reasons = spatial || !prnSource || !prn ? [] : owner.args.filter(argument => {
    const span = argument.span, coding = argument.coding;
    if (argument.role !== AdviceArgumentRole.Object || argument.relation !== AdviceRelation.For ||
        !span || !coding?.code || argument.conceptId !== coding.code ||
        argument.quantity || argument.components?.length || argument.relationAlternatives?.length ||
        argument.sourceRelationCoding || argument.sourceId || argument.sourceExtensions?.length ||
        argument.administrationTargetCount !== undefined || argument.administrationSiteReference ||
        argument.medicationReferenceI18n || argument.authoredPhrase ||
        span.start < prnSource.start || span.end > prnSource.end ||
        argument.codings?.some(value => !equalStructuredValues(value, coding))) return false;
    const request = prn.lookupRequests?.find(value => value.range?.start === span.start &&
      value.range.end === span.end && value.sourceText === argument.text);
    return Boolean(request && prnArgument?.components?.some(component =>
      component.role === "qualifier" && component.text === argument.text &&
      equalStructuredValues(component.coding, coding)));
  });
  const discharged = owner.args.filter(argument => {
    if (reasons.indexOf(argument) >= 0) return true;
    const span = argument.span;
    if (!span || span.start !== source.start || span.end < source.end) return false;
    if (spatial && argument.role === AdviceArgumentRole.Theme && argument.quantity &&
        equalStructuredValues(argument.quantity, amount.quantity)) {
      // A selected Theme may already carry this same target and operator as
      // coded components. They are accounted for only if the actual Site
      // preserves their entire value, including wording and coding metadata.
      const components = argument.components, relation = site?.spatialRelation;
      if (components?.length && (!relation || components.length !== 2 ||
          !components.some(c => c.role === "head" && equalStructuredValues(c, {
            role: "head", text: relation.targetText, coding: relation.targetCoding })) ||
          !components.some(c => c.role === "qualifier" && equalStructuredValues(c, {
            role: "qualifier", text: relation.relationText, coding: relation.relationCoding })))) return false;
      if (hasAdviceArgumentFacts({ ...argument, quantity: undefined, components: undefined })) return false;
    } else if (argument.role !== AdviceArgumentRole.Object || hasAdviceArgumentFacts(argument)) return false;
    if (spatial) {
      if (spatial.start < source.end || span.end < spatial.end ||
          argument.authoredPhrase || argument.sourceId || argument.sourceExtensions?.length) return false;
      if (!completePreparation && (!prnSource || span.end !== prnSource.end || spatial.end > prnSource.start)) return false;
    } else if (!prnSource || prnSource.start >= span.end) return false;
    let covered = span.start;
    for (const range of ranges) {
      const start = Math.max(span.start, range.start), end = Math.min(span.end, range.end);
      if (end <= covered || end <= start) continue;
      if (spatial && range.end > span.end) return false;
      if (start > covered && sourceText(covered, start).trim()) return false;
      covered = Math.max(covered, end);
      if (covered === span.end) return true;
    }
    return false;
  });
  if (!discharged.length) return synsem;
  const selected = actions.slice();
  let frame = selectActionArguments(owner, discharged);
  // FOR on a discharged nominal belongs to its selected indication or
  // course. A governing relation on a retained argument stays intact.
  if (frame.relation &&
      (reasons.some(argument => argument.relation === frame.relation) ||
        spatial && frame.relation === AdviceRelation.For && frame.args.length === 1 && frame.args[0] === amount &&
        (prnSource || synsem.valence.temporal?.durations?.some(d => d.relation === frame.relation))) &&
      !frame.args.some(argument => argument.relation === frame.relation))
    frame = preserveSelectedActionOrigin(frame, { ...frame, relation: undefined });
  selected[ownerIndex] = frame;
  return publishSelectedAdministrationAction(synsem, method, frame, selected);
}

/** Borrow unchanged carriers; reconstruction is needed only for a changed owner. */
function mapSelectedCarriers<T>(values: T[] | undefined, select: (value: T) => T): T[] | undefined;
function mapSelectedCarriers<T>(values: readonly T[] | undefined, select: (value: T) => T): readonly T[] | undefined;
function mapSelectedCarriers<T>(values: readonly T[] | undefined, select: (value: T) => T): readonly T[] | undefined {
  let result: T[] | undefined;
  if (values) for (let index = 0; index < values.length; index++) {
    const selected = select(values[index]);
    if (selected !== values[index]) (result ??= values.slice())[index] = selected;
  }
  return result ?? values;
}

/** Republish an already completed selected administration through its current
 * typed carriers. Lexical origins and closed antecedent daughters stay intact. */
export function publishSelectedAdministrationAction(
  first: HpsgSynsem, method: HpsgMethodFeature | undefined, frame: AdviceFrame, selected: AdviceFrame[]
): HpsgSynsem {
  return publishSelectedActionOccurrences(first, method, selected);
}

/** The local view of an Event retains only that complement's arguments.
 * Its selected owner, rather than the local view, participates in scope. */
export function selectedLocalEventInstruction(event: HpsgEventSelection): CanonicalAdditionalInstructionExpr | undefined {
  const row = event.instruction, local = row?.frames?.length === 1 ? row.frames[0] : undefined;
  return row && local && row.attachment === "administration" && event.owner && local !== event.owner &&
    selectedActionOrigin(local) === selectedActionOrigin(event.owner) && event.arguments?.length &&
    local.args.length === event.arguments.length &&
    local.args.every((argument, position) => argument === event.arguments![position]) &&
    local.span.start === event.source.start && local.span.end === event.source.end ? row : undefined;
}

/** Publish one completed reading, once. Every replacement follows an actual
 * selected constructor predecessor; local Event views keep their own arguments.
 * Maps here preserve reentrancy within this invocation, not across constructors. */
export function publishSelectedActionOccurrences(
  first: HpsgSynsem, method = first.head.method,
  selected = first.valence.instructionActions, eventChanges: readonly SelectedEventChange[] = []
): HpsgSynsem {
  if (!selected?.length) return first;
  const index = selectedActionOccurrences(selected);
  let changed = selected !== first.valence.instructionActions || method !== first.head.method;
  const current = (value: AdviceFrame): AdviceFrame => {
    const next = index.current(value) ?? value;
    if (next !== value) changed = true;
    return next;
  };
  const doseChanges = new Map<HpsgDoseFeature, HpsgDoseFeature>();
  const dose = (value: HpsgDoseFeature | undefined): HpsgDoseFeature | undefined => {
    const binding = value?.actionBinding;
    if (!value || !binding) return value;
    const previous = doseChanges.get(value);
    if (previous) return previous;
    const selectedFrame = current(binding.frame), administration = binding.administration && current(binding.administration);
    const next = selectedFrame === binding.frame && administration === binding.administration ? value :
      { ...value, actionBinding: { ...binding, frame: selectedFrame,
        ...(binding.administration ? { administration } : {}) } };
    doseChanges.set(value, next);
    return next;
  };
  const primary = dose(first.head.dose);
  const localRows = new Set<CanonicalAdditionalInstructionExpr>();
  for (const event of first.cont.eventSelections ?? []) {
    const row = selectedLocalEventInstruction(event);
    if (row) localRows.add(row);
  }
  const rowChanges = new Map<HpsgInstructionFeature, HpsgInstructionFeature>();
  const row = (value: HpsgInstructionFeature): HpsgInstructionFeature => {
    if (localRows.has(value)) return value;
    const previous = rowChanges.get(value);
    if (previous) return previous;
    const frames = mapSelectedCarriers(value.frames, current);
    let next = frames === value.frames ? value : { ...value, frames };
    // The lexical label of a modal Repeat can precede its indication
    // and cadence. Retain the full source wording on the row so it
    // still identifies this occurrence after localized reordering.
    // Never replace an independently supplied label.
    if (frames !== value.frames && frames?.length === 1 && value.attachment === "independent" &&
        !value.coding && !value.i18n && value.text && frames[0].modality &&
        frames[0].predicate.semanticClass === "repeat" && selectedActionBinding(frames[0])?.localPrn &&
        frames[0].span.end > value.frames![0].span.end && frames[0].sourceText &&
        !hasRegisteredReferenceWording(false) &&
        (value.wordingIntent || value.text === value.frames![0].sourceText)) {
      const { wordingIntent, ...rest } = next;
      next = { ...rest, text: frames[0].sourceText };
    }
    // Rebinding can complete a generated row with either a measured trailing
    // Activity or a preceding verbal Activity. A local or supplied row keeps
    // its own wording. The retained argument must belong to this occurrence.
    if (frames !== value.frames && frames?.length === 1 && value.attachment === "independent" &&
        !value.coding && !value.i18n && value.text) {
      const frame = frames[0], prior = value.frames![0];
      const measured = frame.span.end > prior.span.end &&
        selectedActionBinding(frame)?.events.some(event => event.owner === frame &&
          event.representation === "instruction" && event.arguments?.length === 2 &&
          event.arguments[0].role === AdviceArgumentRole.Duration && event.arguments[1].role === AdviceArgumentRole.Activity &&
          frame.args.indexOf(event.arguments[0]) >= 0 && frame.args.indexOf(event.arguments[1]) >= 0);
      const fronted = frame.span.start < prior.span.start && frame.span.end === prior.span.end &&
        selectedActionBinding(frame)?.events.some(event => event.owner === frame && event.source.end <= prior.span.start &&
          selectedVerbalActivity(event) && event.arguments?.length === 1 && frame.args.indexOf(event.arguments[0]) >= 0) &&
        !hasRegisteredReferenceWording(frame.polarity === AdvicePolarity.Negate);
      if ((measured || fronted) && value.evidence?.some(proof => proof.lexicalCategory === "instruction" &&
          proof.spans.length === 1 && proof.spans[0].start === prior.span.start &&
          proof.spans[0].end === prior.span.end && proof.spans[0].text === prior.sourceText))
        next = { ...next, text: frame.sourceText, wordingIntent: "selected-action-or-source" };
    }
    // The lexical warning was complete before the Action selected its Event.
    // Recheck just its composition-only code when the new Activity changes
    // the relation. Keep independently authored labels and Event-local views.
    if (frames !== value.frames && frames?.length === 1 && value.attachment === "independent" &&
        value.coding?.code && !value.i18n) {
      const warning = frames[0], prior = value.frames![0];
      if (warning.force === AdviceForce.Warning && !prior.relation && warning.relation && warning.sourceText &&
          selectedActionBinding(warning)?.events.some(event => event.owner === warning &&
            event.arguments?.some(argument => argument.role === AdviceArgumentRole.Activity &&
              argument.relation === warning.relation && warning.args.indexOf(argument) >= 0))) {
        const rule = composedAdviceCodingDefinition(value.coding.system ?? "http://snomed.info/sct", value.coding.code);
        if (rule && (value.text === prior.sourceText || isStockAdditionalInstructionWording(value.text, rule)) &&
            !composedCodedAdviceActions(frames, value.coding).length)
          next = { ...next, coding: undefined, text: warning.sourceText };
      }
    }
    rowChanges.set(value, next);
    return next;
  };
  const site = first.valence.site, temporal = first.valence.temporal, reference = method?.doseReference;
  let selectedMethod = method && reference && current(reference.frame) !== reference.frame
    ? { ...method, doseReference: { ...reference, frame: current(reference.frame) } } : method;
  if (method?.actionOwner) {
    const actionOwner = current(method.actionOwner);
    if (actionOwner !== method.actionOwner) selectedMethod = { ...selectedMethod!, actionOwner };
  }
  const condition = first.cont.condition, clinical = first.cont.clinicalAdjunct, technique = first.cont.administrationTechnique;
  const eventReplacements = new Map<HpsgEventSelection, HpsgEventSelection>();
  for (const change of eventChanges) eventReplacements.set(change.before, change.after);
  const events = mapSelectedCarriers(first.cont.eventSelections, value => {
    if (!value.owner) return value;
    const owner = current(value.owner), instruction = value.instruction && row(value.instruction);
    const next = owner === value.owner && instruction === value.instruction ? value :
      { ...value, owner, ...(value.instruction ? { instruction } : {}) };
    if (next !== value) eventReplacements.set(value, next);
    return next;
  });
  const syntax = first.cont.eventSyntax;
  const amounts = mapSelectedCarriers(first.valence.instructionAmounts, value => {
    const amount = value.dose === first.head.dose ? primary! : dose(value.dose)!;
    const selectedAmountMethod = method && value.method === method ? selectedMethod : value.method;
    return amount === value.dose && selectedAmountMethod === value.method ? value :
      { ...value, dose: amount, ...(method && value.method === method ? { method: selectedMethod } : {}) };
  });
  const withFrame = <T extends { frame: AdviceFrame }>(value: T): T => {
    const next = current(value.frame);
    return next === value.frame ? value : { ...value, frame: next };
  };
  const withOwner = <T extends { owner?: AdviceFrame }>(value: T): T => {
    const owner = value.owner && current(value.owner);
    return owner === value.owner ? value : { ...value, owner };
  };
  const directives = mapSelectedCarriers(first.valence.instructionDirectives, withFrame);
  const withholding = mapSelectedCarriers(first.valence.instructionWithholding, withFrame);
  const references = mapSelectedCarriers(first.valence.instructionReferences, withFrame);
  const coordinations = mapSelectedCarriers(first.valence.instructionCoordinations, value => {
    const left = current(value.left), right = current(value.right);
    return left === value.left && right === value.right ? value : { ...value, left, right };
  });
  const supports = mapSelectedCarriers(first.valence.instructionSupports, value => {
    const next = current(value.frame), administration = value.administration && current(value.administration);
    return next === value.frame && administration === value.administration ? value :
      { ...value, frame: next, ...(value.administration ? { administration } : {}) };
  });
  const manners = mapSelectedCarriers(first.valence.instructionManners, value => {
    const next = current(value.frame), instruction = row(value.instruction);
    return next === value.frame && instruction === value.instruction ? value : { ...value, frame: next, instruction };
  });
  const instructions = mapSelectedCarriers(first.valence.instructions, row);
  let selectedSite = site;
  if (site) {
    const actionOwner = site.actionOwner && current(site.actionOwner);
    const administrationOwner = site.administrationOwner && current(site.administrationOwner);
    const preparationHeads = mapSelectedCarriers(site.preparationHeads, current);
    if (actionOwner !== site.actionOwner || administrationOwner !== site.administrationOwner ||
        preparationHeads !== site.preparationHeads) selectedSite = { ...site,
      ...(site.actionOwner ? { actionOwner } : {}), ...(site.administrationOwner ? { administrationOwner } : {}),
      ...(site.preparationHeads ? { preparationHeads } : {}) };
  }
  let selectedTemporal = temporal;
  if (temporal) {
    const clocks = mapSelectedCarriers(temporal.clocks, withOwner);
    const constraints = mapSelectedCarriers(temporal.constraints, withOwner);
    const eventAnchors = mapSelectedCarriers(temporal.eventAnchors, withOwner);
    if (clocks !== temporal.clocks || constraints !== temporal.constraints || eventAnchors !== temporal.eventAnchors)
      selectedTemporal = { ...temporal, clocks, constraints, eventAnchors };
  }
  const conditionFrames = condition && mapSelectedCarriers(condition.frames, current);
  const withholdingFrames = clinical?.withholding && mapSelectedCarriers(clinical.withholding.frames, current);
  let selection = syntax?.kind === "phrase" ? syntax.selection : undefined;
  while (selection && eventReplacements.has(selection)) {
    const next = eventReplacements.get(selection)!;
    if (next === selection) break;
    selection = next;
    changed = true;
  }
  const endpoint = <T extends { action?: AdviceFrame }>(value: T): T => {
    const action = value.action && current(value.action);
    return action === value.action ? value : { ...value, action };
  };
  const relations = mapSelectedCarriers(first.cont.instructionRelations, value => {
    const from = endpoint(value.from), to = endpoint(value.to);
    return from === value.from && to === value.to ? value : { ...value, from, to };
  });
  let selectedTechnique = technique;
  if (technique) {
    const head = current(technique.head), complement = current(technique.complement);
    const continuation = technique.continuation && current(technique.continuation);
    if (head !== technique.head || complement !== technique.complement || continuation !== technique.continuation)
      selectedTechnique = { ...technique, head, complement, ...(technique.continuation ? { continuation } : {}) };
  }
  if (!changed && events === first.cont.eventSelections) return first;
  return { ...first, head: primary === first.head.dose && selectedMethod === first.head.method ? first.head :
      { ...first.head, ...(primary !== first.head.dose ? { dose: primary } : {}),
        ...(selectedMethod !== first.head.method ? { method: selectedMethod } : {}) },
    valence: { ...first.valence, instructionActions: selected, instructionAmounts: amounts,
      instructionDirectives: directives, instructionWithholding: withholding, instructionReferences: references,
      instructionCoordinations: coordinations, instructionSupports: supports, instructionManners: manners,
      instructions, ...(site ? { site: selectedSite } : {}), ...(temporal ? { temporal: selectedTemporal } : {}) },
    cont: { ...first.cont,
      ...(condition ? { condition: conditionFrames === condition.frames ? condition : { ...condition, frames: conditionFrames! } } : {}),
      ...(clinical?.withholding ? { clinicalAdjunct: withholdingFrames === clinical.withholding.frames ? clinical :
        { ...clinical, withholding: { ...clinical.withholding, frames: withholdingFrames! } } } : {}),
      eventSelections: events,
      ...(syntax?.kind === "phrase" ? { eventSyntax: selection === syntax.selection ? syntax : { ...syntax, selection: selection! } } : {}),
      instructionRelations: relations,
      ...(technique ? { administrationTechnique: selectedTechnique } : {}) } };
}

/** Only actual authored Site tokens license nominal source coverage. */
function coordinatedSiteRange(sign: HpsgSign, expectedOwner?: AdviceFrame): TextRange | undefined {
  const site = sign.synsem.valence.site, source = site?.range;
  const boundOwner = site?.administrationOwner ?? site?.actionOwner;
  if (!site || !source || site.lateralComplement || site.lateralComplementRequired ||
      site.attachmentClass === "procedure" || expectedOwner && boundOwner &&
      selectedActionOrigin(boundOwner) !== selectedActionOrigin(expectedOwner)) return undefined;
  let hasStart = false, hasEnd = false;
  for (let i = 0; i < sign.tokens.length; i++) {
    const token = sign.tokens[i];
    if (token.sourceStart === source.start) hasStart = true;
    if (token.sourceEnd === source.end) hasEnd = true;
    if (hasStart && hasEnd) return source;
  }
  return undefined;
}

/** Return the actual trailing Course daughter of this selected Event schedule.
 * The caller still proves the owner, order of arguments and full token coverage. */
export function selectedEventCourseRange(synsem: HpsgSynsem, event: HpsgEventSelection): TextRange | undefined {
  const schedule = synsem.head.schedule, durations = synsem.valence.temporal?.durations;
  if (!durations?.length || schedule?.duration === undefined || !schedule.durationUnit ||
      schedule.attachmentClass === "procedure" || event.representation !== "schedule" ||
      (synsem.cont.eventSelections?.indexOf(event) ?? -1) < 0) return undefined;
  let range: TextRange | undefined;
  for (const daughter of durations) {
    const source = daughter.sourceRange;
    if (daughter.kind !== "duration" || daughter.phaseOrigin || daughter.treatmentOrigin ||
        daughter.followsCourse || source.start < event.source.end ||
        !schedule.sourceRanges?.some(value => value.start === source.start && value.end === source.end)) continue;
    if (range && range !== source) return undefined;
    range = source;
  }
  return range;
}

export function coordinatedTokensCovered(
  left: readonly HpsgSign["tokens"][number][], connective: readonly HpsgSign["tokens"][number][],
  right: readonly HpsgSign["tokens"][number][], span: TextRange, owners: readonly TextRange[]
): boolean {
  let found = false, firstStart = 0, lastEnd = 0;
  for (let part = 0; part < 3; part++) {
    const tokens = part === 0 ? left : part === 1 ? connective : right;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!(span.start <= token.sourceStart && token.sourceEnd <= span.end)) continue;
      if (!found) { found = true; firstStart = token.sourceStart; }
      lastEnd = token.sourceEnd;
      let covered = false;
      for (let j = 0; j < owners.length; j++) {
        const range = owners[j];
        if (range.start <= token.sourceStart && token.sourceEnd <= range.end) { covered = true; break; }
      }
      if (!covered) return false;
    }
  }
  return found && firstStart === span.start && lastEnd === span.end;
}

function coordinatedSiteNominal(
  argument: AdviceArgument, siteCoordination: boolean, ownSite: TextRange | undefined,
  link: TextRange, coordinatedAmount: TextRange | undefined, locativeGovernor: AdviceRelation | undefined,
  left: HpsgSign, connective: HpsgSign, right: HpsgSign,
  ownAmount: TextRange | undefined, rightSite: TextRange | undefined
): boolean {
  return Boolean(siteCoordination && argument.span &&
    argument.span.start <= ownSite!.start && coordinatedAmount!.end <= argument.span.end &&
    (argument.relation
      ? argument.relation === locativeGovernor && coordinatedTokensCovered(
        left.tokens, connective.tokens, right.tokens, argument.span, [ownSite!, link, coordinatedAmount!])
      // The actual conjunction exhausts this direct Site/Amount nominal.
      : ownAmount && rightSite && argument.span.start <= ownAmount.start && rightSite.end <= argument.span.end &&
        ownAmount.end <= link.start && link.end <= rightSite.start && coordinatedTokensCovered(
          left.tokens, connective.tokens, right.tokens, argument.span,
          [ownSite!, ownAmount, link, rightSite, coordinatedAmount!])));
}

/** A necessary argument shape only; the selected daughters still prove coverage. */
/** A closed selected relation choice retains each governor in its actual
 * Event daughters; its one authored Time has no single summary relation. */
function coordinatedRelationChoice(
  argument: AdviceArgument, isDisjunction: boolean, events: readonly HpsgEventSelection[]
): boolean {
  return Boolean(
    argument.role === AdviceArgumentRole.Time && argument.relation && argument.span &&
    isDisjunction &&
    events.some(event => event.kind === "relation-coordination" && event.coordination === "disjunction" &&
      event.timing!.schedule.eventAlternatives?.length &&
      event.source.start <= argument.span!.start && argument.span!.start < event.source.end &&
      event.timing!.arguments.some(time => time.authoredPhrase &&
        time.span?.start === event.source.start && time.span.end === event.source.end) &&
      event.daughters.some(daughter => daughter.nominal.kind === "event" && daughter.nominal.event &&
        daughter.relation === argument.relation)));
}

/** A preceding direct Object belongs to the same lexical occurrence as
 * its independently selected Amount. Preserve the exact nominal edge. */
export function selectedDoseObjectEnd(frame: AdviceFrame, amount: AdviceArgument): number | undefined {
  const selection = intrinsicActionDirective(frame)?.directDoseNominal;
  return selection?.amount === amount ? selection.object.span?.end : undefined;
}

/** A head already extended beyond its Method can receive the adjacent
 * Amount. The native join must still match the covered left daughter and
 * the pending Action that selected this Amount. */
export function coveredDoseComplementEnd(frame: AdviceFrame, amount: AdviceArgument,
  previousEnd: number | undefined): number | undefined {
  if (previousEnd === undefined || !amount.span || frame.span.end < amount.span.end) return;
  const head = intrinsicActionDirective(frame)?.head;
  if (head && head.end < previousEnd) return previousEnd;
}

/** The lexical Amount is contained in a larger, single measured noun.
 * The original nominal construction and its waiting head share this test. */
export function nominalContainsSelectedAmount(nominal: AdviceArgument, amount: AdviceArgument): boolean {
  const extent = nominal.span, span = amount.span;
  return !nominal.relation && !!extent && !!span && !!nominal.quantity && !!amount.quantity &&
    measuredParticipantRole(nominal.role) &&
    extent.start <= span.start && span.end <= extent.end && (extent.start < span.start || span.end < extent.end) &&
    equalStructuredValues(nominal.quantity, amount.quantity);
}

/** A measured Method can preserve a declared nominal while another
 * deduction skips its interior source. That deduction does not own the
 * selected Object merely because it selected its later Amount. */
export function owesSelectedMeasuredNominal(sign: HpsgSign, tokens: readonly Token[]): boolean {
  if (sign.consumedTokenIndices.length >= sign.span.end - sign.span.start) return false;
  const { head, valence } = sign.synsem, binding = head.dose?.actionBinding;
  const amount = binding?.argument;
  const owner = valence.instructionActions?.length === 1 ? valence.instructionActions[0] : undefined;
  if (!binding || binding.nominal || binding.administration || binding.preparation || !amount?.span ||
      amount.role !== AdviceArgumentRole.Amount || !head.method || !owner || owner.polarity || owner.modality ||
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(owner) || !selectedActionOwnsMethod(owner, head.method)) return false;
  const start = amount.span.start;
  const coverage = sign.consumedTokenIndices;
  for (const argument of owner.args) {
    const range = argument.span;
    if (!range || range.start >= start || range.end !== amount.span.end ||
        !nominalContainsSelectedAmount(argument, amount)) continue;
    let at = 0;
    for (let index = sign.span.start; index < sign.span.end; index++) {
      const token = tokens[index];
      while (at < coverage.length && coverage[at] < index) at++;
      if (token.sourceStart >= start) break;
      if (range.start <= token.sourceStart && token.sourceEnd <= start &&
          token.kind !== LexKind.Separator && coverage[at] !== index) return true;
    }
  }
  return false;
}

const pairedMeasuredNominals = new WeakSet<HpsgSign>();
export function registerPairedMeasuredNominal(sign: HpsgSign): void {
  pairedMeasuredNominals.add(sign);
}
export function isSelectedPairedMeasuredNominal(sign: HpsgSign): boolean {
  return pairedMeasuredNominals.has(sign);
}

/** Keep the actual Amount and Method extents on their original measured nominal. */
export function selectedMeasuredAmountNominal(sign: HpsgSign):
  { extent: TextRange; headEnd: number } | undefined {
  const { head: selected, valence, cont } = sign.synsem;
  const dose = selected.dose, binding = dose?.actionBinding, nominal = binding?.nominal;
  const amount = binding?.argument, span = amount?.span;
  if (!binding || binding.preparation || binding.administration ||
      amount?.role !== AdviceArgumentRole.Amount || !span || !amount.quantity) return;
  const start = sign.tokens[0]?.sourceStart, end = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  const head = intrinsicActionDirective(binding.frame)?.head;
  if (!head || head.end > start) return;
  const extent = nominal?.span;
  if (pairedMeasuredNominals.has(sign) && head.end === start && start < span.start && span.end < end)
    return { extent: { start, end }, headEnd: head.end };
  if (sign.type === "head-complement-phrase" && extent && nominal?.quantity &&
      extent.start === start && extent.end === end && extent.start <= span.start && span.end <= extent.end &&
      binding.frame.args.indexOf(nominal) >= 0 && equalStructuredValues(nominal.quantity, amount.quantity))
    return { extent, headEnd: head.end };
  // A registered nominal marker contributes provenance, not another
  // Amount or a coordinator. Both receivers observe the very same daughter.
  const rule = sign.construction, amounts = valence.instructionAmounts;
  if (sign.type === "head-marker-phrase" && rule?.kind === "head-marker" && rule.operation === "unify" &&
      rule.headSide === "right" && rule.leftType === "connector-sign" && rule.rightType === "dose-sign" &&
      !cont.coordinationMarker && !valence.instructionActions?.length &&
      amounts?.length === 1 && amounts[0].dose === dose && start < span.start && span.end === end)
    return { extent: { start, end }, headEnd: head.end };
}

/** The Object repeats the selected Amount without a separate typed noun.
 * Its opaque residue stays in the frame until actual daughters own every token. */
export function provisionalAmountObject(
  binding: NonNullable<HpsgDoseFeature["actionBinding"]>, argument: AdviceArgument
): boolean {
  const amount = binding.argument;
  return !binding.preparation && !binding.administration &&
    amount.role === AdviceArgumentRole.Amount && argument.role === AdviceArgumentRole.Object &&
    !!amount.quantity && argument.quantity === amount.quantity && !argument.relation &&
    !!amount.span && argument.span?.start === amount.span.start && amount.span.end < argument.span.end &&
    unannotatedCoordinatedArgument(argument);
}

function candidateCoordinatedArgument(
  argument: AdviceArgument, isDisjunction: boolean, link: TextRange, relationChoice: boolean,
  binding?: NonNullable<HpsgDoseFeature["actionBinding"]>
): boolean {
  const span = argument.span;
  if (!span) return false;
  const nominal = argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme;
  const disjunctiveTime = argument.role === AdviceArgumentRole.Time && isDisjunction &&
    span.start < link.start && link.end < span.end;
  const maybeActivity = argument.role === AdviceArgumentRole.Activity &&
    span.start < link.start && link.end < span.end &&
    (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After);
  if (!nominal && !disjunctiveTime && !maybeActivity && !relationChoice) return false;
  if (!argument.quantity) return unannotatedCoordinatedArgument(argument);
  return !!binding && !isDisjunction && !binding.nominal &&
    span.start < link.start && link.end < span.end && provisionalAmountObject(binding, argument);
}

/** A lexical Time can keep its display while its selected Event uses
 * a timing code. Require the same event and preserve every other
 * field, including the source span and provider coding. */
export function sameCoordinatedTime(time: AdviceArgument, argument: AdviceArgument): boolean {
  if (time.normalized === argument.normalized) return equalStructuredValues(time, argument);
  return !!time.normalized && time.normalized === argumentEventTiming(argument) &&
    equalStructuredValues(time, { ...argument, normalized: time.normalized });
}

export function unannotatedCoordinatedArgument(argument: AdviceArgument): boolean {
  return !(argument.conceptId || argument.coding || argument.codings?.length || argument.components?.length ||
    argument.i18n || argument.medicationReferenceI18n || argument.authoredPhrase ||
    argument.sourceRelationCoding || argument.relationAlternatives?.length || argument.administrationSiteReference ||
    argument.administrationTargetCount !== undefined || argument.sourceId !== undefined || argument.sourceExtensions?.length);
}


/** An exact measured Event owns its own lexical quantity, before the
 * governor or following the nominal. A provisional Duration can have
 * inherited the governor of a different conjunct on the shared Action. */
function selectedOffsetArgument(
  argument: AdviceArgument, part: HpsgEventSelection["daughters"][number], tokens: HpsgSign["tokens"]
): boolean {
  const amount = part.quantity, span = argument.span, quantity = argument.quantity;
  if (argument.role !== AdviceArgumentRole.Duration || !span || !quantity ||
      argument.relation !== AdviceRelation.Before && argument.relation !== AdviceRelation.After ||
      !part.nominal.event || part.unresolved || !amount || amount.bound || amount.comparator || amount.ranged ||
      quantity.value !== amount.value || quantity.unit !== amount.unit || quantity.comparator ||
      quantity.comparatorElement || quantity.comparatorExtensions?.length || quantity.fieldMetadata ||
      quantity.range || !unannotatedCoordinatedArgument(argument)) return false;
  const start = amount.next > part.nominal.end ? part.nominal.end : part.start;
  return tokens.find(token => token.index === start)?.sourceStart === span.start &&
    tokens.find(token => token.index === amount.next - 1)?.sourceEnd === span.end;
}

// A coordinated schedule may distribute identical lexical arguments over
// multiple members. Require the same Amount and actual argument objects.
// A provisional Activity also needs complete coverage of its nominal tail.
export function sharedEventArguments(
  left: HpsgSign, right: HpsgSign, connector: HpsgSign
): readonly AdviceArgument[] | undefined {
  const first = left.synsem, second = right.synsem, method = first.head.method;
  const binding = first.head.dose?.actionBinding, other = second.head.dose?.actionBinding;
  const marker = connector.synsem.cont.coordinationMarker, link = marker?.sourceRange;
  if (!binding || !other || binding.preparation || other.preparation || other.argument !== binding.argument ||
      !method || method !== second.head.method || marker?.coordination !== "conjunction" || !link ||
      first.cont.eventSelections?.length !== 1 || second.cont.eventSelections?.length !== 1) return undefined;
  const a = first.cont.eventSelections[0], b = second.cont.eventSelections[0];
  if (a.owner !== binding.frame || b.owner !== other.frame || !a.timing || !b.timing ||
      a.representation !== "schedule" || b.representation !== "schedule" ||
      a.daughters.length !== 1 || b.daughters.length !== 1 || a.source.end > link.start || b.source.start < link.end ||
      !a.daughters[0].nominal.event || !b.daughters[0].nominal.event ||
      a.daughters[0].unresolved || b.daughters[0].unresolved ||
      !a.timing.arguments.some(arg => binding.frame.args.indexOf(arg) >= 0) ||
      !b.timing.arguments.some(arg => other.frame.args.indexOf(arg) >= 0)) return undefined;
  const head = a.daughters[0], next = b.daughters[0];
  const args = binding.frame.args;
  const duration = args.find(arg => arg.role === AdviceArgumentRole.Duration &&
    other.frame.args.indexOf(arg) >= 0 && (selectedOffsetArgument(arg, head, left.tokens) ||
      selectedOffsetArgument(arg, next, right.tokens)));
  if (!head.quantity || head.quantity.bound || head.quantity.comparator || head.quantity.ranged ||
      !head.relation) return duration ? [duration] : [];
  // The left Event may already have discharged the provisional Activity
  // on a preceding join. Its sibling can still carry the same lexical head.
  const activity = other.frame.args.find(arg => arg.role === AdviceArgumentRole.Activity &&
    arg.relation === head.relation && candidateCoordinatedArgument(arg, false, link, false));
  if (!activity?.span || args.indexOf(activity) < 0 && selectedActionOrigin(binding.frame) !== selectedActionOrigin(other.frame) ||
      left.tokens.find(token => token.index === head.nominal.start)?.sourceStart !== activity.span.start)
    return duration ? [duration] : [];
  const ranges = [a.source, link, b.source];
  if (activity.span.end !== b.source.end) {
    const course = selectedEventCourseRange(second, b);
    if (course?.end !== activity.span.end) return duration ? [duration] : [];
    ranges.push(course);
  }
  if (!coordinatedTokensCovered(left.tokens, connector.tokens, right.tokens, activity.span, ranges))
    return duration ? [duration] : [];
  return duration ? [duration, activity] : [activity];
}

/** A selected relation-choice head owns this provisional, untyped Time.
 * Actual nominal arguments and annotated/unknown facts are not discharged. */
export function selectedEventChoiceHeadArgument(
  argument: AdviceArgument, event: HpsgEventSelection, tokens: HpsgSign["tokens"],
  selected: HpsgSynsem, owner: AdviceFrame
): boolean {
  const span = argument.span;
  if (!span || !event.timing || !coordinatedRelationChoice(argument, true, [event]) ||
      !candidateCoordinatedArgument(argument, true, event.source, true) ||
      event.daughters.some(daughter => daughter.unresolved)) return false;
  if (event.alternativeDaughters?.length &&
      event.daughters.every(daughter => span.end <= tokens[daughter.nominal.start].sourceStart)) return true;
  // A provisional Time may cover the rest of the choice and its Course.
  // Never discharge an uncovered token or a different governor's bound.
  if (event.owner !== owner || event.timing.schedule.eventAlternatives !== selected.head.schedule?.eventAlternatives ||
      span.end <= event.source.end) return false;
  const course = selectedEventCourseRange(selected, event);
  return !!course && span.end === course.end && tokens[event.end]?.sourceStart === course.start;
}

function coordinatedDoseOwner(
  dose: HpsgDoseFeature | undefined, origin: AdviceFrame, frame: AdviceFrame
): HpsgDoseFeature | undefined {
  const value = dose?.actionBinding;
  if (!dose || !value) return dose;
  const prepared = selectedActionOrigin(value.frame) === origin ? frame : value.frame;
  const administration = value.administration && selectedActionOrigin(value.administration) === origin
    ? frame : value.administration;
  return prepared === value.frame && administration === value.administration ? dose : {
    ...dose, actionBinding: { ...value, frame: prepared, administration }
  };
}

function coordinatedSynsemOwner(
  synsem: HpsgSynsem, firstDose: HpsgDoseFeature | undefined, primaryDose: HpsgDoseFeature | undefined,
  origin: AdviceFrame, frame: AdviceFrame
): HpsgSynsem {
  const dose = synsem.head.dose === firstDose ? primaryDose : coordinatedDoseOwner(synsem.head.dose, origin, frame);
  let amounts: HpsgInstructionAmount[] | undefined;
  const previousAmounts = synsem.valence.instructionAmounts;
  if (previousAmounts) for (let index = 0; index < previousAmounts.length; index++) {
    const member = previousAmounts[index];
    const selected = (member.dose === firstDose ? primaryDose : coordinatedDoseOwner(member.dose, origin, frame))!;
    if (selected !== member.dose) {
      amounts ??= previousAmounts.slice();
      amounts[index] = { ...member, dose: selected };
    }
  }
  let directives: HpsgInstructionDirective[] | undefined;
  const previousDirectives = synsem.valence.instructionDirectives;
  if (previousDirectives) for (let index = 0; index < previousDirectives.length; index++) {
    const directive = previousDirectives[index];
    if (directive.frame !== frame && selectedActionOrigin(directive.frame) === origin) {
      directives ??= previousDirectives.slice();
      directives[index] = { ...directive, frame };
    }
  }
  return dose === synsem.head.dose && !amounts && !directives ? synsem : {
    ...synsem, head: dose === synsem.head.dose ? synsem.head : { ...synsem.head, dose },
    valence: !amounts && !directives ? synsem.valence : { ...synsem.valence,
      ...(amounts ? { instructionAmounts: amounts } : {}),
      ...(directives ? { instructionDirectives: directives } : {}) }
  };
}

/** Actual coordinated complements disambiguate provisional argument spans.
 * Only these selected Clock/Event/Amount/link daughters can discharge their tokens. */
export function selectCoordinatedAdministrationComplements(
  left: HpsgSign, right: HpsgSign, connective: HpsgSign,
  sourceText?: (start: number, end: number) => string
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const first = left.synsem, second = right.synsem, method = first.head.method;
  const binding = first.head.dose?.actionBinding, actions = first.valence.instructionActions;
  const marker = connective.synsem.cont.coordinationMarker;
  if (!method?.sourceRange || method.headClass === "procedure" || !actions?.length || !marker) return undefined;
  // An exact clock can select a primary action even without an Amount.
  // The bare alternative discharges the same provisional Time.
  const point = !first.head.dose && marker.coordination === "disjunction" && !marker.implicit &&
    !second.head.dose && !second.head.method && !second.valence.instructionActions?.length &&
    second.head.schedule?.timeOfDay?.length && first.valence.temporal?.clocks?.[0];
  // A fronted Clock can lie in the preceding Action's provisional
  // lexical extent. Its actual Method recipient and delimiter determine
  // which Time to discharge, even when neither Method has an Amount.
  const next = second.head.method, cue = marker.sourceRange;
  const fronted = marker.implicit && cue && next?.sourceRange && actions.length === 1 &&
    method.sourceRange.end <= cue.start && actions[0].span.end > cue.end &&
    second.valence.temporal?.clocks?.find(clock =>
      cue.end <= clock.sourceRange.start && clock.sourceRange.end <= next.sourceRange!.start &&
      (clock.owner ? selectedActionOwnsMethod(clock.owner, next) : clock.selectedScope === "administration"));
  const frontedTime = fronted && actions[0].args.find(arg => arg.span && !arg.quantity && !arg.clockAlternatives?.length &&
    isClockTimeArgument(arg) && unannotatedCoordinatedArgument(arg) &&
    fronted.sourceRange.start <= arg.span.start && arg.span.end <= fronted.sourceRange.end &&
    fronted.values.some(value => value === arg.normalized));
  const head = binding ? binding.administration ?? binding.frame : frontedTime ? actions[0] :
    point && point.selectedScope === "administration" && !point.relation && point.owner;
  if (!head) return undefined;
  const origin = selectedActionOrigin(head);
  let index = -1;
  for (let i = 0; i < actions.length; i++) {
    if (selectedActionOrigin(actions[i]) === origin) { index = i; break; }
  }
  if (index < 0 || actions[index].polarity === AdvicePolarity.Negate) return undefined;
  const originalOwner = actions[index], link = marker.sourceRange;
  let owner = originalOwner;
  if (!link || !selectedActionOwnsMethod(owner, method)) return undefined;
  const rightBinding = second.head.dose?.actionBinding;
  const sameHead = binding && second.head.method === method && !second.valence.instructionActions?.length &&
    rightBinding && rightBinding.argument === binding.argument &&
    selectedActionOrigin(rightBinding.administration ?? rightBinding.frame) === origin;
  const isDisjunction = marker.coordination === "disjunction";
  const separateDose = !!binding && (isDisjunction || marker.coordination === "conjunction") &&
    right.consumedTokenIndices.length === right.span.end - right.span.start &&
    !marker.implicit &&
    second.head.dose?.unit && !second.head.dose.defaulted && !second.valence.instructionActions?.length &&
    second.valence.temporal?.doseRanges?.length === 1 && second.valence.temporal.doseRanges[0].start >= link.end;
  // The first Event can have discharged the entire provisional Object
  // before coordination. In that case the original Action span still
  // reaches across the second Amount. Require full coverage below.
  const priorObject = separateDose && owner.args.length === 1 && owner.args[0] === binding.argument &&
    owner.span.end > link.end && origin.args.some(a => a.role === AdviceArgumentRole.Object &&
      a.span?.start === binding.argument.span?.start && a.span?.end === owner.span.end &&
      !a.quantity && unannotatedCoordinatedArgument(a));
  // A duration can close all arguments of this Action while its
  // provisional span still covers a further measured position.
  const localBound = separateDose && owner.span.end > link.end &&
    first.valence.temporal?.durations?.length === 1 &&
    owner.args.every(a => a.span && a.span.end <= link.start) &&
    owner.args.find(a => a.role === AdviceArgumentRole.Duration);
  if (!sameHead && !priorObject && !localBound && !frontedTime) {
    let candidate = false;
    for (const argument of owner.args) {
      if (separateDose && argument.role === AdviceArgumentRole.Time && argument.span && argument.span.start >= link.end ||
          candidateCoordinatedArgument(argument, isDisjunction, link,
          isDisjunction && argument.role === AdviceArgumentRole.Time && Boolean(argument.relation), binding)) {
        candidate = true; break;
      }
    }
    if (!candidate) return undefined;
  }
  const clocks: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"]>[number][] = [];
  const firstClocks = first.valence.temporal?.clocks;
  if (firstClocks) for (let i = 0; i < firstClocks.length; i++) {
    const clock = firstClocks[i];
    if (clock.sourceRange.end <= link.start && clock.selectedScope === "administration" &&
        (!clock.owner || selectedActionOrigin(clock.owner) === origin)) clocks.push(clock);
  }
  const events: HpsgEventSelection[] = [];
  const firstEvents = first.cont.eventSelections;
  if (firstEvents) for (let i = 0; i < firstEvents.length; i++) {
    const event = firstEvents[i];
    if (event.timing && event.source.end <= link.start && event.representation === "schedule" &&
        event.owner && selectedActionOrigin(event.owner) === origin) events.push(event);
  }
  const actualTime: AdviceArgument[] = [];
  for (const clock of clocks) for (const argument of clock.arguments ?? []) actualTime.push(argument);
  for (const event of events) for (const argument of event.timing!.arguments) actualTime.push(argument);
  // The right Activity may still await this OR mother's inherited head.
  // Its complete timing daughter supplies source coverage; join closes ownership.
  const rightEvents: HpsgEventSelection[] = [];
  const secondEvents = second.cont.eventSelections;
  if (secondEvents) for (let i = 0; i < secondEvents.length; i++) {
    const event = secondEvents[i];
    if (event.timing && (event.representation === "schedule" || !event.owner)) rightEvents.push(event);
  }
  // The shared Amount is this head's antecedent, not authored right coverage.
  const rightAmount = sameHead ? undefined : rightBinding?.argument.span;
  const rightRanges: TextRange[] = [];
  if (rightAmount) rightRanges.push(rightAmount);
  else for (const range of second.valence.temporal?.doseRanges ?? []) rightRanges.push(range);
  const route = second.head.route;
  const explicitRoute = separateDose && route?.code && route.code === first.head.route?.code &&
    route.sourceRange && route.sourceRange.start >= link.end ? route.sourceRange : undefined;
  const secondClocks = second.valence.temporal?.clocks;
  if (secondClocks) for (let i = 0; i < secondClocks.length; i++) rightRanges.push(secondClocks[i].sourceRange);
  for (let i = 0; i < rightEvents.length; i++) rightRanges.push(rightEvents[i].source);
  // Preserve source order: all Clock/Event ranges precede their argument spans.
  if (secondClocks) for (let i = 0; i < secondClocks.length; i++) {
    for (const argument of secondClocks[i].arguments ?? []) if (argument.span) rightRanges.push(argument.span);
  }
  for (let i = 0; i < rightEvents.length; i++) {
    for (const argument of rightEvents[i].timing!.arguments) if (argument.span) rightRanges.push(argument.span);
  }
  if (!rightRanges.length) return undefined;
  for (let i = 0; i < rightRanges.length; i++) if (rightRanges[i].start < link.end) return undefined;
  // The actual inherited-head Event selects this exact Immediate occurrence as
  // its zero-offset modifier. It has no governor of its own; the meal retains
  // its selected Before/After relation and the lexical head remains the origin.
  if (sameHead && owner.args.indexOf(binding.argument) >= 0) {
    for (const event of rightEvents) {
      if (event.representation !== "schedule") continue;
      for (const daughter of event.daughters) {
        const immediate = daughter.immediateSource;
        if (!immediate || !daughter.nominal.event || daughter.quantity?.minutes !== 0) continue;
        for (const argument of owner.args) {
          if (argument.role !== AdviceArgumentRole.Time || !argument.relation ||
              argument.span?.start !== immediate.start || argument.span.end !== immediate.end ||
              argument.conceptId !== "immediacy" && argumentEventTiming(argument) !== EventTiming.Immediate) continue;
          owner = selectActionArgument(owner, { ...argument, relation: undefined });
        }
      }
    }
  }
  const ownSite = coordinatedSiteRange(left, owner), ownAmount = binding?.argument.span;
  const coordinatedAmount = second.head.dose?.unit ? rightAmount ??
    (second.valence.temporal?.doseRanges?.length === 1 ? second.valence.temporal.doseRanges[0] : undefined) : undefined;
  const siteCoordination = ownSite && coordinatedAmount &&
    marker.coordination === "conjunction" &&
    !marker.implicit && ownSite.end <= link.start &&
    link.end <= coordinatedAmount.start;
  // Two independently authored Amounts and their connective can exhaust a
  // provisional Object. A local bare Time is optional; only its actual
  // recipient can contribute coverage. Never discard residual wording.
  const anchors = first.valence.temporal?.eventAnchors;
  const anchor = anchors?.length === 1 ? anchors[0] : undefined;
  const localAnchor = anchor?.bare && !anchor.relation && anchor.selectedScope === "administration" &&
    anchor.owner && selectedActionOrigin(anchor.owner) === origin && ownAmount &&
    ownAmount.end <= anchor.sourceRange.start && anchor.sourceRange.end <= link.start ? anchor.sourceRange : undefined;
  const bareObject = separateDose && ownAmount && coordinatedAmount &&
    owner.args.find(a => {
      if (a.role !== AdviceArgumentRole.Object || a.relation || a.quantity || !a.span ||
          a.span.end !== coordinatedAmount.end || !unannotatedCoordinatedArgument(a)) return false;
      const amount = a.span.start === ownAmount.start ? ownAmount : introducedAmountRange(left, ownAmount);
      return a.span.start === amount.start && coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens,
        a.span, localAnchor ? [amount, localAnchor, link, coordinatedAmount] : [amount, link, coordinatedAmount]);
    });
  if (!actualTime.length && !siteCoordination && !localBound && !bareObject && !frontedTime) return undefined;
  const rightSite = coordinatedSiteRange(right);
  const ranges: TextRange[] = [];
  for (let i = 0; i < clocks.length; i++) ranges.push(clocks[i].sourceRange);
  for (let i = 0; i < events.length; i++) ranges.push(events[i].source);
  if (explicitRoute && ownAmount) {
    ranges.push(ownAmount, explicitRoute);
    for (const range of first.head.route?.sourceRanges ?? [])
      if (range.start >= ownAmount.end && range.end <= link.start) ranges.push(range);
  }
  ranges.push(link);
  for (let i = 0; i < rightRanges.length; i++) ranges.push(rightRanges[i]);
  if (rightSite && rightSite.start >= link.end) ranges.push(rightSite);
  const rightAnchors = second.valence.temporal?.eventAnchors;
  if (rightAnchors) for (let i = 0; i < rightAnchors.length; i++) {
    const anchor = rightAnchors[i];
    if (anchor.selectedScope !== "administration" || !(anchor.sourceRange.start >= link.end)) continue;
    let hasStart = false, hasEnd = false;
    for (let t = 0; t < right.tokens.length; t++) {
      const token = right.tokens[t];
      if (token.sourceStart === anchor.sourceRange.start) hasStart = true;
      if (token.sourceEnd === anchor.sourceRange.end) hasEnd = true;
      if (hasStart && hasEnd) { ranges.push(anchor.sourceRange); break; }
    }
  }
  // A weekday can be the Object of a provisional governor while
  // the final Time argument names the other measured recipient's day.
  const day = separateDose && events.length === 1 && rightEvents.length === 1 ? scheduledWeekday(first) : undefined;
  const nextDay = day && scheduledWeekday(second);
  const weekdayTime = day && nextDay && events[0].source.end <= day.start && day.end <= link.start &&
    rightEvents[0].source.start >= link.end && rightEvents[0].source.end <= nextDay.start &&
    second.head.schedule?.dayOfWeek?.length === 1 &&
    owner.args.find(a => a.role === AdviceArgumentRole.Time && a.span?.start === nextDay.start &&
      a.span.end === nextDay.end && a.relation === AdviceRelation.On && !a.quantity &&
      unannotatedCoordinatedArgument(a) && a.normalized === second.head.schedule?.dayOfWeek?.[0]);
  const nextBounds = second.valence.temporal?.durations;
  const trailing = separateDose && coordinatedAmount && clocks.length === 1 && secondClocks?.length === 1 &&
    secondClocks[0].selectedScope === "administration" && !secondClocks[0].owner &&
    secondClocks[0].sourceRange.start >= coordinatedAmount.end && nextBounds?.length === 1 &&
    nextBounds[0].kind === "duration" && nextBounds[0].sourceRange.start >= secondClocks[0].sourceRange.end &&
    nextBounds[0].sourceRange.end === owner.span.end ? nextBounds[0].sourceRange : undefined;
  const locativeGovernor = first.valence.site?.locativeGovernor;
  let boundAnchor: AdviceArgument | undefined;
  const discharged: AdviceArgument[] = [];
  for (let i = 0; i < owner.args.length; i++) {
    const argument = owner.args[i];
    if (argument === bareObject || argument === frontedTime) {
      discharged.push(argument);
      continue;
    }
    // An exact Clock and its signed course exhaust this provisional
    // Time only when every intervening token belongs to the pair.
    if (trailing && ownAmount && argument.role === AdviceArgumentRole.Time && argument.span &&
        argument.span.end === trailing.end && !argument.quantity && unannotatedCoordinatedArgument(argument) &&
        secondClocks?.[0].arguments?.some(time => time.role === argument.role &&
          time.span?.start === argument.span!.start && time.relation === argument.relation &&
          time.span.end === secondClocks[0].sourceRange.end) &&
        coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens,
          { start: ownAmount.start, end: trailing.end }, ranges.concat(ownAmount, trailing))) {
      discharged.push(argument);
      continue;
    }
    // Binding the first Event can already have consumed the Object
    // crossing the coordinator while its final weekday still points at
    // this Action. Both selected weekday constraints must survive.
    if (day && weekdayTime === argument && binding && ownAmount && owner.args.length === 2 && owner.args.indexOf(binding.argument) >= 0 &&
        origin.args.some(a =>
        a.role === AdviceArgumentRole.Object && !a.quantity && unannotatedCoordinatedArgument(a) &&
        a.span?.start === ownAmount.start && a.span.end > link.end && a.span.end <= argument.span!.start &&
        coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens, a.span, ranges.concat(ownAmount, day)))) {
      discharged.push(argument);
      continue;
    }
    // Binding the first Event can already have consumed the provisional
    // nominal crossing the conjunction. Its trailing Time belongs to the
    // second Dose only if its selected Event supplies precisely that argument
    // and the coordinated daughters account for the entire intervening source.
    if (separateDose && (events.length || bareObject) && coordinatedAmount && argument.role === AdviceArgumentRole.Time &&
        argument.span && coordinatedAmount.end <= argument.span.start && !argument.quantity &&
        rightEvents.some(event => event.representation === "schedule" && event.timing!.arguments.some(time =>
          time.role === argument.role && time.relation === argument.relation &&
          time.span?.start === argument.span!.start && time.span?.end === argument.span!.end &&
          (unannotatedCoordinatedArgument(argument) || sameCoordinatedTime(time, argument))))) {
      const coverage = rightRanges.slice();
      if (explicitRoute) coverage.push(explicitRoute);
      for (const manner of second.valence.instructionManners ?? []) {
        if (manner.argument.span && selectedActionOrigin(manner.frame) === origin)
          coverage.push(manner.argument.span);
      }
      if (coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens,
          { start: coordinatedAmount.start, end: argument.span.end }, coverage)) {
        discharged.push(argument); continue;
      }
    }
    // A bare Event can realize that same Time without a governor.
    // Retain the actual lexical argument on its selected anchor.
    if (separateDose && (events.length || bareObject) && coordinatedAmount && argument.role === AdviceArgumentRole.Time &&
        argument.span && argument.span.start >= coordinatedAmount.end && !argument.quantity &&
        !argument.relation && !boundAnchor && rightAnchors?.length === 1) {
      const anchor = rightAnchors[0];
      if (anchor.bare && !anchor.owner && !anchor.relation && !anchor.lexicalArgument &&
          anchor.selectedScope === "administration" && anchor.sourceRange.start === argument.span.start &&
          anchor.sourceRange.end === argument.span.end && anchor.event === argumentEventTiming(argument) &&
          coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens,
            { start: coordinatedAmount.start, end: argument.span.end }, [coordinatedAmount, anchor.sourceRange])) {
        discharged.push(argument);
        boundAnchor = argument;
        continue;
      }
    }
    const relationChoice = coordinatedRelationChoice(argument, isDisjunction, events);
    if (!candidateCoordinatedArgument(argument, isDisjunction, link, relationChoice, binding)) continue;
    const span = argument.span!;
    // A selected registered Event can close a provisional Activity at this
    // same governor/nominal occurrence. Its remaining source must belong to
    // the actual coordinated daughters, never an unknown Activity residue.
    if (argument.role === AdviceArgumentRole.Activity) {
      let coordinatedActivity = false;
      for (let e = 0; e < events.length && !coordinatedActivity; e++) {
        const event = events[e];
        if (event.daughters.length !== 1 || event.daughters[0].nominal.kind !== "event" ||
            event.daughters[0].relation !== argument.relation) continue;
        for (const time of event.timing!.arguments) {
          if (time.span?.start === span.start && time.span.end <= link.start && time.relation === argument.relation) {
            coordinatedActivity = true; break;
          }
        }
      }
      if (!coordinatedActivity) continue;
    }
    const nominal = argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme;
    // This locative nominal is exhausted by the actual Site, AND and a
    // separate medication Amount. Its governor belongs to the selected Site.
    if (nominal && coordinatedSiteNominal(argument, Boolean(siteCoordination), ownSite, link, coordinatedAmount,
        locativeGovernor, left, connective, right, ownAmount, rightSite)) {
      discharged.push(argument); continue;
    }
    // A local weekday can start the provisional Object before a
    // separately measured Event. Retain it on the first recipient.
    if (nominal && day && events[0].source.end <= day.start && !nextDay && argument.relation === AdviceRelation.On && !argument.quantity &&
        span.start === day.start && day.end <= link.start && span.end === rightEvents[0].source.end &&
        span.end === owner.span.end && unannotatedCoordinatedArgument(argument) &&
        coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens, span, ranges.concat(day))) {
      discharged.push(argument);
      continue;
    }
    if (nominal && day && weekdayTime && argument.relation === weekdayTime.relation && !argument.quantity &&
        span.start === day.start && span.end > link.end && coordinatedTokensCovered(
          left.tokens, connective.tokens, right.tokens, span, ranges.concat(day))) {
      discharged.push(argument, weekdayTime);
      continue;
    }
    // A measured Object needs both explicit Site/Amount pairs, not just a Time.
    if (argument.quantity) continue;
    // These two actual complements exhaust the same provisional direct nominal.
    // Its authored Site and Amount remain in their selected typed daughters.
    if (nominal && !argument.relation && ownSite && ownAmount &&
        span.start <= ownSite.start && ownSite.end <= span.end &&
        span.start <= ownAmount.start && ownAmount.end <= span.end &&
        coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens, span, [ownSite, ownAmount])) {
      discharged.push(argument); continue;
    }
    let overlapsTime = false;
    if (!relationChoice) for (const time of actualTime) {
      if (time.span && overlaps(time.span, span) && (!argument.relation || time.relation === argument.relation)) {
        overlapsTime = true; break;
      }
    }
    if ((relationChoice || overlapsTime) && coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens, span, ranges))
      discharged.push(argument);
  }
  const firstBound = localBound ? first.valence.temporal?.durations?.[0] : undefined;
  const bounded = localBound && ownAmount && firstBound?.kind === "duration" &&
    firstBound.sourceRange.start === localBound.span?.start && firstBound.sourceRange.end === localBound.span.end &&
    (nextBounds?.length ? nextBounds.length === 1 && nextBounds[0].kind === "duration" &&
      nextBounds[0].sourceRange.start >= link.end && nextBounds[0].sourceRange.end === owner.span.end :
      secondClocks?.some(c => c.selectedScope === "administration" && c.sourceRange.end === owner.span.end));
  if (bounded) {
    ranges.push(ownAmount, firstBound.sourceRange);
    if (nextBounds?.length) ranges.push(nextBounds[0].sourceRange);
  }
  const covered = ownAmount && (priorObject && explicitRoute && events.length && rightEvents.length || bounded) &&
    coordinatedTokensCovered(left.tokens, connective.tokens, right.tokens,
      { start: ownAmount.start, end: owner.span.end }, ranges);
  if (!discharged.length && owner === originalOwner && !covered) return undefined;
  let selectedSite: TextRange | undefined;
  for (let i = 0; i < discharged.length; i++) {
    if (coordinatedSiteNominal(discharged[i], Boolean(siteCoordination), ownSite, link, coordinatedAmount,
        locativeGovernor, left, connective, right, ownAmount, rightSite)) { selectedSite = ownSite; break; }
  }
  let frame = owner;
  if (discharged.length || covered) {
    const toDrop: AdviceArgument[] = [];
    for (let i = 0; i < owner.args.length; i++) {
      const argument = owner.args[i];
      if (discharged.indexOf(argument) >= 0) { toDrop.push(argument); continue; }
      if (argument.span) for (let r = 0; r < rightRanges.length; r++) {
        if (rightRanges[r].start === argument.span.start && rightRanges[r].end === argument.span.end) {
          toDrop.push(argument); break;
        }
      }
    }
    const refined = selectActionArguments(owner, toDrop);
    const args = refined.args.slice();
    const weekday = day && day.end <= link.start && events[0].source.end <= day.start &&
      (!nextDay || weekdayTime && discharged.indexOf(weekdayTime) >= 0) ? day : undefined;
    for (const argument of actualTime) {
      if (weekday && events.some(e => e.timing!.arguments.indexOf(argument) >= 0 &&
          args.some(a => a.role === AdviceArgumentRole.Time && a.span?.start === e.source.start &&
            a.span.end === e.source.end && a.normalized === e.timing?.anchors?.[0]?.event))) continue;
      let exists = false;
      for (let a = 0; a < args.length; a++) {
        const value = args[a];
        if (value.role === argument.role && value.span?.start === argument.span?.start &&
            value.span?.end === argument.span?.end) { exists = true; break; }
      }
      if (!exists) args.push(argument);
    }
    let end = selectedSite ? Math.max(method.sourceRange.end, selectedSite.end) : method.sourceRange.end;
    if (weekday) end = Math.max(end, weekday.end);
    for (const argument of args) end = Math.max(end, argument.span?.end ?? end);
    const span = { start: owner.span.start, end };
    const relation = refined.relation && discharged.some(argument => argument.relation === refined.relation &&
      (argument === frontedTime || coordinatedRelationChoice(argument, isDisjunction, events))) && !args.some(argument => argument.relation === refined.relation)
      ? undefined : refined.relation;
    frame = selectedTimeAction(owner, refined, { ...refined, args, span,
      ...(relation !== refined.relation ? { relation } : {}),
      ...(sourceText ? { sourceText: sourceText(span.start, span.end) } : {}) }, actualTime[0], toDrop);
  }
  const selected = actions.slice();
  selected[index] = frame;
  let nextCont = first.cont;
  if (events.length) {
    const previous = first.cont.eventSelections!;
    const selections = new Array<HpsgEventSelection>(previous.length);
    for (let i = 0; i < previous.length; i++) {
      const event = previous[i];
      selections[i] = events.indexOf(event) >= 0 ? { ...event, owner: frame } : event;
    }
    nextCont = { ...first.cont, eventSelections: selections };
  }
  const nextValence = { ...first.valence, instructionActions: selected };
  if (first.valence.temporal?.clocks) {
    const previous = first.valence.temporal.clocks;
    const selections = new Array<typeof previous[number]>(previous.length);
    for (let i = 0; i < previous.length; i++) {
      const clock = previous[i];
      selections[i] = clocks.indexOf(clock) >= 0 ? { ...clock, owner: frame } : clock;
    }
    nextValence.temporal = { ...first.valence.temporal, clocks: selections };
  }
  let firstSelected: HpsgSynsem = { ...first, cont: nextCont, valence: nextValence };
  if (selectedSite || frame !== originalOwner)
    firstSelected = publishSelectedAdministrationAction(firstSelected, method, frame, selected);
  const recipient = boundAnchor && rightAnchors ? { ...second, valence: { ...second.valence,
    temporal: { ...second.valence.temporal, eventAnchors: [{ ...rightAnchors[0], lexicalArgument: boundAnchor }] }
  } } : second;
  if (owner === originalOwner) return { left: firstSelected, right: recipient };
  // Publish the selected reading through the actual Amount/head references.
  // Original lexical daughters remain reachable as derivation provenance.
  const primaryDose = coordinatedDoseOwner(firstSelected.head.dose, origin, frame);
  return {
    left: coordinatedSynsemOwner(firstSelected, first.head.dose, primaryDose, origin, frame),
    right: coordinatedSynsemOwner(recipient, first.head.dose, primaryDose, origin, frame)
  };
}

/** One actual unresolved instruction owns the final authored source of its daughter. */
function sourceFinalOpaqueInstruction(synsem: HpsgSynsem, sourceEnd: number | undefined) {
  return sourceEnd === undefined ? undefined : synsem.valence.instructions?.find(value =>
    !value.frames?.length && !value.coding && value.attachment === "administration" &&
    value.evidence?.length === 1 && value.evidence[0].clinicalKind === "unresolved" &&
    value.evidence[0].lexicalCategory === "instruction" && value.evidence[0].spans.length === 1 &&
    value.evidence[0].spans[0].end === sourceEnd);
}

/** A qualitative quantity and a material share the same governor.
 * The patient's measured Amount never licenses a material argument. */
export function isMaterialQuantity(action: AdviceFrame, argument: AdviceArgument): boolean {
  if (argument.role !== AdviceArgumentRole.Amount || argument.quantity ||
      !argument.conceptId || !argument.span || !argument.relation) return false;
  for (const nominal of action.args) {
    if ((nominal.role === AdviceArgumentRole.Substance || nominal.role === AdviceArgumentRole.Material) &&
        nominal.relation === argument.relation && nominal.span && argument.span.end <= nominal.span.start) return true;
  }
  return false;
}

/** A quantity and an opaque noun exhaust one selected Object only
 * when all intervening tokens are its declared nominal connectors. */
function quantityJoinsNoun(left: HpsgConditionInput, right: HpsgConditionInput, end: number, start: number, requireLink: boolean): boolean {
  let measured = false, linked = false;
  for (const daughter of [left, right]) {
    const cursor = new SourceCursor(daughter.tokens);
    for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
      if (token.sourceEnd === end) measured = true;
      else if (measured && token.sourceStart < start) {
        if (!isInstructionQuantityNominalConnector(normalizeTokenLower(token))) return false;
        linked = true;
      } else if (measured && token.sourceStart === start) return linked || !requireLink;
    }
  }
  return false;
}

function sourceTokenEndsAt(input: HpsgConditionInput, end: number): boolean {
  const cursor = new SourceCursor(input.tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next())
    if (token.sourceEnd === end) return true;
  return false;
}

/** An actual closed event completes the exact opaque instruction constituent
 * that selected its prefix. No action meaning or coding is inferred. */
export function opaqueInstructionDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, sourceText?: (start: number, end: number) => string
): { left: HpsgSynsem; right: HpsgSynsem; sourceOwned?: CanonicalSourceSpan } | null | undefined {
  // The selected opaque row owns a bare lexical head before its actual comma.
  // That unselected head cannot keep an Amount on the comma's other side.
  const ls = left.synsem, rs = right.synsem, dose = rs.head.dose, binding = dose?.actionBinding;
  const marker = ls.cont.coordinationMarker, links = ls.cont.instructionRelationMarkers;
  const row = ls.valence.instructions?.length === 1 ? ls.valence.instructions[0] : undefined;
  const range = row?.evidence?.length === 1 && row.evidence[0].lexicalCategory === "instruction" &&
    row.evidence[0].spans.length === 1 ? row.evidence[0].spans[0] : undefined;
  const directive = binding && intrinsicActionDirective(binding.frame), argument = binding?.argument;
  if (dose && binding && !binding.preparation && !binding.administration && directive &&
      !directive.explicit && !directive.dependent && binding.frame.polarity !== AdvicePolarity.Negate &&
      !binding.frame.modality && row?.attachment === "administration" && row.frames?.length === 0 &&
      !row.coding && range && !ls.head.method && !ls.head.dose && !ls.head.schedule &&
      !ls.valence.instructionActions?.length && !rs.valence.instructionActions?.length &&
      !ls.cont.utterance && !rs.cont.utterance && !rs.head.method &&
      !rs.valence.instructionAmounts?.length && !rs.valence.instructionDirectives?.length &&
      marker?.implicit === true && marker.coordination === "conjunction" && marker.sourceRange &&
      links?.length === 1 && links[0].kind === AdviceRelation.Then && links[0].implicit === true &&
      links[0].sourceRange.start === marker.sourceRange.start && links[0].sourceRange.end === marker.sourceRange.end &&
      left.span.end === right.span.start && conditionInputCoverage(left).length === left.span.end - left.span.start &&
      range.start === conditionInputToken(left.tokens, 0)?.sourceStart && range.end === marker.sourceRange.start &&
      marker.sourceRange.end === conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd &&
      range.start <= directive.head.start && directive.head.end <= range.end &&
      argument?.role === AdviceArgumentRole.Amount && argument.span && binding.frame.args.indexOf(argument) >= 0 &&
      argument.span.start === conditionInputToken(right.tokens, 0)?.sourceStart && marker.sourceRange.end <= argument.span.start &&
      sourceTokenEndsAt(right, argument.span.end)) {
    // The provisional Action supplied both the binding and the
    // procedural attachment. Neither survives selection of the opaque row.
    return {
      left: { ...ls, cont: { ...ls.cont, coordinationMarker: undefined, instructionRelationMarkers: undefined } },
      right: { ...rs, head: { ...rs.head, dose: { ...dose, actionBinding: undefined, attachmentClass: undefined } } }
    };
  }
  const ownsOpaqueNominal = (action: AdviceFrame) =>
    action.predicate.semanticClass === "withhold-administration" ||
    action.force === AdviceForce.Warning && action.predicate.semanticClass === "avoidance";
  const affirmativeSequence = (action: AdviceFrame) => action.force === AdviceForce.Sequence &&
    action.polarity !== AdvicePolarity.Negate && !action.modality;
  const nominalOwner = (action: AdviceFrame) => ownsOpaqueNominal(action) || affirmativeSequence(action);
  // The schedule daughter can qualify a clock before its governing
  // Action binds the same nominal. Only this generated row can receive
  // a localized realization before the nominal is selected.
  const clockMeal = (row: CanonicalAdditionalInstructionExpr) =>
    row.evidence?.[0].rule === "hpsg.cx.schedule.fixed-clock-meal-qualification";
  const provisionalNominal = (row: CanonicalAdditionalInstructionExpr) =>
    !row.frames?.length && !row.coding?.code && row.evidence?.length === 1 &&
    (row.attachment === "administration" || clockMeal(row));
  const leftPreparation = left.synsem.head.dose?.actionBinding;
  const rightPreparation = right.synsem.head.dose?.actionBinding;
  if ((ls.valence.instructionDirectives?.length || rs.valence.instructionDirectives?.length) &&
      (ls.valence.instructions?.some(provisionalNominal) || rs.valence.instructions?.some(provisionalNominal)) &&
      (leftPreparation?.preparation || rightPreparation?.preparation ||
       ls.valence.instructionActions?.some(nominalOwner) || rs.valence.instructionActions?.some(nominalOwner))) {
    // Only the current directive and selected arguments establish ownership.
    const directives = [...(left.synsem.valence.instructionDirectives ?? []),
      ...(right.synsem.valence.instructionDirectives ?? [])];
    const actions = [...(left.synsem.valence.instructionActions ?? []),
      ...(right.synsem.valence.instructionActions ?? [])];
    const occurrences = selectedActionOccurrences(actions);
    const bindNominals = (sign: HpsgConditionInput): HpsgSynsem => {
      const synsem = sign.synsem, rows = synsem.valence.instructions;
      if (!rows?.length || !directives.length) return synsem;
      const remaining = rows.filter(row => {
        if (!provisionalNominal(row) || !row.evidence || row.evidence[0].spans.length !== 1) return true;
        const meal = clockMeal(row);
        if (!meal && (row.i18n || row.evidence[0].lexicalCategory !== "instruction")) return true;
        const source = row.evidence[0].spans[0];
        for (const directive of directives) {
          // A lexical origin may have several current refinements. Only this
          // selected occurrence (or its recorded constructor predecessor) owns
          // the nominal; a candidate or same-origin sibling is not authority.
          const action = occurrences.current(directive.frame);
          if (!action || directive.head.end > source.start) continue;
          // The entire direct nominal may also be offered as an opaque
          // instruction. Discharge only that identical source occurrence.
          if (!meal && affirmativeSequence(action) && row.text === source.text) {
            // A Repeat Object can select a count with no medication
            // unit. Its provisional quantity is a daughter of the Object,
            // never authority to promote the count to a second Dose.
            if (action.predicate.semanticClass === "repeat" && sign === right &&
                action.args.length === 1 && left.span.end === right.span.start &&
                conditionInputCoverage(left).length === left.span.end - left.span.start &&
                conditionInputCoverage(right).length === right.span.end - right.span.start) {
              const object = action.args[0];
              if (object.role === AdviceArgumentRole.Object && !object.relation && object.span &&
                  object.span.end === source.end && object.text === sourceText?.(object.span.start, object.span.end)) {
                for (const part of [ls, rs]) for (const range of part.valence.temporal?.doseRanges ?? []) {
                  if (part.head.dose && range.start === object.span.start && range.end < source.start &&
                      quantityJoinsNoun(left, right, range.end, source.start, false)) return false;
                }
              }
            }
            // A selected quantitative Object may contain the exact Amount,
            // its declared connector and this entire nominal. Only that
            // same Action can discharge the independently proposed row.
            const quantitative = leftPreparation ?? rightPreparation;
            const amount = quantitative?.argument;
            if (sign === right && quantitative?.frame === action && !quantitative.preparation &&
                !quantitative.administration && !(leftPreparation && rightPreparation) &&
                amount?.role === AdviceArgumentRole.Amount && amount.quantity && amount.span &&
                action.args.indexOf(amount) >= 0 && actions.length === 1 && left.span.end === right.span.start &&
                amount.span.end < source.start && source.end === conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd &&
                conditionInputCoverage(left).length === left.span.end - left.span.start &&
                conditionInputCoverage(right).length === right.span.end - right.span.start) {
              for (const nominal of action.args) {
                if (nominal.role !== AdviceArgumentRole.Object || nominal.relation ||
                    nominal.span?.start !== amount.span.start || nominal.span.end !== source.end ||
                    nominal.text !== sourceText?.(nominal.span.start, nominal.span.end)) continue;
                if (quantityJoinsNoun(left, right, amount.span.end, source.start, true)) return false;
              }
            }
            for (const argument of action.args) {
              if (!argument.relation && argument.span?.start === source.start && argument.span.end === source.end &&
                  argument.text === source.text && (argument.role === AdviceArgumentRole.Object ||
                    argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Container)) {
                // A measured affirmative Action projects its Amount and Method,
                // not its product qualifier. Keep the one selected wording row.
                return isSelectedProductPurpose(argument) && !action.polarity && !action.modality;
              }
            }
          }
          const isPreparationOwner = (binding: HpsgDoseFeature["actionBinding"]): boolean =>
            Boolean(binding?.preparation && binding.argument &&
              occurrences.current(binding.frame) === action && action.args.indexOf(binding.argument) >= 0);
          const preparation = isPreparationOwner(leftPreparation) || isPreparationOwner(rightPreparation);
          // A selected preparation can bind its Amount before the provisional
          // instruction starts, inside the same Theme. Admit just that nominal
          // tail to the token coverage proof below, including any later
          // material and its own governor. A second measure cannot bind it.
          let theme: AdviceArgument | undefined;
          const selected = leftPreparation ?? rightPreparation, amount = selected?.argument;
          if (sign === right && !meal && !row.coding && !row.unresolvedMaximum && !row.textualMaximum &&
              !row.evidence[0].clinicalKind && row.text === source.text && affirmativeSequence(action) &&
              !(leftPreparation && rightPreparation) && selected?.preparation === "amount" && isPreparationOwner(selected) &&
              amount?.role === AdviceArgumentRole.Amount && amount.quantity && amount.span &&
              actions.length === 1 && left.span.end === right.span.start &&
              amount.span.end < source.start && conditionInputCoverage(left).length === left.span.end - left.span.start &&
              conditionInputCoverage(right).length === right.span.end - right.span.start &&
              quantityJoinsNoun(left, right, amount.span.end, source.start, true)) {
            theme = action.args.find(arg => arg.role === AdviceArgumentRole.Theme && !arg.relation &&
              arg.span?.start === amount.span!.start && source.start < arg.span.end && arg.span.end <= source.end &&
              arg.text === sourceText?.(arg.span.start, arg.span.end) && sameArgumentQuantity(arg, amount));
          }
          const pairedContainer = affirmativeSequence(action) && row.text === source.text && action.args.length > 1 &&
            action.args.some(argument => argument.role === AdviceArgumentRole.Container && argument.span &&
              source.start <= argument.span.start && argument.span.end <= source.end) &&
            action.args.some(argument => argument.role === AdviceArgumentRole.Manner && argument.span &&
              source.start <= argument.span.start && argument.span.end <= source.end);
          if (meal) {
            // A separate administration meal cannot satisfy both the same
            // clock owner and the complete token coverage check below.
            if (!ownsOpaqueNominal(action) || !action.args.some(isClockTimeArgument) ||
                !action.args.some(argument =>
                  (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Time) &&
                  argument.span && source.start <= argument.span.start && argument.span.end === source.end)) continue;
          } else if (!theme && ((!ownsOpaqueNominal(action) && !preparation && !pairedContainer) ||
              !action.args.some(argument => argument.span &&
                (!argument.relation || preparation && relationHasSemanticClass(argument.relation, "locative")) &&
                (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
                  preparation && (argument.role === AdviceArgumentRole.Container ||
                    isMaterialQuantity(action, argument)) ||
                  pairedContainer && (argument.role === AdviceArgumentRole.Container ||
                    argument.role === AdviceArgumentRole.Manner)) &&
                argument.span.start === source.start && argument.span.end <= source.end))) continue;
          let first: number | undefined, last: number | undefined, complete = true;
          const cursor = new SourceCursor(sign.tokens);
          let index = 0;
          for (let token = cursor.next(); token !== undefined; token = cursor.next(), index++) {
            if (token.sourceEnd <= source.start || token.sourceStart >= source.end) continue;
            if (first === undefined) first = token.sourceStart;
            last = token.sourceEnd;
            let owned = false;
            for (const argument of action.args) {
              const span = argument.span;
              if (!span || (span.start < source.start && argument !== theme) || span.end > source.end) continue;
              if (span.start <= token.sourceStart && token.sourceEnd <= span.end ||
                  argument.relation && span.start === conditionInputToken(sign.tokens, index + 1)?.sourceStart &&
                  argument.relation === resolveActionRelationSurface(normalizeTokenLower(token))) {
                owned = true;
                break;
              }
            }
            // A qualitative Amount and its following material remain separate
            // selected arguments. Their declared quantity connector belongs to
            // that same bounded nominal, not to an additional instruction.
            if (!owned && preparation && isInstructionQuantityNominalConnector(normalizeTokenLower(token))) {
              let start = index, end = index + 1;
              while (start > 0 &&
                  isInstructionQuantityNominalConnector(normalizeTokenLower(conditionInputToken(sign.tokens, start - 1)!))) start--;
              while (end < sign.tokens.length &&
                  isInstructionQuantityNominalConnector(normalizeTokenLower(conditionInputToken(sign.tokens, end)!))) end++;
              const preceding = conditionInputToken(sign.tokens, start - 1)!, following = conditionInputToken(sign.tokens, end)!;
              if (preceding && following) for (const amount of action.args) {
                if (amount.role !== AdviceArgumentRole.Amount || !amount.span ||
                    !(amount.quantity || amount.conceptId || amount.coding?.code) ||
                    amount.span.start < source.start || amount.span.end !== preceding.sourceEnd) continue;
                for (const nominal of action.args) {
                  if ((nominal.role === AdviceArgumentRole.Substance || nominal.role === AdviceArgumentRole.Material) &&
                      nominal.span?.start === following.sourceStart && nominal.span.end <= source.end &&
                      nominal.relation === amount.relation) { owned = true; break; }
                }
                if (owned) break;
              }
            }
            // No frame hull fills a gap: every other token belongs to an actual
            // argument or its immediately adjacent agreeing governor.
            if (!owned) { complete = false; break; }
          }
          if (complete && first === source.start && last === source.end) return false;
        }
        return true;
      });
      return remaining.length === rows.length ? synsem : { ...synsem,
        valence: { ...synsem.valence, instructions: remaining.length ? remaining : undefined } };
    };
    const selectedLeft = bindNominals(left), selectedRight = bindNominals(right);
    if (selectedLeft !== left.synsem || selectedRight !== right.synsem)
      return { left: selectedLeft, right: selectedRight };
  }
  let opaque = left.synsem.valence.opaqueInstruction;
  const syntax = right.synsem.cont.eventSyntax;
  let event = syntax?.kind === "phrase" ? syntax.selection : undefined;
  let sourceOwned: true | undefined;
  // An actual closed Event may qualify the preceding selected unresolved
  // directive. A trailing marker retains that same completed Event daughter.
  if (left.span.end === right.span.start) {
    const events = right.synsem.cont.eventSelections;
    if (!event && events?.length === 1 && !events[0].owner) event = events[0];
    const last = conditionInputToken(left.tokens, left.tokens.length - 1)!;
    const row = sourceFinalOpaqueInstruction(left.synsem, last?.sourceEnd);
    const range = row?.evidence?.[0].spans[0];
    // A nominal head awaiting its actual Event records the prefix span.
    // Only that very same row can extend its range to the selected qualifier.
    if (row && range && event && !event.owner && (!opaque || opaque.instruction === row &&
        opaque.sourceRange.start === range.start && opaque.sourceRange.end === range.end)) {
      opaque = { instruction: row, sourceRange: { start: range.start, end: event.source.end } };
      sourceOwned = true;
    }
  }
  if (!opaque || !event || !sourceText || left.span.end !== right.span.start ||
      right.synsem.valence.instructionActions?.length || right.synsem.head.method || right.synsem.head.dose)
    return undefined;
  const first = conditionInputToken(right.tokens, 0)!, last = conditionInputToken(right.tokens, right.tokens.length - 1)!;
  const markers = sourceOwned ? right.synsem.cont.instructionRelationMarkers?.filter(marker =>
    event!.source.end <= marker.sourceRange.start) : undefined;
  const coordination = sourceOwned && right.synsem.cont.coordinationMarker?.sourceRange &&
    event.source.end <= right.synsem.cont.coordinationMarker.sourceRange.start
    ? right.synsem.cont.coordinationMarker : undefined;
  let trailingMarker = false;
  if (sourceOwned && conditionInputCoverage(right).length === right.span.end - right.span.start) {
    trailingMarker = true;
    const cursor = new SourceCursor(right.tokens);
    for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
      const current = token;
      if (current.sourceEnd <= event.source.end ||
          markers?.some(marker => marker.sourceRange.start === current.sourceStart && marker.sourceRange.end === current.sourceEnd) ||
          coordination?.sourceRange?.start === current.sourceStart && coordination.sourceRange.end === current.sourceEnd) continue;
      trailingMarker = false;
      break;
    }
  }
  if (!first || !last || event.source.start !== first.sourceStart ||
      event.source.end !== opaque.sourceRange.end || opaque.sourceRange.start >= event.source.start)
    return undefined;
  // This actual unresolved body selects the adjacent Event. If unrelated
  // qualifiers joined that Event first, this mother cannot discharge the
  // body and leave its complement available to a later medication head.
  // The ordinary grouping completes the body before those qualifiers join.
  if (event.source.end !== last.sourceEnd && !trailingMarker) return sourceOwned ? null : undefined;
  const opaqueRow = opaque.instruction;
  if (!left.synsem.valence.instructions || left.synsem.valence.instructions.indexOf(opaqueRow) < 0) return undefined;
  const text = sourceText(opaque.sourceRange.start, opaque.sourceRange.end);
  const instruction: CanonicalAdditionalInstructionExpr = { ...opaqueRow, text, frames: [], ...(sourceOwned ? {
    evidence: [{ ...opaqueRow.evidence![0], spans: [{ ...opaque.sourceRange, text }] }]
  } : {}) };
  const directives = left.synsem.valence.instructionDirectives;
  let completedDirectives: HpsgInstructionDirective[] | undefined;
  for (let index = 0; directives && index < directives.length; index++) {
    const directive = directives[index], tail = directive.unresolvedCoordinationTail;
    if (!tail?.closed || tail.instruction !== opaqueRow || !tail.argument.span ||
        hasAdviceArgumentFacts(tail.argument) || tail.argument.span.end !== tail.sourceRange.end ||
        tail.sourceRange.start !== opaque.sourceRange.start) continue;
    // This Event completes the very opaque constituent owned by the tail.
    // Keep that constructor correspondence when its row and nominal grow;
    // a matching span or another same-origin Action is not an owner.
    const span = { ...tail.argument.span, end: opaque.sourceRange.end };
    const argumentText = sourceText(span.start, span.end), normalized: string[] = [];
    for (const source of [left, right]) {
      const cursor = new SourceCursor(source.tokens);
      for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
        if (span.start <= token.sourceStart && token.sourceEnd <= span.end)
          normalized.push(normalizeTokenLower(token));
      }
    }
    const argument = { ...tail.argument, text: argumentText, normalized: normalized.join(" "), span };
    if (!completedDirectives) completedDirectives = directives.slice();
    completedDirectives[index] = { ...directive, unresolvedCoordinationTail: { ...tail,
      argument, sourceRange: { ...tail.sourceRange, end: opaque.sourceRange.end }, instruction } };
  }
  return {
    ...(sourceOwned ? { sourceOwned: { ...opaque.sourceRange, text } } : {}),
    left: { ...left.synsem, valence: { ...left.synsem.valence, opaqueInstruction: undefined,
      ...(completedDirectives ? { instructionDirectives: completedDirectives } : {}),
      instructions: left.synsem.valence.instructions.map(value => value === opaqueRow ? instruction : value) } },
    // The event is an actual qualifier of an unresolved head. Its following
    // marker still separates the next selected action.
    right: { head: {}, valence: {}, cont: {
      ...(markers?.length ? { instructionRelationMarkers: markers } : {}),
      ...(coordination ? { coordinationMarker: coordination } : {})
    } }
  };
}

/** The selected Activity supplies a lexical temporal relation that can
 * precede a head without projecting a schedule of its own. */
export function preposedActivityRelation(event: HpsgEventSelection): AdviceRelation | undefined {
  if (event.kind !== "complement" || event.representation !== "instruction" || event.timing ||
      event.administration || event.inheritedAdministration || event.condition ||
      event.daughters.length !== 1 || event.arguments?.length !== 1) return undefined;
  const daughter = event.daughters[0], arg = event.arguments[0];
  const relation = daughter.argumentRelation;
  if (relation && !daughter.quantity && !daughter.nominal.action && !daughter.nominal.administrationRange &&
      arg.role === AdviceArgumentRole.Activity && arg.conceptId && !arg.quantity && arg.relation === relation &&
      relationHasGrammarFeature(relation, "preposedAction") && relationHasGrammarFeature(relation, "activityFallback"))
    return relation;
}

/** A complete selected local Activity on an undosed, located Method
 * supplies its authored scope but never a schedule or an open reference. */
export function closedPreposedLocatedActivity(sign: HpsgSign): HpsgEventSelection | undefined {
  const { head, valence, cont } = sign.synsem, events = cont.eventSelections;
  const frame = valence.instructionActions?.[0], event = events?.[0], method = head.method;
  if (!frame || events?.length !== 1 || valence.instructionActions?.length !== 1 || event?.owner !== frame ||
      !preposedActivityRelation(event) || method?.headClass !== "administration" || !method.sourceRange ||
      head.dose || head.schedule || valence.prn || valence.instructionCondition ||
      valence.instructionConditionAntecedents?.length || cont.guard || cont.condition || cont.clinicalAdjunct ||
      cont.utterance || cont.coordinationMarker || cont.instructionRelationMarkers?.length ||
      frame.polarity || frame.modality || !selectedActionOwnsMethod(frame, method)) return;
  const before = selectedActionOrigin(frame), site = before.args[0], activity = event.arguments![0];
  if (before.args.length === 1 && site?.role === AdviceArgumentRole.Site && site.span &&
      frame.args.length === 2 && frame.args.indexOf(site) >= 0 && frame.args.indexOf(activity) >= 0 &&
      event.source.start === sign.tokens[0]?.sourceStart && event.source.end <= method.sourceRange.start &&
      site.span.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd) return event;
}

/** A Site can already belong to the head, or arrive as the first
 * constituent of [Site Event]. Both associations require the same Site. */
function adjacentSiteHead(
  actions: AdviceFrame[], head: HpsgSynsem, adjunct: HpsgSynsem,
  headSign: HpsgConditionInput, adjunctSign: HpsgConditionInput, event: HpsgEventSelection, side: "left" | "right",
  delimited: boolean
): AdviceFrame | undefined {
  const site = head.valence.site;
  if (site?.actionOwner && !site.administrationOwner && site.range) {
    const touches = side === "left"
      ? conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd === site.range.end &&
        conditionInputToken(adjunctSign.tokens, 0)?.sourceStart === event.source.start
      : (delimited || conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceEnd === event.source.end) &&
        conditionInputToken(headSign.tokens, 0)?.sourceStart === site.actionOwner.span.start;
    return touches ? selectedActionOccurrences(actions).current(site.actionOwner) : undefined;
  }
  // Some original located Methods publish their complete lexical Site
  // on the selected Action before a separate Site valence is available.
  // A registered preposed Activity can receive that same finite head.
  if (side === "right" && !site && actions.length === 1 && preposedActivityRelation(event) && !head.head.dose &&
      !head.head.schedule && !head.valence.prn && !head.valence.instructionCondition &&
      !head.cont.guard && !head.cont.utterance && head.head.method?.headClass === "administration" &&
      !head.head.method.doseReference && head.valence.instructionDirectives?.length === 1) {
    const selected = actions[0], own = head.valence.instructionDirectives[0], target = selected.args[0];
    const first = conditionInputToken(headSign.tokens, 0)?.sourceStart;
    const last = conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd;
    if (own.frame === selected && !own.dependent && !own.complementRelation && own.activityForm !== "nonfinite" &&
        selected.force === AdviceForce.Sequence && !selected.polarity && !selected.modality &&
        selected.args.length === 1 && target?.role === AdviceArgumentRole.Site && target.conceptId &&
        target.span?.end === last && (!target.administrationSiteReference || head.head.method.usesSiteRoute) &&
        own.head.start === first && selected.span.start === first && selected.span.end === last &&
        selectedActionOwnsMethod(selected, head.head.method) &&
        (delimited || conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceEnd === event.source.end))
      return selected;
  }
  // A selected Site argument can include a determiner. Match the whole
  // nominal daughter while keeping its coded anatomical anchor intact.
  const range = adjunct.valence.site?.nominalRange ?? adjunct.valence.site?.range;
  if (side !== "left" || site || !range || actions.length !== 1 ||
      adjunct.valence.site?.actionOwner || adjunct.valence.site?.administrationOwner ||
      conditionInputToken(adjunctSign.tokens, 0)?.sourceStart !== range.start) return undefined;
  const index = event.daughters[0].start - adjunctSign.span.start;
  if (conditionInputToken(adjunctSign.tokens, index - 1)?.sourceEnd !== range.end ||
      conditionInputToken(adjunctSign.tokens, index)?.sourceStart !== event.source.start) return undefined;
  const owner = actions[0];
  return owner.args.some(arg => arg.role === AdviceArgumentRole.Site &&
    arg.span?.start === range.start && arg.span.end === range.end) ? owner : undefined;
}

function selectedVerbalActivity(event: HpsgEventSelection): boolean {
  const args = event.timing?.arguments ?? event.arguments;
  return event.kind === "complement" && event.representation === "instruction" &&
    !event.condition && event.daughters.length === 1 &&
    event.daughters[0].nominal.actionSynsem?.valence.instructionDirectives?.length === 1 &&
    args?.[0]?.role === AdviceArgumentRole.Activity && !args[0].quantity;
}

function activityAdviceHead(action: AdviceFrame, cleansing: boolean): boolean {
  return cleansing || action.predicate.semanticClass === "medical_advice" ||
    action.predicate.semanticClass === "communicate";
}

function frontedAdviceComplement(event: HpsgEventSelection): boolean {
  const args = event.timing?.arguments ?? event.arguments;
  return !event.inheritedAdministration && event.daughters.length === 1 &&
    !event.daughters[0].quantity && !event.daughters[0].nominal.action && args?.length === 1 &&
    (args[0].role === AdviceArgumentRole.Activity ||
      args[0].role === AdviceArgumentRole.Time && !!event.daughters[0].nominal.event && !args[0].quantity) &&
    (args[0].relation === AdviceRelation.Before || args[0].relation === AdviceRelation.After);
}

/** A sole selected verbal reference supplies its original local relation
 * without also providing an executable administration or elapsed limit. */
export function selectedVerbalAdviceReference(event: HpsgEventSelection): AdviceFrame | undefined {
  const timing = event.timing;
  // A marked verbal Activity can expose the same intrinsic temporal
  // daughter as a candidate schedule. Its instruction reading still
  // names one undosed local event; no executable positional fact closes.
  const intrinsic = timing && event.initialActivity && timing.arguments.length === 1 &&
    timing.arguments[0] === event.arguments?.[0] && timing.schedule.activityTiming?.length === 1 &&
    timing.schedule.activityTiming[0].offset === undefined &&
    timing.schedule.activityTiming[0].offsetMin === undefined && timing.schedule.activityTiming[0].offsetMax === undefined &&
    Object.keys(timing.schedule).every(key => key === "activityTiming" ||
      key === "sourceRanges" || timing.schedule[key as keyof HpsgScheduleFeature] === undefined);
  if (event.administration || event.condition || timing && !intrinsic || !selectedVerbalActivity(event) ||
      !frontedAdviceComplement(event)) return;
  const part = event.daughters[0], nominal = part.nominal, source = nominal.actionSynsem!;
  const actions = source.valence.instructionActions, directive = source.valence.instructionDirectives?.[0];
  const action = actions?.[0], argument = event.arguments?.[0];
  if (actions?.length !== 1 || !action || !directive?.activityForm ||
      selectedActionOrigin(directive.frame) !== selectedActionOrigin(action) ||
      source.head.dose || source.head.schedule || source.valence.instructionCondition || source.cont.condition ||
      source.cont.guard || source.nonlocal?.scopeRequirements?.length || action.polarity || action.modality ||
      !argument?.span || argument.span.start !== action.span.start || argument.span.end !== action.span.end ||
      !argument.normalized || argument.span.end !== event.source.end) return;
  return selectedActionOrigin(action);
}

/** Only an adjacent, overtly selected recipient can require local scope.
 * An undelimited Activity can still trail the earlier dose unless its
 * own administration recurs as the verbal noun of an explicit procedure. */
function locallyGovernedActivity(
  event: HpsgEventSelection, actions: readonly AdviceFrame[],
  tokens: HpsgSign["tokens"] | undefined, method: HpsgMethodFeature | undefined
): boolean {
  if (actions.length < 2 || !tokens || !event.owner || event.start <= 0 || event.end >= tokens.length ||
      event.administration || !selectedVerbalActivity(event) || !frontedAdviceComplement(event)) return false;
  const marked = /^[;.!?]$/u.test(tokens[event.start - 1].original);
  const repeated = !marked && method && selectedActionOwnsMethod(event.owner, method) &&
    event.daughters[0].nominal.actionSynsem?.valence.instructionActions?.[0]?.predicate.lemma === event.owner.predicate.lemma;
  if (!marked && !repeated) return false;
  const marker = tokens[event.end];
  return actions.some(action => {
    if (action.polarity || action.modality || action.args.some(arg =>
        arg.role === AdviceArgumentRole.Amount && arg.quantity)) return false;
    const cleansing = action.predicate.semanticClass === "cleanse";
    if (action.span.start === marker.sourceStart)
      return marked ? activityAdviceHead(action, cleansing) : cleansing && !!intrinsicActionDirective(action)?.explicit;
    // The same affirmative prefix can also be the bare connector of
    // a selected Action. Its head must be the very next lexical item.
    const directive = intrinsicActionDirective(action);
    if (!repeated || !cleansing || !directive || directive.dependent ||
        directive.head.start !== action.span.start || tokens[event.end + 1]?.sourceStart !== action.span.start)
      return false;
    const lower = normalizeTokenLower(marker);
    return CONNECTORS.has(lower) && ACTION_DIRECTIVE_PREFIXES.some(prefix => prefix.parts.length === 1 &&
      prefix.parts[0] === lower && !prefix.polarity && !prefix.modality && !prefix.complement);
  });
}

/** Project only Method content already entailed by the selected Action.
 * Provider metadata and outstanding preparation/recipient ports remain live. */
function redundantLocalActionMethod(action: AdviceFrame, method: HpsgMethodFeature): boolean {
  if (!method.procedureHead || !method.sourceRange || method.defaultRoute || method.usesSiteRoute ||
      method.productFormKey || method.lexicalHeadLength || method.sourceRanges || method.requiresPreparation ||
      method.doseReference || method.durationValence || method.supportVerb || method.applicationVerb ||
      method.verb !== action.sourceText || method.text && method.text !== action.predicate.display ||
      !selectedActionOwnsMethod(action, method) ||
      method.sourceRange.start !== action.span.start || method.sourceRange.end !== action.span.end) return false;
  if (method.coding) {
    let coded = false;
    for (const coding of action.predicate.codings ?? []) {
      if (codingEquivalent(coding, method.coding) && equalStructuredValues(coding, method.coding)) {
        coded = true;
        break;
      }
    }
    if (!coded) return false;
  }
  return !method.textElement ||
    equalStructuredValues(method.textElement, buildTranslationPrimitiveElement(action.predicate.i18n));
}

/** A selected instruction can still carry the original nonfinite Action
 * proof. After its governor closes, a bare subordinate's duplicate
 * executable Method projection is not one of its remaining arguments. */
function closedInstructionEventDaughters(event: HpsgEventSelection): HpsgEventSelection["daughters"] {
  if (event.representation !== "instruction" || event.timing || event.condition || event.initialActivity || event.administration)
    return event.daughters;
  let closed: HpsgEventSelection["daughters"][number][] | undefined;
  for (let index = 0; index < event.daughters.length; index++) {
    const daughter = event.daughters[index], { nominal } = daughter;
    const source = nominal.actionSynsem, method = source?.head.method, action = nominal.action;
    if (daughter.relation !== "without" || nominal.kind !== "activity" || !source || !method || !action || action.args.length || action.polarity || action.modality ||
        source.valence.instructionActions?.length !== 1 || source.valence.instructionActions[0] !== action ||
        intrinsicActionDirective(action)?.activityForm !== "nonfinite" || !redundantLocalActionMethod(action, method) ||
        nominal.administrationRange || nominal.locations?.length || nominal.adjuncts?.length ||
        source.nonlocal?.scopeRequirements?.length) continue;
    let hasAnotherHead = false;
    for (const key in source.head)
      if (key !== "method" && source.head[key as keyof typeof source.head] !== undefined) { hasAnotherHead = true; break; }
    if (hasAnotherHead) continue;
    (closed ??= event.daughters.slice())[index] = {
      ...daughter, nominal: { ...nominal, actionSynsem: { ...source, head: {} } }
    };
  }
  return closed ?? event.daughters;
}

/** Intern a fully scoped local Event using the existing occurrence
 * index. Closed argument values created by two native proofs of the
 * same nonfinite Action are one value; lexical or externally bindable
 * argument identities are still individually named. */
export function closedInstructionEventSource(context: HpsgUnificationContext,
  event: HpsgEventSelection): HpsgEventSelection {
  if (event.representation !== "instruction" || event.timing || event.condition ||
      event.initialActivity || event.administration || event.alternativeDaughters ||
      event.immediateBase || event.owner || event.inheritedAdministration) return event;
  let activity = false;
  const owners: NativeObservedPort[] = [];
  for (const daughter of event.daughters) {
    const nominal = daughter.nominal, action = nominal.action, arg = nominal.argument;
    if (daughter.relation !== "without" || daughter.quantity || daughter.unresolved || daughter.recurring || daughter.cadence ||
        daughter.timing || daughter.immediateSource || nominal.temporalActivity || nominal.event || nominal.siteValence ||
        nominal.locations?.length || nominal.adjuncts?.length || nominal.administrationRange ||
        nominal.kind !== "activity" && nominal.kind !== "opaque") return event;
    if (arg?.coding || arg?.codings?.length || arg?.conceptId || arg?.quantity)
      owners.push({ kind: "nominal", origin: arg });
    if (nominal.kind === "opaque") {
      if (action || nominal.actionSynsem) return event;
      continue;
    }
    if (!action || action.args.length || action.polarity || action.modality ||
        intrinsicActionDirective(action)?.activityForm !== "nonfinite") return event;
    activity = true;
    owners.push({ kind: "nominal", origin: action });
  }
  if (!activity) return event;
  const daughters = closedInstructionEventDaughters(event);
  const body = daughters === event.daughters ? event : { ...event, daughters };
  const table = refinementIndex(context);
  const key = table.ports.intern([{ kind: "value", value: ["closed-local-instruction-source", body] }, ...owners]).id;
  return table.events[key] ??= body;
}

/** An authored adjunct selects one exact head. Independent chart paths
 * reaching those same daughters must expose the same nominal occurrence. */
const headedEvents = new WeakMap<HpsgEventSelection, WeakMap<AdviceFrame, HpsgEventSelection>>();
function headedEvent(event: HpsgEventSelection, owner: AdviceFrame, context?: HpsgUnificationContext): HpsgEventSelection {
  if (event.owner) return event;
  let owners = headedEvents.get(event);
  if (!owners) headedEvents.set(event, owners = new WeakMap());
  let selected = owners.get(owner);
  if (!selected) owners.set(owner, selected = { ...event, owner });
  // This constructor changes only the owner. Native scope must retain the
  // same actual selected Event when that owner is completed at a later join.
  if (context) {
    const table = refinementIndex(context);
    table.eventSources.set(selected, table.eventSources.get(event) ?? event);
  }
  return selected;
}

/** A direct Material can provisionally classify a treatment Method as
 * procedural. Its own explicit measured external Activity can select
 * the original reapplication Method, without supplying an Amount. A
 * following predicate still owes its original guard construction. */
export function selectedRepeatedApplicationActivity(left: HpsgSynsem, right: HpsgSynsem,
  options?: ParseOptions, leftEnd?: number, tokens?: HpsgSign["tokens"]): HpsgMethodFeature | undefined {
  const method = left.head.method, owner = left.valence.instructionActions?.[0];
  const material = owner?.args[0], event = right.cont.eventSelections?.[0];
  const daughter = event?.daughters[0], timing = event?.timing;
  if (!method?.sourceRange || method.headClass !== "procedure" || !method.applicationVerb ||
      method.requiresPreparation || method.doseReference || left.head.dose || left.head.schedule ||
      !owner || left.valence.instructionActions?.length !== 1 ||
      owner.predicate.semanticClass !== "administration" || owner.force !== AdviceForce.Sequence ||
      owner.polarity || owner.modality || !selectedActionOwnsMethod(owner, method) ||
      !isRepeatedAdministrationAction(frameActionDefinition(owner, options)) ||
      material?.role !== AdviceArgumentRole.Material || material.relation || material.quantity || !material.span ||
      material.span.start < method.sourceRange.end || leftEnd !== undefined && material.span.end !== leftEnd ||
      right.head.method || right.head.dose || right.valence.instructionActions?.length ||
      !event || right.cont.eventSelections?.length !== 1 || event.kind !== "complement" ||
      event.owner || event.condition || event.initialActivity || event.inheritedAdministration ||
      event.source.start < material.span.end || !timing || timing.schedule.activityTiming?.length !== 1 ||
      tokens && event.end !== tokens.length &&
        (event.end + 1 !== tokens.length || !hardConditionDelimiter(tokens[event.end])) ||
      event.daughters.length !== 1 || !daughter?.quantity || daughter.nominal.kind !== "activity" ||
      !daughter.nominal.temporalActivity || daughter.nominal.action || daughter.nominal.administrationRange ||
      daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) return;
  if (owner.args.length === 1) return material.span.end === owner.span.end ? method : undefined;
  // The longer original lexical Action may already offer the same
  // Activity and measure. Both must be the actual Event's own arguments.
  if (owner.args.length !== 3 || owner.span.end !== event.source.end || timing.arguments.length !== 2) return;
  for (let i = 1; i < owner.args.length; i++) {
    const argument = owner.args[i];
    if (argument.role !== AdviceArgumentRole.Activity && argument.role !== AdviceArgumentRole.Duration ||
        argument.relation !== daughter.relation || !argument.span || argument.span.start < event.source.start ||
        !timing.arguments.some(local => local.role === argument.role && local.span?.start === argument.span!.start &&
          local.span.end === argument.span!.end && sameArgumentQuantity(local, argument))) return;
  }
  if (owner.args[1].role === owner.args[2].role) return;
  return method;
}

/** Observe only the same selected Event on the now typed reapplication
 * Method. This receipt does not promote a procedural leaf or fill a Dose. */
export function measuredMaterialReapplication(synsem: HpsgSynsem, options?: ParseOptions): HpsgEventSelection | undefined {
  const { head, valence, cont } = synsem, method = head.method;
  const owner = valence.instructionActions?.[0], material = owner?.args[0];
  const event = cont.eventSelections?.[0], daughter = event?.daughters[0];
  if (!method || method.headClass !== "administration" || !method.applicationVerb ||
      !head.schedule?.activityTiming?.length || head.dose || !owner || valence.instructionActions?.length !== 1 ||
      owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence || !selectedActionOwnsMethod(owner, method) ||
      !isRepeatedAdministrationAction(frameActionDefinition(owner, options)) ||
      material?.role !== AdviceArgumentRole.Material || material.relation || !material.span ||
      !event?.owner || cont.eventSelections?.length !== 1 || event.representation !== "schedule" ||
      selectedActionOrigin(event.owner) !== selectedActionOrigin(owner) || event.source.start < material.span.end ||
      event.condition || event.daughters.length !== 1 || !daughter?.quantity ||
      (daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After)) return;
  return event;
}


/** The actual headed constituent selects an adjacent closed event adjunct.
 * An opaque head must discharge its own obligation first. Ambiguous action
 * heads retain their separate event rather than choosing a source neighbour. */
export function eventHeadDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, headSide: "left" | "right",
  leftSynsem = left.synsem, rightSynsem = right.synsem,
  sourceText?: (start: number, end: number) => string, sourceTokens?: HpsgSign["tokens"],
  context?: HpsgUnificationContext
): { left: HpsgSynsem; right: HpsgSynsem; dischargedDelimiter?: true } | undefined {
  if (left.span.end !== right.span.start || leftSynsem.valence.opaqueInstruction ||
      rightSynsem.valence.opaqueInstruction) return undefined;
  const head = headSide === "left" ? leftSynsem : rightSynsem;
  const adjunct = headSide === "left" ? rightSynsem : leftSynsem;
  const adjunctSign = headSide === "left" ? right : left;
  const events = adjunct.cont.eventSelections;
  const actions = head.valence.instructionActions;
  const headSign = headSide === "left" ? left : right;
  const event = events?.length === 1 ? events[0] : undefined;
  // The same implicit delimiter can mark a fronted Event or coordinate
  // heads. Discharge both views only inside the complete Event + recipient.
  const comma = headSide === "right" && adjunct.cont.coordinationMarker?.implicit
    ? adjunct.cont.coordinationMarker.sourceRange : undefined;
  const links = adjunct.cont.instructionRelationMarkers;
  const marked = comma && event && !event.owner &&
    !adjunct.head.dose && !adjunct.head.method && !adjunct.valence.instructionActions?.length &&
    !adjunct.cont.condition && !adjunct.cont.scopeClosed &&
    links?.length === 1 && links[0].implicit && links[0].kind === AdviceRelation.Then &&
    links[0].sourceRange.start === comma.start && links[0].sourceRange.end === comma.end &&
    conditionInputToken(adjunctSign.tokens, 0)?.sourceStart === event.source.start &&
    conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 2)?.sourceEnd === event.source.end &&
    conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceStart === comma.start &&
    conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceEnd === comma.end;
  const delimited = marked && event.timing &&
    (event.timing.schedule.activityTiming?.length || event.timing.schedule.when?.length);
  // A fronted nominal Activity can retain its complete authored Material
  // as an instruction. Discharge the delimiter without assigning its
  // internal Site or With to the following prescription.
  const preparation = marked && event.initialActivity && actions?.length === 1 &&
    !actions[0].modality && !actions[0].polarity && opaqueWorkflowArgument(event);
  if (delimited || preparation) {
    const dose = head.head.dose, method = head.head.method;
    const recipient = dose?.actionBinding?.administration ?? dose?.actionBinding?.frame;
    const first = conditionInputToken(headSign.tokens, 0)?.sourceStart;
    // A direct quantity may stand alone. An overt method must select
    // that same quantity; a later procedure cannot consume the boundary.
    // A standalone Amount has no Action to carry its delimiter discharge.
    if (dose && dose.attachmentClass !== "procedure" && !dose.defaulted &&
        (dose.value !== undefined || !actions?.length && dose.range) && dose.unit && first !== undefined &&
        (!actions?.length ? head.valence.temporal?.doseRanges?.[0]?.start === first
          : !!recipient && actions.length === 1 && selectedActionOrigin(recipient) === selectedActionOrigin(actions[0]) &&
            method?.headClass === "administration" && method.sourceRange?.start === first &&
            selectedActionOwnsMethod(actions[0], method) && actions[0].polarity !== AdvicePolarity.Negate)) {
      return { left: { ...adjunct, cont: { ...adjunct.cont,
        coordinationMarker: undefined, instructionRelationMarkers: undefined } }, right: head,
        ...(preparation || !actions?.length ? { dischargedDelimiter: true as const } : {}) };
    }
  }
  if (!actions?.length) return undefined;
  const initial = headSide === "right" && event && !event.owner && preposedActivityRelation(event);
  const local = event && !event.owner && !event.inheritedAdministration &&
      !adjunct.head.dose && !adjunct.head.method
    ? adjacentSiteHead(actions, head, adjunct, headSign, adjunctSign, event, headSide, !!delimited || !!(marked && initial)) : undefined;
  // An initial Activity or Event time with its own delimiter may modify a
  // complete advice head. A cleansing procedure selects it via its Site.
  const args = event?.timing?.arguments ?? event?.arguments;
  // A procedure may begin with its own Activity, with the delimiter
  // before the Activity instead of between the Activity and its head.
  // An earlier undelimited dose can still select a trailing Activity.
  const cleansing = headSide === "right" && event && actions.length === 1 &&
    actions[0].predicate.semanticClass === "cleanse" && selectedVerbalActivity(event) &&
    (!head.head.method || head.head.method.procedureHead && selectedActionOwnsMethod(actions[0], head.head.method));
  const fronted = headSide === "right" && event && !event.owner && !adjunct.head.dose && !adjunct.head.method &&
    !adjunct.cont.coordinationMarker && !links?.length &&
    event.source.start === conditionInputToken(adjunctSign.tokens, 0)?.sourceStart &&
    event.source.end === conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceEnd &&
    args?.[0]?.role === AdviceArgumentRole.Activity && !event.administration &&
    (adjunctSign.span.start === 0 || /^[,;.!?]$/u.test(sourceTokens?.[adjunctSign.span.start - 1]?.original ?? "") ||
      cleansing && intrinsicActionDirective(actions[0])?.explicit);
  const advice = event && (marked && event.initialActivity || fronted) && actions.length === 1 &&
    activityAdviceHead(actions[0], !!cleansing) &&
    (!fronted || !actions[0].polarity && !actions[0].modality && event.representation === "instruction") &&
    actions[0].span.start === conditionInputToken(headSign.tokens, 0)?.sourceStart &&
    actions[0].span.end === conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd &&
    !head.head.dose && (!head.head.method || cleansing) && !head.head.schedule && frontedAdviceComplement(event);
  const exactMeasured = marked && event.initialActivity && !head.cont.utterance &&
    head.head.dose?.actionBinding && !head.head.dose.defaulted && head.head.dose.attachmentClass !== "procedure" &&
    !head.head.dose.actionBinding.preparation && head.head.method?.headClass === "administration" &&
    actions.length === 1 && !actions[0].polarity && !actions[0].modality &&
    selectedActionOwnsMethod(actions[0], head.head.method) &&
    selectedActionOrigin(head.head.dose.actionBinding.administration ?? head.head.dose.actionBinding.frame) ===
      selectedActionOrigin(actions[0]) &&
    conditionInputToken(headSign.tokens, 0)?.sourceStart === actions[0].span.start &&
    selectedMeasuredActivityMaterial(event);
  // Binding this Event discharges only the fronted Activity. The Site
  // and its Method remain the head of the original administration.
  const initialSite = initial && (fronted || marked) && local && actions.length === 1 &&
    !head.head.dose && !local.polarity && !local.modality &&
    local.span.end === conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd;
  const localActivity = advice || initialSite ? actions[0] : local && local.predicate.semanticClass === "cleanse" &&
    args?.length && args.every(arg => arg.role === AdviceArgumentRole.Activity &&
      (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)) &&
    event!.daughters.every(d => !d.quantity && !d.nominal.action && !d.nominal.administrationRange) &&
    !local.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) &&
    !head.valence.temporal?.recurrenceRanges?.some(range => local.span.start <= range.start) &&
    (!head.head.dose || head.head.dose.actionBinding &&
      selectedActionOrigin(head.head.dose.actionBinding.administration ?? head.head.dose.actionBinding.frame)!==
        selectedActionOrigin(local)) ? local : undefined;
  // An already selected terminal warning owns its adjacent authored Activity,
  // not a positive medication on the same source. Shared warning incidence
  // projects it to the other signed daughters during ordinary completion.
  const last = actions[actions.length - 1];
  const directive = head.valence.instructionDirectives?.[head.valence.instructionDirectives.length - 1];
  const signed = headSide === "left" && event && !event.owner && !event.inheritedAdministration &&
    !event.administration && event.representation === "instruction" && args?.length &&
    args[args.length - 1].role === AdviceArgumentRole.Activity &&
    !head.cont.coordinationMarker && last.polarity === AdvicePolarity.Negate &&
    last.force === AdviceForce.Warning && directive && !directive.dependent &&
    selectedActionOrigin(directive.frame) === selectedActionOrigin(last) &&
    conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd === last.span.end &&
    conditionInputToken(adjunctSign.tokens, 0)?.sourceStart === event.source.start &&
    conditionInputToken(adjunctSign.tokens, adjunctSign.tokens.length - 1)?.sourceEnd === event.source.end &&
    !sourceText?.(last.span.end, event.source.start).trim() ? last : undefined;
  if (actions.length !== 1 && !localActivity && !signed) return undefined;
  const owner = signed ?? localActivity ?? actions[0], origin = selectedActionOrigin(owner), binding = head.head.dose?.actionBinding;
  const adjunctBinding = adjunct.head.dose?.actionBinding;
  if (!events?.some(event => !event.owner) ||
      adjunct.head.method && !selectedActionOwnsMethod(owner, adjunct.head.method) ||
      adjunct.head.dose && (!adjunctBinding || selectedActionOrigin(adjunctBinding.administration ?? adjunctBinding.frame)!== origin) ||
      adjunct.valence.instructionActions?.some(action => selectedActionOrigin(action)!== origin) ||
      adjunct.cont.condition || adjunct.cont.scopeClosed ||
      conditionInputCoverage(adjunctSign).length !== adjunctSign.span.end - adjunctSign.span.start)
    return undefined;
  // A following head can select its own preposed complement. It cannot
  // acquire an earlier standing schedule outside that authored head's valence.
  if (!localActivity && !exactMeasured && headSide === "right" && events.some(event => !event.owner &&
      (event.source.start < origin.span.start || origin.span.end < event.source.end))) return undefined;
  if (!head.valence.instructionDirectives?.some(directive => selectedActionOrigin(directive.frame) === selectedActionOrigin(owner)) &&
      !(head.head.method && selectedActionOwnsMethod(owner, head.head.method)) &&
      (!binding || selectedActionOrigin(binding.administration ?? binding.frame)!== selectedActionOrigin(owner)))
    return undefined;
  let retained = events;
  let valence = adjunct.valence;
  // The actual enclosing head decides the WITHOUT body's polarity. Known
  // action daughters become negative directives only under an affirmative
  // owner; a negative owner or opaque body keeps one governed Activity.
  if (headSide === "left" && owner.polarity !== AdvicePolarity.Negate) for (const event of events) {
    if (event.owner || !event.daughters.every(daughter => daughter.relation === "without" &&
        daughter.nominal.action && daughter.nominal.actionSynsem)) continue;
    const negative: AdviceFrame[] = [], directives: HpsgInstructionDirective[] = [];
    const instructions: CanonicalAdditionalInstructionExpr[] = [];
    for (const daughter of event.daughters) {
      const original = daughter.nominal.action!, synsem = daughter.nominal.actionSynsem!;
      const directive = synsem.valence.instructionDirectives?.find(value =>
        selectedActionOrigin(value.frame) === selectedActionOrigin(original));
      if (!directive) return undefined;
      let governor: HpsgSign["tokens"][number] | undefined;
      if (!daughter.bare) {
        const tokens = new SourceCursor(adjunctSign.tokens);
        for (let token = tokens.next(); token !== undefined; token = tokens.next())
          if (token.index === daughter.start) { governor = token; break; }
      }
      const span = governor && governor.sourceStart < original.span.start
        ? { start: governor.sourceStart, end: original.span.end } : original.span;
      const frame = original.polarity === AdvicePolarity.Negate ? original
        : preserveSelectedActionOrigin(original, { ...original, polarity: AdvicePolarity.Negate,
          polaritySource: "shared", force: AdviceForce.Warning, span,
          sourceText: sourceText?.(span.start, span.end) ?? original.sourceText });
      negative.push(frame);
      directives.push({ ...directive, frame, complementRelation: AdviceRelation.Without,
        complementSource: event.source });
      instructions.push({ ...selectNativeAdditionalInstruction(frame.sourceText ?? "", [frame]),
        attachment: "administration" });
    }
    valence = { ...valence,
      instructionActions: [...(valence.instructionActions ?? []), ...negative],
      instructionDirectives: [...(valence.instructionDirectives ?? []), ...directives],
      instructions: [...(valence.instructions ?? []), ...instructions] };
    // The actual affirmative head has selected this WITHOUT body as negative
    // Actions. Its pending Activity complement is now discharged by that mother.
    retained = retained.filter(candidate => candidate !== event);
  }
  const selected = retained.map(event => headedEvent(event, owner, context));
  const syntax = adjunct.cont.eventSyntax;
  const selectedSyntax = syntax?.kind === "phrase"
    ? selected.find(event => event.source === syntax.selection.source) : undefined;
  // The exact local Event is discharged into the advice head. Its
  // provisional procedure schedule cannot also head a later regimen.
  const provisional = adjunct.head.schedule, ranges = provisional?.sourceRanges;
  const localTiming = advice && event.representation === "instruction" &&
    provisional?.attachmentClass === "procedure" && ranges?.length === 1 &&
    ranges[0].start === event.source.start && ranges[0].end === event.source.end;
  const bound = { ...adjunct, valence, ...(localTiming ? { head: { ...adjunct.head, schedule: undefined } } : {}),
    cont: { ...adjunct.cont,
      eventSelections: selected.length ? selected : undefined,
      ...(advice || exactMeasured || initialSite && marked || localActivity && delimited ? { coordinationMarker: undefined, instructionRelationMarkers: undefined } : {}),
      ...(syntax?.kind === "phrase" ? { eventSyntax: selectedSyntax
        ? { ...syntax, selection: selectedSyntax } : undefined } : {}) } };
  const method = head.head.method;
  const localApplication = headSide === "left" && conditionInputCoverage(headSign).length === headSign.span.end - headSign.span.start &&
    selectedRepeatedApplicationActivity(head, adjunct, context?.options,
      conditionInputToken(headSign.tokens, headSign.tokens.length - 1)?.sourceEnd, sourceTokens);
  const selectedHead = localApplication
    ? { ...head, head: { ...head.head, method: { ...localApplication, headClass: "administration" as const, procedureHead: undefined } } }
    : localActivity && !initialSite && method?.procedureHead && !method.doseReference &&
        selectedActionOwnsMethod(owner, method) && method.headClass !== "procedure"
      ? { ...head, head: { ...head.head, method: { ...method, headClass: "procedure" as const } } } : head;
  if ((advice || initialSite || exactMeasured) && marked) return { left: bound, right: selectedHead, dischargedDelimiter: true };
  return headSide === "left" ? { left: selectedHead, right: bound } : { left: bound, right: selectedHead };
}

/** The selected preparation and its governed Material can own a following
 * Clock before the mother is published. All Time arguments come from that
 * actual adjacent Clock daughter, independently of binary association. */
export function completePreparedMaterialClock(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  sourceText?: (start: number, end: number) => string
): HpsgSynsem {
  const dose = synsem.head.dose, binding = dose?.actionBinding;
  const actions = synsem.valence.instructionActions, temporal = synsem.valence.temporal;
  const events = synsem.cont.eventSelections;
  if (!dose || binding?.preparation !== "amount" || binding.administration ||
      actions?.length !== 1 || !events?.length || !temporal?.clocks?.length ||
      !sourceText || left.span.end !== right.span.start ||
      synsem.valence.instructionCondition || synsem.cont.condition ||
      synsem.cont.scopedAdministrations?.length || synsem.cont.instructionRelations?.length ||
      conditionInputCoverage(left).length !== left.span.end - left.span.start ||
      conditionInputCoverage(right).length !== right.span.end - right.span.start) return synsem;
  const owner = actions[0], origin = selectedActionOrigin(owner);
  if (selectedActionOrigin(binding.frame) !== origin || owner.args.indexOf(binding.argument) < 0 ||
      selectedActionAttachment(owner, dose, synsem.head.method) !== "administration") return synsem;
  const material = events.find(event => event.owner && selectedActionOrigin(event.owner) === origin &&
    event.source.end === owner.span.end && boundMaterialComplement(owner, event));
  if (!material) return synsem;
  for (const clock of temporal.clocks) {
    if (clock.owner || clock.relation || !clock.arguments?.length ||
        clock.sourceRange.start < material.source.end || clock.selectedScope !== "administration") continue;
    let finalMaterial: number | undefined, firstClock: number | undefined, finalClock = false;
    for (const sign of [left, right]) {
      const cursor = new SourceCursor(sign.tokens);
      for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
        if (token.sourceEnd === material.source.end) finalMaterial = token.index;
        if (token.sourceStart === clock.sourceRange.start) firstClock = token.index;
        if (token.sourceEnd === clock.sourceRange.end) finalClock = true;
      }
    }
    if (finalMaterial === undefined || firstClock !== finalMaterial + 1 || !finalClock ||
        clock.arguments.some(argument => argument.role !== AdviceArgumentRole.Time || !argument.span ||
          argument.span.start < clock.sourceRange.start || argument.span.end > clock.sourceRange.end ||
          !argument.normalized || clock.values.indexOf(argument.normalized) < 0 ||
          owner.args.some(value => value.span && overlaps(value.span, argument.span!)))) continue;
    const span = { start: owner.span.start, end: clock.sourceRange.end };
    const frame = preserveSelectedActionOrigin(owner, { ...owner, args: owner.args.concat(clock.arguments),
      span, sourceText: sourceText(span.start, span.end) });
    const selectDose = (value: HpsgDoseFeature): HpsgDoseFeature => {
      const prior = value.actionBinding;
      return prior && !prior.administration && selectedActionOrigin(prior.frame) === origin &&
        frame.args.indexOf(prior.argument) >= 0
        ? { ...value, actionBinding: { ...prior, frame } } : value;
    };
    const selectedDose = selectDose(dose);
    const selectedEvents = events.map(event => event.owner && selectedActionOrigin(event.owner) === origin
      ? { ...event, owner: frame } : event);
    const syntax = synsem.cont.eventSyntax;
    const prior = selectedActionBinding(frame)!;
    replaceSelectedActionEvents(frame, prior.events.map(event =>
      selectedEvents.find(selected => selected.source === event.source) ?? event));
    return { ...synsem, head: { ...synsem.head, dose: selectedDose }, valence: { ...synsem.valence,
      instructionActions: [frame],
      instructionAmounts: synsem.valence.instructionAmounts?.map(amount => {
        const current = amount.dose === dose ? selectedDose : selectDose(amount.dose);
        return current === amount.dose ? amount : { ...amount, dose: current };
      }),
      instructionDirectives: synsem.valence.instructionDirectives?.map(directive =>
        selectedActionOrigin(directive.frame) === origin ? { ...directive, frame } : directive),
      temporal: { ...temporal, clocks: temporal.clocks.map(value =>
        value === clock || value.owner && selectedActionOrigin(value.owner) === origin
          ? { ...value, owner: frame } : value) }
    }, cont: { ...synsem.cont, eventSelections: selectedEvents,
      ...(syntax?.kind === "phrase" ? { eventSyntax: { ...syntax,
        selection: selectedEvents.find(event => event.source === syntax.selection.source) ?? syntax.selection } } : {}) } };
  }
  return synsem;
}

/** A measured material or the preparation's selected Theme owns its
 * numeric daughter. The caller checks that daughter's source extent. */
export function selectedMeasuredComplement(action: AdviceFrame, argument: AdviceArgument, dose: HpsgDoseFeature): boolean {
  const quantity = argument.quantity;
  return !!quantity && (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance ||
    argument.role === AdviceArgumentRole.Theme &&
      actionLexicalValences.get(selectedActionOrigin(action))?.dose?.actionBinding?.argument === argument) &&
    quantity.value === dose.value && quantity.unit === dose.unit && quantity.comparator === dose.comparator &&
    quantity.range?.low === dose.range?.low && quantity.range?.high === dose.range?.high;
}

/** Selected measured complements keep their own source. An unbound numeric
 * reading cannot borrow a Duration or join an Amount to its Destination. */
export function selectedDurationAcceptsDose(
  actions: readonly AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  sources: readonly TextRange[] | undefined
): boolean {
  if (!actions?.length || !dose || dose.actionBinding || dose.clinicalQuantity || dose.defaulted ||
      !sources?.length || dose.value === undefined && !dose.range) return true;
  const conflicts = (action: AdviceFrame, argument: AdviceArgument): boolean => {
    if (!argument.span) return false;
    // A selected Clock owns its hour, including the endpoint of a
    // warning. That numeral cannot supply a second unbound Amount.
    if (!argument.quantity && !dose.unit && !dose.range && isClockTimeArgument(argument))
      return sources.some(source => source.start === argument.span!.start && source.end < argument.span!.end);
    if (!argument.quantity) return false;
    if (selectedMeasuredComplement(action, argument, dose))
      return sources.some(source => argument.span!.start <= source.start && source.end <= argument.span!.end);
    // An occurrence count selects its own numeral. The same source
    // cannot satisfy a second Dose, even with the same numeric value.
    if (isRepeatOccurrence(argument) || argument.role === AdviceArgumentRole.Duration && !dose.unit)
      return sources.some(source => argument.span!.start <= source.start && source.end <= argument.span!.end);
    if (argument.role !== AdviceArgumentRole.Destination || !dose.range) return false;
    return sources.some(source => source.start < argument.span!.start && argument.span!.end <= source.end &&
      action.args.some(amount => amount.role === AdviceArgumentRole.Amount && amount.quantity && amount.span &&
        amount.span.start === source.start && amount.span.end <= argument.span!.start));
  };
  return !actions.some(action => {
    if (action.args.some(argument => conflicts(action, argument))) return true;
    const medium = intrinsicActionDirective(action)?.preparedMedium;
    return medium && conflicts(action, medium);
  });
}

/** Open bound amounts remain chart daughters until their selected head is present. */
export function hasOpenActionDose(synsem: HpsgSynsem): boolean {
  const binding = synsem.head.dose?.actionBinding;
  if (!binding) return false;
  if (synsem.head.dose?.attachmentClass !== "procedure" &&
      !doseBindingAcceptsMethod(synsem.head.dose, synsem.head.method)) return true;
  const actions = synsem.valence.instructionActions;
  if (!actions?.length) return true;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  return hasOrderedActionOrigins(actions) ? orderedOriginPosition(actions, owner) < 0 :
    !actions.some(frame => selectedActionOrigin(frame) === owner);
}

function overlaps(left: TextRange, right: TextRange): boolean {
  return left.start < right.end && right.start < left.end;
}

type AccompanimentAmount = NonNullable<HpsgInstructionDirective["accompanimentAmounts"]>[number];

function accompanimentDose(frame: AdviceFrame, candidate: AccompanimentAmount): HpsgDoseFeature {
  const quantity = candidate.amount.quantity!;
  return { value: quantity.value, range: quantity.range, unit: quantity.unit,
    comparator: quantity.comparator, attachmentClass: "administration",
    actionBinding: { frame, argument: candidate.amount, nominal: candidate.nominal } };
}

/** The WITH daughter and the original declared Material share this exact
 * lexical argument. The amount never comes from a different reading of
 * the same span, even when both readings carry the same number. */
function originalWithMaterial(event: HpsgEventSelection, daughter: HpsgEventComplement, owner: AdviceFrame) {
  const nominal = daughter.nominal.argument;
  return event.representation === "instruction" &&
    (!event.owner || selectedActionDescendsFrom(owner, event.owner)) &&
    daughter.relation === AdviceRelation.With && !daughter.nominal.action && !daughter.nominal.actionSynsem &&
    !daughter.quantity && !daughter.unresolved && nominal?.span &&
    (nominal.role === AdviceArgumentRole.Material || nominal.role === AdviceArgumentRole.Substance) ? nominal : undefined;
}

function soleOriginalWithAmount(owner: AdviceFrame, candidates: readonly AccompanimentAmount[],
  events: readonly HpsgEventSelection[], requireSelected: boolean) {
  let selected: AccompanimentAmount | undefined;
  for (const candidate of candidates) {
    if (!argumentContainsAmountOccurrence(candidate.nominal, candidate.amount) ||
        requireSelected && owner.args.indexOf(candidate.amount) < 0) continue;
    let witnessed = false;
    for (const event of events) {
      for (const daughter of event.daughters) {
        if (originalWithMaterial(event, daughter, owner) !== candidate.nominal) continue;
        witnessed = true;
        break;
      }
      if (witnessed) break;
    }
    if (!witnessed) continue;
    // Distinct original nominal daughters keep their unresolved alternatives.
    if (selected) return;
    selected = candidate;
  }
  return selected;
}

/** The actual Method and measured WITH nominal close the head's registered
 * optional Amount valence. Material-only and elapsed-only daughters cannot
 * fill that slot; cadence retains its independent selected scope. */
export function measuredAccompanimentDaughters(
  left: HpsgSynsem, right: HpsgSynsem
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const close = (target: HpsgSynsem, adjunct: HpsgSynsem): HpsgSynsem | undefined => {
    const method = target.head.method, actions = target.valence.instructionActions;
    if (!method?.sourceRange || !actions?.length || target.head.dose || adjunct.head.dose || adjunct.head.method)
      return undefined;
    const owner = selectedMethodOccurrence(actions, method);
    if (!owner) return undefined;
    const index = actions.indexOf(owner), occurrences = selectedActionOccurrences(actions);
    if (owner.polarity === AdvicePolarity.Negate || owner.force === AdviceForce.Warning ||
        owner.force === AdviceForce.Caution || adjunct.valence.instructionActions?.some(frame =>
          occurrences.current(frame) !== owner)) return undefined;
    let candidates: readonly AccompanimentAmount[] | undefined;
    for (const directive of target.valence.instructionDirectives ?? []) {
      const original = directive.accompanimentAmounts;
      if (!original?.length || occurrences.current(directive.frame) !== owner) continue;
      if (candidates && candidates !== original) return undefined;
      candidates = original;
    }
    if (!candidates) return undefined;
    const events = [...target.cont.eventSelections ?? [], ...adjunct.cont.eventSelections ?? []];
    const candidate = soleOriginalWithAmount(owner, candidates, events, false);
    if (!candidate) return;
    const frame = owner.args.indexOf(candidate.amount) >= 0 ? owner :
      preserveSelectedActionOrigin(owner, { ...owner, args: [...owner.args, candidate.amount] });
    const dose = accompanimentDose(frame, candidate);
    const selected = actions.slice(); selected[index] = frame;
    // The original WITH proof selects this Amount on the completed Action.
    // Publish it through the same reentrant carriers as every other
    // selected nominal, not a second row/lexical-origin substitution.
    return publishSelectedActionOccurrences({ ...target, head: { ...target.head, dose } },
      { ...method, headClass: "administration" }, selected);
  };
  const selectedLeft = close(left, right);
  if (selectedLeft) return { left: selectedLeft, right };
  const selectedRight = close(right, left);
  return selectedRight ? { left, right: selectedRight } : undefined;
}

/** An actual selected measured nominal discharges the exact Amount licensed
 * by its selected head. Source containment and typed quantity must both agree. */
function measuredComplementDose(
  frame: AdviceFrame, event: HpsgEventSelection, selectedAmounts?: readonly HpsgInstructionAmount[]
): HpsgDoseFeature | undefined {
  if (event.representation !== "instruction") return undefined;
  // A Dose witness needs an actual measured argument with an authored
  // source. Avoid resolving lexical and selected owners without one.
  let measured = false;
  if (event.arguments) for (const argument of event.arguments) {
    if (argument?.quantity && argument.span) { measured = true; break; }
  }
  if (!measured) return undefined;
  const closed = intrinsicActionDirective(frame)?.accompanimentAmounts?.find(candidate =>
    frame.args.indexOf(candidate.amount) >= 0);
  const lexicalDose = actionLexicalValences.get(selectedActionOrigin(frame))?.dose ??
    (closed ? accompanimentDose(frame, closed) : undefined);
  const binding = lexicalDose?.actionBinding;
  // Rebinding the same Event retains its actual Amount's selected scope. The
  // lexical license cannot promote a preparation's already procedural Dose.
  const selectedDose = binding && selectedAmounts?.find(member => {
    const candidate = member.dose.actionBinding;
    return candidate && candidate.argument === binding.argument &&
      selectedActionOrigin(candidate.frame) === selectedActionOrigin(binding.frame);
  })?.dose;
  const dose = selectedDose ?? lexicalDose;
  const amount = dose?.actionBinding?.argument, quantity = amount?.quantity, source = amount?.span;
  if (!quantity || !source) return undefined;
  return event.arguments?.some(argument => {
    const selected = argument.quantity, span = argument.span;
    return selected && span && span.start <= source.start && source.end <= span.end &&
      selected.value === quantity.value && selected.unit === quantity.unit &&
      selected.comparator === quantity.comparator &&
      selected.range?.low === quantity.range?.low && selected.range?.high === quantity.range?.high;
  }) ? dose : undefined;
}

/** The same original WITH/Amount receipt is read before and after the
 * registered constructor. Pending use observes a declared optional Amount;
 * a completed use may never recreate an Amount the constructor did not take. */
export function measuredWithAccompanimentDose(frame: AdviceFrame, event: HpsgEventSelection,
  stage: "pending" | "selected" = "selected"): HpsgDoseFeature | undefined {
  if (event.kind !== "complement" || event.daughters.length !== 1 || event.arguments?.length !== 1) return;
  const nominal = originalWithMaterial(event, event.daughters[0], frame);
  const material = event.arguments[0];
  if (!nominal?.span || material !== nominal || material.span?.end !== event.source.end ||
      material.relation !== AdviceRelation.With) return;
  const lexicalDose = actionLexicalValences.get(selectedActionOrigin(frame))?.dose;
  if (lexicalDose) {
    const binding = lexicalDose.actionBinding, amount = binding?.argument;
    if (lexicalDose.attachmentClass === "administration" && binding && !binding.preparation &&
        selectedActionDescendsFrom(frame, binding.frame) && amount && frame.args.indexOf(nominal) >= 0 && frame.args.indexOf(amount) >= 0 &&
        argumentContainsAmountOccurrence(nominal, amount)) return lexicalDose;
    return;
  }
  const candidates = intrinsicActionDirective(frame)?.accompanimentAmounts;
  const selected = candidates && soleOriginalWithAmount(frame, candidates, [event], stage === "selected");
  if (selected) return accompanimentDose(frame, selected);
}

/** A nonfinite procedure's own selected measure can qualify a separate
 * administration, but cannot itself supply another medication occurrence. */
export function selectedMeasuredActivityMaterial(event: HpsgEventSelection): boolean {
  if (event.kind !== "complement" || event.representation !== "instruction" ||
      event.condition || event.timing || event.daughters.length !== 1) return false;
  const daughter = event.daughters[0], nominal = daughter.nominal, action = nominal.action;
  const inner = nominal.actionSynsem, binding = inner?.head.dose?.actionBinding;
  if (daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After ||
      daughter.quantity || daughter.unresolved || !action || !inner?.head.method?.procedureHead ||
      !binding || binding.preparation || binding.administration || inner.head.schedule || inner.valence.prn ||
      inner.valence.instructionActions?.length !== 1 ||
      inner.valence.instructionActions[0] !== action ||
      intrinsicActionDirective(action)?.activityForm !== "nonfinite" ||
      action.polarity || action.modality || action.span.end !== event.source.end ||
      action.args.indexOf(binding.argument) < 0 || selectedActionOrigin(binding.frame) !== selectedActionOrigin(action)) return false;
  const material = inner.cont.eventSelections;
  return material?.length === 1 && material[0].owner === action &&
    material[0].source.end === action.span.end &&
    measuredWithAccompanimentDose(action, material[0])?.actionBinding?.argument === binding.argument;
}

/** The recurring marker and its nominal are a single Time on an
 * instruction. Neither component alone conveys the recurrence. */
export function recurringInstructionTime(event: HpsgEventSelection): AdviceArgument | undefined {
  const part = event.daughters.length === 1 && event.daughters[0];
  if (!part || !part.recurring || part.relation || part.quantity || part.unresolved ||
      !part.nominal.event) return;
  const code = part.nominal.event.timing;
  return { role: AdviceArgumentRole.Time, text: event.sourceText, span: event.source,
    normalized: code, authoredPhrase: true, i18n: recurringEventLabels(code) };
}

/** The selected action and event nominal may name the same Time with its
 * declared event value or concept label. Preserve that actual action reading
 * when both daughters identify the exact same nominal occurrence. */
function selectEventTimeReading(frame: AdviceFrame, event: HpsgEventSelection): HpsgEventSelection {
  // A single quantified coordination remains one argument of its
  // governing action. Both the Event daughters and their connective
  // must agree with the lexical Time across the entire occurrence.
  if (event.representation === "instruction" && event.kind === "coordination" &&
      event.daughters[0].recurring && frame.predicate.semanticClass === "repeat") {
    for (const time of frame.args) {
      const members = time.components;
      if (!members || members.length !== event.daughters.length * 2 - 1 ||
          time.span?.start !== event.source.start || time.span.end !== event.source.end ||
          !time.authoredPhrase || !isLocalRepeatEvent(time)) continue;
      if (!event.daughters.every((part, i) => !part.quantity && !part.relation &&
          part.nominal.event?.timing === members[2 * i].text &&
          (!i || coordinationConnectorKind(members[2 * i - 1].text) === event.coordination))) continue;
      const args = [time];
      return { ...event, arguments: args,
        ...(event.timing ? { timing: { ...event.timing, arguments: args } } : {}) };
    }
  }
  if (event.representation !== "instruction" ||
      event.arguments?.length !== event.daughters.length) return event;
  let changed = false;
  const args = event.arguments.map((argument, index) => {
    const daughter = event.daughters[index];
    if (argument.role !== AdviceArgumentRole.Time || !argument.span || daughter.timing ||
        !daughter.nominal.event) return argument;
    // The generic measured Event has only an authored Time placeholder.
    // When the selected head already owns this entire measured complement,
    // retain its actual Time, including the governor and both range ends.
    // A mixed-unit range has no single quantity in the Action vocabulary.
    const measure = daughter.quantity;
    if (event.owner === frame && event.kind === "complement" && event.daughters.length === 1 &&
        measure && !measure.bound && !measure.comparator && !daughter.unresolved &&
        (daughter.relation === "before" || daughter.relation === "after") &&
        argument.authoredPhrase && argument.span === event.source && !argument.relation && !argument.quantity) {
      for (const time of frame.args) {
        if (time.role !== AdviceArgumentRole.Time || time.relation !== daughter.relation ||
            time.span?.start !== event.source.start || time.span.end !== event.source.end) continue;
        const quantity = time.quantity;
        if (quantity) {
          if (time.normalized !== daughter.nominal.event.timing || quantity.unit !== measure.unit ||
              quantity.comparator || (measure.ranged ? quantity.range?.low : quantity.value) !== measure.value) continue;
        } else if (!measure.ranged || time.normalized) continue;
        changed = true;
        return time;
      }
      // A dependent Repeat selects the whole measured Event. Retain
      // its exact offset and governor on Time so the local indication
      // cannot migrate to the preceding administration.
      if (frame.predicate.semanticClass === "repeat" && frame.force === AdviceForce.Sequence &&
          !measure.ranged && !actionLexicalValences.get(selectedActionOrigin(frame))?.dose) {
        changed = true;
        return { role: AdviceArgumentRole.Time, text: event.sourceText, span: event.source,
          normalized: daughter.nominal.event.timing,
          relation: daughter.relation === "before" ? AdviceRelation.Before : AdviceRelation.After,
          quantity: { value: measure.value, unit: measure.unit } };
      }
    }
    // A recurring Event takes the entire quantified Time. The nominal
    // alone cannot replace its quantifier or the complete translated label.
    if (daughter.recurring && event.daughters.length === 1 && !daughter.relation && !daughter.quantity) {
      const recurring = frame.args.find(value => value.role === AdviceArgumentRole.Time && value.authoredPhrase &&
        !value.quantity && !value.relation && value.normalized === daughter.nominal.event!.timing &&
        value.span?.start === event.source.start && value.span.end === event.source.end);
      if (recurring) {
        if (recurring !== argument) changed = true;
        return recurring;
      }
      if (frame.polarity === AdvicePolarity.Negate) {
        const time = recurringInstructionTime(event);
        if (time) { changed = true; return time; }
      }
    }
    const existing = frame.args.find(value => value.role === AdviceArgumentRole.Time && value.span &&
      value.span.start === argument.span!.start && value.span.end === argument.span!.end &&
      value.normalized === daughter.nominal.event!.timing);
    if (!existing || existing.normalized === argument.normalized) return argument;
    changed = true;
    return { ...argument, normalized: existing.normalized };
  });
  return changed ? { ...event, arguments: args,
    ...(event.timing ? { timing: { ...event.timing, arguments: args } } : {}) } : event;
}

/** A complete registered relation choice may discharge a provisional Time
 * without donating another action frame or argument to its selected head. */
function hasRegisteredEventAdvice(event: HpsgEventSelection): boolean {
  return event.kind === "relation-coordination" && event.representation === "instruction" &&
    !!event.instruction?.coding?.code && event.instruction.frames?.length === 0;
}

/** An actual governed Material is an argument of its selected Action. The
 * provisional nominal row supplies source evidence until that valence closes. */
function boundMaterialComplement(frame: AdviceFrame, event: HpsgEventSelection): boolean {
  if (event.representation !== "instruction" || event.timing || event.instruction?.coding ||
      event.daughters.length !== 1 || event.arguments?.length !== 1) return false;
  const daughter = event.daughters[0], argument = event.arguments[0];
  if (daughter.quantity || daughter.nominal.action || daughter.nominal.event ||
      (daughter.nominal.kind !== "substance" && daughter.nominal.kind !== "material") ||
      (argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material) ||
      frame.args.indexOf(argument) < 0) return false;
  if (daughter.argumentRelation && !daughter.relation) {
    return argument.relation === daughter.argumentRelation;
  }
  // The current warning owns this exact WITH argument. Its uncoded local
  // administration row is provisional; the independent Directive row carries
  // the prohibition without treating the local frame as another occurrence.
  return event.kind === "complement" && !daughter.argumentRelation &&
    daughter.relation === AdviceRelation.With && argument.relation === AdviceRelation.With &&
    frame.force === AdviceForce.Warning && frame.polarity === AdvicePolarity.Negate &&
    event.instruction?.attachment === "administration" && !event.instruction.i18n;
}

/** A temporal governor selects the whole unresolved workflow. Its internal
 * Material does not turn the opaque nominal into another administration. */
export function opaqueWorkflowArgument(event: HpsgEventSelection): boolean {
  const nominal = event.daughters.length === 1 ? event.daughters[0].nominal : undefined;
  // A fronted Activity with a governed Material also supplies a single
  // authored Time. Its nominal remains typed, but the full instruction
  // has no independent Action or separate medication argument.
  return !!nominal?.adjuncts?.length && (nominal.kind === "opaque" && !nominal.argument ||
      !!event.initialActivity && nominal.kind === "activity" && !nominal.action && !nominal.actionSynsem) &&
    !event.timing && !event.instruction?.coding && event.arguments?.length === 1 &&
    event.arguments[0].role === AdviceArgumentRole.Time && !!event.arguments[0].authoredPhrase;
}

/** Only the already selected arguments or the actual local Action
 * view can follow its proved occurrence to a new owner. */
function completeRetainedEvent(owner: AdviceFrame, event: HpsgEventSelection,
  context?: HpsgUnificationContext): HpsgEventSelection {
  const retainedArguments = event.arguments?.length &&
    event.arguments.every(argument => owner.args.indexOf(argument) >= 0);
  const local = event.instruction?.frames?.length === 1 ? event.instruction.frames[0] : undefined;
  const localView = local && event.instruction?.attachment === "administration" &&
    event.arguments?.length && local.args.length === event.arguments.length &&
    local.args.every((argument, index) => argument === event.arguments![index]) &&
    local.span.start === event.source.start && local.span.end === event.source.end;
  const actionEvent = eventHasActionDaughter(event);
  return retainedArguments || localView || actionEvent
    ? completeBoundEvent(owner, event, actionEvent, undefined, context) : event;
}

/** Complete one actual Event view once within its operation. Its own
 * selected owner and row remain nominal constructor inputs. */
function completeBoundEvent(
  frame: AdviceFrame, event: HpsgEventSelection, actionEvent: boolean,
  ownerInstruction?: CanonicalAdditionalInstructionExpr, context?: HpsgUnificationContext
): HpsgEventSelection {
  if (!context) return completeEventValue(frame, event, actionEvent, ownerInstruction);
  const table = refinementIndex(context);
  const key = table.ports.intern([
    { kind: "value", value: ["completed-event", actionEvent] },
    { kind: "nominal", origin: frame }, { kind: "nominal", origin: event },
    ownerInstruction ? { kind: "nominal", origin: ownerInstruction } : { kind: "absent" }
  ]).id;
  return table.events[key] ??= completeEventValue(frame, event, actionEvent, ownerInstruction);
}

/** Complete the derived row only while its selected binding is still private. */
function completeEventValue(
  frame: AdviceFrame, event: HpsgEventSelection, actionEvent: boolean,
  ownerInstruction?: CanonicalAdditionalInstructionExpr
): HpsgEventSelection {
  if (actionEvent) return event.owner === frame ? event : { ...event, owner: frame };
  const full = ownerInstruction ?? event.instruction;
  const original = full?.frames?.length === 1 ? full.frames[0] : undefined;
  // The unresolved Event completed this provisional warning, rather than
  // adding an independent Time row. Publish the exact newly bound frame and
  // its extended source on the existing row; coded/localized rows are not
  // provisional. The earlier lexical frame alone ends before the anchor.
  if (ownerInstruction && original && original === event.owner &&
      selectedActionPredecessor(frame) === original && frame.sourceText &&
      event.daughters[0]?.unresolved && event.arguments?.length === 1 &&
      frame.args.indexOf(event.arguments[0]) >= 0 && frame.span.end === event.source.end)
    return { ...event, owner: frame,
      instruction: { ...ownerInstruction, text: frame.sourceText, frames: [frame] } };
  // A selected Activity may complete the same provisional warning as a
  // measured Time. Only the literal source row and its own source-language
  // echo follow the extended span. Independent translations stay local.
  if (ownerInstruction && original && event.arguments?.length === 1 &&
      event.arguments[0].role === AdviceArgumentRole.Activity && frame.args.indexOf(event.arguments[0]) >= 0 &&
      selectedActionPredecessor(frame) === original && frame.span.start === original.span.start &&
      original.span.end <= event.source.start && frame.span.end === event.source.end &&
      original.sourceText && ownerInstruction.text === original.sourceText &&
      frame.sourceText.length === frame.span.end - frame.span.start &&
      frame.sourceText.slice(0, original.span.end - frame.span.start) === original.sourceText &&
      !frame.sourceText.slice(original.span.end - frame.span.start, event.source.start - frame.span.start).trim() &&
      frame.sourceText.slice(event.source.start - frame.span.start) === event.sourceText) {
    const translations = ownerInstruction.i18n;
    const keys = translations && Object.keys(translations);
    if (!translations || keys?.length === 1 && translations[keys[0]] === original.sourceText)
      return { ...event, owner: frame, instruction: { ...ownerInstruction, text: frame.sourceText, frames: [frame],
        ...(translations && keys ? { i18n: { [keys[0]]: frame.sourceText } } : {}) } };
  }
  // A selected WITH complement completes its actual authored warning. Its
  // provisional adjunct row does not introduce another warning occurrence.
  if (full?.attachment === "independent" && !full.coding && original &&
      frame.force === AdviceForce.Warning && frame.polarity === AdvicePolarity.Negate &&
      selectedActionOrigin(original) === selectedActionOrigin(frame) &&
      original.span.start === frame.span.start && original.span.end === frame.span.end &&
      event.representation === "instruction" && event.daughters.length === 1 &&
      event.daughters[0].relation === AdviceRelation.With && event.arguments?.length &&
      event.arguments.every(argument => frame.args.indexOf(argument) >= 0)) {
    return { ...event, owner: frame,
      instruction: original === frame ? full : { ...full, frames: [frame] } };
  }
  if (boundMaterialComplement(frame, event)) return event.owner === frame && !event.instruction
    ? event : { ...event, owner: frame, instruction: undefined };
  const instruction = event.instruction;
  if (!event.arguments?.length || instruction?.attachment !== "administration") return event;
  // Keep the true Time argument on its owner. The unresolved source row
  // has no local Action of its own to replace with an administration.
  if (!original && !instruction.i18n && opaqueWorkflowArgument(event))
    return event.owner === frame ? event : { ...event, owner: frame };
  const provisional = !instruction.coding && !instruction.i18n && original &&
    original.force === AdviceForce.Instruction && original.authoredOccurrenceId === undefined &&
    original.predicate.lemma === "take" && original.predicate.semanticClass === "administration" &&
    intrinsicActionDirective(original) === undefined && intrinsicActionDirective(frame) !== undefined;
  const provisionalTake = provisional && frame.predicate.lemma !== original.predicate.lemma;
  // The opaque WITH argument of an explicit warning completes its direct
  // Object. Its provisional administration row has no separate imperative.
  if (provisionalTake && !ownerInstruction && frame.force === AdviceForce.Warning &&
      event.kind === "complement" && event.representation === "instruction" && !event.timing &&
      event.daughters.length === 1 && event.daughters[0].relation === AdviceRelation.With &&
      event.daughters[0].nominal.kind === "opaque" && event.arguments.length === 1) {
    const directive = intrinsicActionDirective(frame), argument = event.arguments[0];
    if (directive?.explicit && directive.safetyScopeTarget && frame.args.length === 2 &&
        frame.args[0].role === AdviceArgumentRole.Object && !frame.args[0].relation &&
        frame.args[1] === argument && argument.role === AdviceArgumentRole.Object &&
        argument.relation === AdviceRelation.With && frame.span.start < event.source.start &&
        frame.span.end === event.source.end && frame.sourceText) {
      return { ...event, owner: frame, instruction: { ...instruction,
        text: frame.sourceText, frames: [frame], attachment: "independent" } };
    }
  }
  const local: AdviceFrame = {
    ...frame,
    args: event.arguments.slice(),
    relation: event.arguments.find(argument => argument.relation)?.relation,
    span: { ...event.source },
    sourceText: event.sourceText
  };
  preserveSelectedActionOrigin(frame, local);
  // A bare governed Material starts with a provisional administration row.
  // Once its actual Action selects it, the same local view supplies its fallback
  // wording, including administration heads such as Apply. Authored, coded and
  // localized rows retain authority.
  const selectedInstruction: HpsgInstructionFeature = { ...instruction, frames: [local] };
  // A lexical row can also retain its administration's Amount. Once that
  // very argument remains on the selected head outside the local Event,
  // realize the same local frame as for a provisional accompaniment.
  const sharedAmount = original && !instruction.coding && !instruction.i18n &&
    frame.force === AdviceForce.Sequence && frame.predicate.semanticClass === "administration" &&
    !frame.modality && frame.polarity !== AdvicePolarity.Negate &&
    selectedActionOrigin(original) === selectedActionOrigin(frame) &&
    original.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity &&
      argument.span && argument.span.end <= event.source.start && frame.args.indexOf(argument) >= 0) &&
    !event.arguments.some(argument => argument.authoredPhrase);
  if ((provisionalTake || sharedAmount) && event.arguments.every(argument => argument.role === AdviceArgumentRole.Substance ||
      argument.role === AdviceArgumentRole.Material ||
      // An Object of accompaniment also belongs to the selected Action.
      // Preserve its own relation, authored phrases and provider wording.
      argument.role === AdviceArgumentRole.Object && relationHasSemanticClass(argument.relation, "accompaniment") &&
        !argument.authoredPhrase && frame.args.indexOf(argument) >= 0)) {
    // The provider has already seen the provisional frame. Preserve any
    // distinct result and never replay that callback on the bound view.
    const supplied = (sharedAmount || event.arguments.some(argument => argument.role === AdviceArgumentRole.Object)) &&
      hasRegisteredReferenceWording(frame.polarity === AdvicePolarity.Negate);
    if (!supplied) selectedInstruction.wordingIntent = "selected-action-or-source";
    else if (instruction.text) {
      const mode = instruction.wordingIntent, prior = instruction.frames?.length === 1 ? instruction.frames[0] : undefined;
      selectedInstruction.wordingIntent = { kind: "default-accompaniment-if-stock", source: original,
        ...(prior && (mode === "selected-action-or-source" || mode === "selected-advice-or-source")
          ? { prior: { mode, frame: prior } } : {}) };
    }
  } else if (provisional && instruction.text && frame.predicate.lemma === original.predicate.lemma &&
      frame.force === AdviceForce.Instruction && frame.modality && !original.modality &&
      frame.polarity !== AdvicePolarity.Negate && !event.arguments.some(argument => argument.authoredPhrase) &&
      !hasRegisteredReferenceWording(false)) {
    // The nominal already supplied the body. Its selected head also owns
    // the modal. Keep provider wording and authored phrases intact.
    selectedInstruction.wordingIntent = "apply-selected-modality";
  }
  return { ...event, instruction: selectedInstruction, owner: frame };
}

/** Publishing a complete Action row may replace the local Event row.
 * That is not a second selection of the same arguments. Require the actual
 * owner in both views, the original typed daughters and a fixed point for
 * the argument splice. Origin, wording or overlap alone do not suffice. */
function retainedEventArguments(
  frame: AdviceFrame, event: HpsgEventSelection, previous: HpsgEventSelection
): boolean {
  const row = event.instruction, selected = event.arguments;
  if (row?.attachment !== "independent" || row.frames?.length !== 1 || row.frames[0] !== frame ||
      event.owner !== frame || frame.force === AdviceForce.Warning ||
      event.representation !== "instruction" || !selected?.length ||
      previous.kind !== event.kind || previous.start !== event.start || previous.end !== event.end ||
      previous.sourceText !== event.sourceText || previous.coordination !== event.coordination ||
      previous.immediateBase !== event.immediateBase || previous.initialActivity !== event.initialActivity ||
      previous.alternativeDaughters !== event.alternativeDaughters ||
      previous.representation !== event.representation || previous.arguments !== selected ||
      previous.source !== event.source || previous.daughters !== event.daughters ||
      previous.timing !== event.timing || previous.condition !== event.condition ||
      previous.administration !== event.administration || previous.inheritedAdministration !== event.inheritedAdministration ||
      frame.span.start > event.source.start || event.source.end > frame.span.end) return false;
  let matched = 0;
  for (const argument of frame.args) {
    if (!argument.span || !overlaps(argument.span, event.source)) {
      if (matched && matched < selected.length) return false;
      continue;
    }
    if (argument.quantity || argument !== selected[matched]) return false;
    matched++;
  }
  return matched === selected.length;
}

interface EventBindingFact { frame?: AdviceFrame; binding?: BoundAction }

/** An Event binding is a constructor over the actual selected daughters.
 * Native publication may replace a private binding, so retain that state
 * as an input and reuse only a result whose published state still matches. */
function selectedEventBindingFact(context: HpsgUnificationContext | undefined,
  frame: AdviceFrame, event: HpsgEventSelection, prior: BoundAction | undefined,
  sourceText: ((start: number, end: number) => string) | undefined,
  instruction: CanonicalAdditionalInstructionExpr | undefined): EventBindingFact | undefined {
  if (!context || !canPlanNativeUnification(context)) return undefined;
  const table = refinementIndex(context);
  const ports: NativeObservedPort[] = [
    { kind: "value", value: "event-binding" },
    { kind: "nominal", origin: frame }, { kind: "nominal", origin: event },
    prior ? { kind: "nominal", origin: prior } : { kind: "absent" },
    sourceText ? { kind: "nominal", origin: sourceText } : { kind: "absent" },
    instruction ? { kind: "value", value: instruction } : { kind: "absent" }
  ];
  // Lexical proofs can supply equal closed instruction rows. Their shells
  // do not add an owner; retain every row value and its actual frame owners.
  for (const actual of instruction?.frames ?? []) ports.push({ kind: "nominal", origin: actual });
  const key = table.ports.intern(ports).id;
  return table.eventBindings[key] ??= {};
}

function bindEvent(
  frame: AdviceFrame, event: HpsgEventSelection,
  sourceText?: (start: number, end: number) => string,
  ownerInstruction?: CanonicalAdditionalInstructionExpr, context?: HpsgUnificationContext
): AdviceFrame {
  // The selected binding target can complete a scoped Event's earlier
  // actual owner. Normalize that native view before publishing its fact;
  // a sibling reading with the same origin is not a predecessor.
  if (context && event.owner && event.owner !== frame) {
    if (selectedActionDescendsFrom(frame, event.owner)) {
      const change: Pick<HpsgEventSelection, "owner" | "representation" | "arguments" | "instruction" | "administration"> &
        Partial<Pick<HpsgEventSelection, "condition" | "inheritedAdministration">> = {
        owner: frame, representation: event.representation, arguments: event.arguments,
        instruction: event.instruction, administration: event.administration
      };
      if ("condition" in event) change.condition = event.condition;
      if ("inheritedAdministration" in event) change.inheritedAdministration = event.inheritedAdministration;
      event = refineSelectedEvent(context, event, change);
    }
  }
  const actionEvent = event.daughters.some(daughter => daughter.nominal.action || daughter.nominal.administrationRange);
  const registeredAdvice = !event.arguments?.length && hasRegisteredEventAdvice(event);
  if (!actionEvent && !event.arguments?.length && event.representation !== "schedule" && !registeredAdvice) return frame;
  const prior = selectedActionBinding(frame);
  if (prior && prior.events.indexOf(event) >= 0) return frame;
  const fact = selectedEventBindingFact(context, frame, event, prior, sourceText, ownerInstruction);
  if (fact?.frame && selectedActionBinding(fact.frame) === fact.binding) return fact.frame;
  const withoutActivity = actionEvent && event.daughters.every(daughter => daughter.relation === "without") &&
    (frame.polarity === AdvicePolarity.Negate || event.daughters.some(daughter => !daughter.nominal.action));
  let selected = actionEvent && !withoutActivity ? [] : event.arguments ?? [];
  // A lexical Site and its Manner can precede an intervening cadence.
  // The selected Activity still belongs to that same head. Share the
  // actual registered argument without converting its executable timing
  // into a separate instruction or replacing an existing local reading.
  if (!actionEvent && !selected.length && event.representation === "schedule" &&
      event.timing?.arguments.length === 1 && event.owner === frame && frame.span.end <= event.source.start) {
    const activity = event.timing.arguments[0];
    if (activity.role === AdviceArgumentRole.Activity && activity.conceptId && !activity.quantity &&
        (activity.relation === AdviceRelation.Before || activity.relation === AdviceRelation.After) &&
        frame.args.some(argument => argument.role === AdviceArgumentRole.Site) &&
        frame.args.some(argument => argument.role === AdviceArgumentRole.Manner) &&
        !frame.args.some(argument => argument.role === AdviceArgumentRole.Activity))
      selected = event.timing.arguments;
  }
  // An untyped Object can reach through earlier members of a
  // coordinated Event, leaving only the last Time on the Action.
  // Use the complete selected timing arguments for that occurrence.
  // Otherwise an alternative could inherit a different member's Time.
  const timing = event.timing?.arguments;
  const completeTime = !selected.length && event.owner === frame && event.kind === "coordination" &&
    event.representation === "schedule" && timing?.length && timing.every(a => a.role === AdviceArgumentRole.Time) &&
    event.daughters.every(d => d.nominal.event && !d.quantity && !d.unresolved && !d.relation) &&
    frame.args.some(a => a.role === AdviceArgumentRole.Object && a.span?.start === event.source.start &&
      a.span.end < event.source.end && !hasAdviceArgumentFacts(a) && !a.sourceId && !a.authoredPhrase &&
      !a.sourceExtensions?.length && timing[0].span && timing[0].span.start < a.span.end) &&
    frame.args.some(a => a.role === AdviceArgumentRole.Time && a.span &&
      event.source.start < a.span.start && a.span.end === event.source.end) &&
    frame.args.every(a => a.role !== AdviceArgumentRole.Time || !a.span || !overlaps(a.span, event.source) ||
      !a.quantity && !a.relation && !a.sourceId && !a.sourceExtensions?.length && !a.authoredPhrase &&
        !a.components?.length && a.span.end === event.source.end);
  if (completeTime) selected = timing;
  const previous = prior?.events.find(value =>
    value.source.start === event.source.start && value.source.end === event.source.end);
  const eventRelation = withoutActivity && selected.length === 1 && selected[0].role === AdviceArgumentRole.Activity
    ? AdviceRelation.Without : event.daughters.length === 1 &&
    event.daughters[0].nominal.argument?.role === AdviceArgumentRole.Activity &&
    (event.daughters[0].relation === "before" || event.daughters[0].relation === "after")
      ? event.daughters[0].relation as AdviceRelation
      : event.owner && event.source.end <= selectedActionOrigin(frame).span.start
        ? preposedActivityRelation(event) : undefined;
  if (previous && context && !ownerInstruction && !actionEvent && prior?.sourceText === sourceText &&
      (frame.relation !== undefined || !eventRelation) &&
      retainedEventArguments(frame, event, previous) && canPlanNativeUnification(context) &&
      (!sourceText || sourceText(frame.span.start, frame.span.end) === frame.sourceText)) return frame;
  const supersededArguments = previous && previous.representation !== event.representation
    ? previous.arguments : undefined;
  const selectedAmount = measuredComplementDose(frame, event)?.actionBinding?.argument;
  let insertion = frame.args.length;
  let dischargedRelation = false, retainedRelation = false;
  // A governed Time may be expressed by the schedule alone. Its
  // governor cannot qualify an earlier unmarked Time on the same head.
  if (event.representation === "schedule" && frame.relation && event.timing &&
      event.timing.arguments.length > 1 && frame.args.length === 1) {
    const first = frame.args[0], time = event.timing.arguments[0];
    if (first.role === AdviceArgumentRole.Time && !first.relation && first.span &&
        time.role === AdviceArgumentRole.Time && !time.relation &&
        time.span?.start === first.span.start && time.span.end === first.span.end &&
        event.timing.arguments.some(t => t.role === AdviceArgumentRole.Time &&
          t.relation === frame.relation && t.span && t.span.start >= first.span!.end))
      dischargedRelation = true;
  }
  // Equal offsets can form one coordinated Schedule without an
  // utterance link. The same argument identities discharge here.
  const measuredList = event.kind === "coordination" && event.representation === "schedule" &&
    event.coordination === "conjunction" && event.daughters.length > 1 &&
    event.daughters.every(part => part.nominal.event && !part.unresolved && part.quantity) && context?.sourceTokens;
  const args: AdviceArgument[] = [];
  for (const argument of frame.args) {
    if (measuredList && argument.span &&
        (argument.role === AdviceArgumentRole.Duration &&
          event.daughters.some(part => selectedOffsetArgument(argument, part, measuredList)) ||
         argument.role === AdviceArgumentRole.Activity && !argument.quantity &&
          unannotatedCoordinatedArgument(argument) && argument.span.end === event.source.end &&
          event.daughters.some(part => part.relation === argument.relation &&
            measuredList[part.nominal.start]?.sourceStart === argument.span!.start))) {
      dischargedRelation ||= !!frame.relation && frame.relation === argument.relation;
      continue;
    }
    // A measured nominal phase can contain another possible Action.
    // The chosen schedule owns that Activity, including any provisional
    // prefix ending before the inner head. Other arguments stay local.
    if (event.representation === "schedule" && event.daughters.length === 1 &&
        event.daughters[0].nominal.eventPhase === "nominal" && event.daughters[0].quantity &&
        event.timing?.schedule.activityTiming?.length === 1 &&
        argument.role === AdviceArgumentRole.Activity && argument.span && !argument.quantity &&
        argument.relation === event.daughters[0].relation && unannotatedCoordinatedArgument(argument) &&
        argument.span.start === context?.sourceTokens?.[event.daughters[0].nominal.start]?.sourceStart &&
        argument.span.end <= event.source.end) {
      dischargedRelation ||= !!frame.relation && frame.relation === argument.relation;
      continue;
    }
    // A provisional Activity can extend beyond the actual meal or lie
    // entirely within its coordinated calendar phrase. The selected
    // temporal daughter owns that relation in both cases.
    const provisionalScheduleNominal = argument.role === "object" || argument.role === "theme" ||
      completeTime && argument.role === AdviceArgumentRole.Time ||
      argument.role === AdviceArgumentRole.Activity && !argument.conceptId && !argument.codings?.length &&
      !argument.coding && !argument.quantity && !argument.components?.length && !argument.i18n &&
      argument.span && event.source.start <= argument.span.start &&
      event.daughters.some(daughter => daughter.nominal.kind === "event" && daughter.relation === argument.relation &&
        (argument.span!.end > event.source.end || daughter.recurring === "calendar" && daughter.relation ||
          event.kind === "coordination" && daughter === event.daughters[0] && daughter.relation &&
          argument.span!.end === event.source.end && event.timing?.arguments[0]?.span?.start === argument.span!.start &&
          event.daughters.every(part => part.nominal.event)));
    if (registeredAdvice) {
      const source = argument.span;
      if (argument.role === AdviceArgumentRole.Time && source &&
          event.source.start <= source.start && source.end <= event.source.end &&
          !argument.quantity && !argument.conceptId && !argument.coding &&
          !argument.codings?.length && !argument.i18n && !argument.components?.length) {
        dischargedRelation ||= !!frame.relation && argument.relation === frame.relation;
        continue;
      }
      retainedRelation ||= !!frame.relation && argument.relation === frame.relation;
      args.push(argument);
      continue;
    }
    // An exact schedule resolves an untyped nominal such as "1 hour". A
    // selected Time/Duration remains a source daughter of its authored action;
    // canonical schedule coverage decides only whether its wording is emitted.
    const retainedActivity = argument.role === AdviceArgumentRole.Activity &&
      event.representation === "schedule" && (event.timing?.arguments.indexOf(argument) ?? -1) >= 0;
    if (supersededArguments?.indexOf(argument) !== undefined && supersededArguments.indexOf(argument) >= 0 &&
        !retainedActivity ||
        argument !== selectedAmount && argument.span && overlaps(argument.span, event.source) &&
        (event.representation !== "schedule" || provisionalScheduleNominal)) {
      insertion = Math.min(insertion, args.length);
      if (event.daughters.some(daughter => daughter.nominal.administrationRange))
        dischargedRelation ||= !!frame.relation && argument.relation === frame.relation;
    } else {
      if (event.daughters.some(daughter => daughter.nominal.administrationRange))
        retainedRelation ||= !!frame.relation && argument.relation === frame.relation;
      args.push(argument);
    }
  }
  args.splice(insertion, 0, ...selected);
  if (boundMaterialComplement(frame, event) && frame.span.start <= event.source.start &&
      event.source.end <= frame.span.end && args.length === frame.args.length &&
      args.every((argument, index) => argument === frame.args[index])) return frame;
  // A canonical schedule with no changed action argument does not enlarge
  // that action's authored source or turn its temporal text into a local tail.
  if (!selected.length && args.length === frame.args.length && !dischargedRelation) return frame;
  // Each selected complement owns its relation. A later event cannot impose
  // its governor on an unrelated Time. Only a registered choice that discharged
  // the sole owner of the provisional governor also clears that summary.
  const relation = dischargedRelation && !retainedRelation ? undefined : frame.relation ?? eventRelation;
  let span = actionEvent && !withoutActivity ? frame.span : { start: Math.min(frame.span.start, event.source.start),
    end: Math.max(frame.span.end, event.source.end) };
  const head = intrinsicActionDirective(frame)?.head;
  // The selected anonymous administration now owns its Amount. The current
  // procedure ends at its actual remaining arguments; its lexical origin keeps
  // the provisional full envelope and the Event retains the complete daughter.
  if (event.daughters.some(daughter => daughter.nominal.administrationRange) &&
      head && head.start === frame.span.start && head.end <= event.source.start &&
      args.every(argument => argument.span && argument.span.end <= event.source.start))
    span = { start: head.start, end: args.reduce((end, argument) => Math.max(end, argument.span!.end), head.end) };
  const provenance = sourceText ?? prior?.sourceText;
  const next: AdviceFrame = {
    ...frame, args, span, relation,
    ...(provenance ? { sourceText: provenance(span.start, span.end) } : {})
  };
  const selectedEvents = (prior?.events ?? []).filter(value => value !== previous);
  // An additional Event (for example, a meal) leaves an already
  // selected indication bound while its argument remains present.
  recordSelectedActionRefinement(frame, next, { events: selectedEvents,
    localPrn: prior?.localPrn && args.indexOf(prior.localPrn) >= 0 ? prior.localPrn : undefined,
    sourceText: provenance, dischargedArguments: prior?.dischargedArguments, selectedArguments: prior?.selectedArguments });
  // The row and actual Action retain the same completed Event identity.
  // An independent lexical row and an adjunct can realize the very same
  // selected nominal. Resolve its local wording first. A provider's distinct
  // wording is an independent contribution and must survive the binding.
  const incorporated = ownerInstruction && !(frame.force === AdviceForce.Warning &&
    frame.polarity === AdvicePolarity.Negate);
  const completed = completeBoundEvent(next, event, actionEvent, incorporated ? undefined : ownerInstruction, context);
  const row = completed.instruction;
  const selectedOperand = incorporated && row?.attachment === "administration" &&
    frame.sourceText === next.sourceText && frame.span.start === next.span.start &&
    frame.span.end === next.span.end && event.arguments?.length === 1 &&
    next.args.indexOf(event.arguments[0]) >= 0;
  const nominal = selectedOperand && event.daughters.length === 1 ? event.daughters[0].nominal.argument : undefined;
  // The exact material occurrence licenses its source evidence independent
  // of whether the Action and adjunct later receive the same display label.
  const evidence = nominal && ownerInstruction && !ownerInstruction.evidence && !ownerInstruction.coding && !ownerInstruction.i18n &&
    !frame.polarity && !frame.modality && frame.force === AdviceForce.Sequence &&
    frame.args.length === 1 && frame.args[0] === nominal && next.args.length === 1 &&
    nominal.relation === AdviceRelation.With && event.arguments![0].relation === nominal.relation &&
    (nominal.role === AdviceArgumentRole.Substance || nominal.role === AdviceArgumentRole.Material) &&
    nominal.span?.end === frame.span.end && event.source.end === frame.span.end && frame.sourceText
    ? [{ rule: "hpsg.cx.action.material-complement", lexicalCategory: "instruction" as const,
        spans: [{ ...frame.span, text: frame.sourceText }] }]
    : undefined;
  // A dependent Method keeps its Event-local frame. Only a finite
  // command can share the independent lexical row across both proofs.
  const sharedMaterial = evidence && row?.wordingIntent === "selected-action-or-source" &&
    intrinsicActionDirective(frame)?.activityForm !== "nonfinite" &&
    !hasRegisteredReferenceWording(false);
  if (selectedOperand && (sharedMaterial || row?.text && ownerInstruction?.text &&
      row.text.toLowerCase() === ownerInstruction.text.toLowerCase())) {
    const instruction: HpsgInstructionFeature = { ...ownerInstruction!, frames: [next],
      ...(evidence ? { evidence } : {}) };
    selectedEvents.push({ ...completed, owner: next, instruction });
  } else if (evidence && row?.frames?.length === 1 && ownerInstruction?.text &&
      row.wordingIntent === "selected-action-or-source") {
    selectedEvents.push({ ...completed, materialPublication: {
      owner: next, complement: row.frames[0], ownerText: ownerInstruction.text, evidence: evidence[0]
    } });
  } else selectedEvents.push(completed);
  if (fact) {
    // A shared constructor must publish its final private binding. Retained
    // Events follow only actual predecessors, before the fact can escape.
    // The outer occurrence pass obtains these same completed Event views.
    const current = selectedActionOccurrences([next]);
    for (let i = 0; i + 1 < selectedEvents.length; i++) {
      const retained = selectedEvents[i];
      if (!retained.owner || retained.owner === next || current.current(retained.owner) !== next) continue;
      selectedEvents[i] = completeRetainedEvent(next, retained, context);
    }
    fact.frame = next;
    fact.binding = selectedActionBinding(next);
  }
  return next;
}

/** Two daughters may retain the same authored head with different already
 * selected complement daughters. Compose those daughters by occurrence,
 * without ranking alternate frame interpretations or reading source words. */
export function mergeSelectedActionReadings(left: AdviceFrame, right: AdviceFrame): AdviceFrame | undefined {
  if (left === right) return left;
  if (selectedActionOrigin(left) !== selectedActionOrigin(right)) return undefined;
  let result = left;
  for (const selected of right.args) {
    if (!selected.medicationReferenceI18n || !selected.span) continue;
    const index = result.args.findIndex(argument => argument.role === selected.role && argument.span &&
      argument.span.start === selected.span!.start && argument.span.end === selected.span!.end);
    if (index < 0 || result.args[index].medicationReferenceI18n) continue;
    const args = result.args.slice();
    args[index] = { ...args[index], medicationReferenceI18n: selected.medicationReferenceI18n };
    result = preserveSelectedActionOrigin(result, { ...result, args });
  }
  for (const event of selectedActionBinding(right)?.events ?? []) result = bindEvent(result, event, selectedActionBinding(right)?.sourceText);
  for (const argument of selectedActionBinding(right)?.selectedArguments ?? []) result = selectActionArgument(result, argument);
  return selectActionArguments(result, selectedActionBinding(right)?.dischargedArguments ?? []);
}

/** A completed event cannot cut a complete selected typed nominal. The chart
 * must select compatible daughters before binding either interpretation. */
/** These predicates read the actual selected daughter facts in their original order. */
function eventHasActionDaughter(event: HpsgEventSelection): boolean {
  const daughters = event.daughters;
  for (let i = 0, length = daughters.length; i < length; i++) {
    if (!(i in daughters)) continue;
    const nominal = daughters[i].nominal;
    if (nominal.action || nominal.administrationRange) return true;
  }
  return false;
}

function eventHasAdministrationDaughter(event: HpsgEventSelection): boolean {
  const daughters = event.daughters;
  for (let i = 0, length = daughters.length; i < length; i++) {
    if (i in daughters && daughters[i].nominal.administrationRange) return true;
  }
  return false;
}

function eventHasOnlyWithoutOrAdministrationDaughters(event: HpsgEventSelection): boolean {
  const daughters = event.daughters;
  for (let i = 0, length = daughters.length; i < length; i++) {
    if (!(i in daughters)) continue;
    const daughter = daughters[i];
    if (daughter.relation !== "without" && !daughter.nominal.administrationRange) return false;
  }
  return true;
}

/** Retain the borrowed list until a selected occurrence actually changes. */
function replaceSelectedEvent(
  events: readonly HpsgEventSelection[], target: HpsgEventSelection, replacement: HpsgEventSelection,
  changes?: SelectedEventChange[]
): readonly HpsgEventSelection[] {
  if (target === replacement) return events;
  let next: HpsgEventSelection[] | undefined;
  for (let i = 0, length = events.length; i < length; i++) {
    if (!(i in events) || events[i] !== target) continue;
    (next ??= events.slice())[i] = replacement;
  }
  if (next && changes) changes.push({ before: target, after: replacement });
  return next ?? events;
}

function removeSelectedInstruction(
  rows: CanonicalAdditionalInstructionExpr[] | undefined,
  target: CanonicalAdditionalInstructionExpr | undefined
): CanonicalAdditionalInstructionExpr[] | undefined {
  if (!rows) return rows;
  let next: CanonicalAdditionalInstructionExpr[] | undefined;
  for (let i = 0, length = rows.length; i < length; i++) {
    if (!(i in rows) || rows[i] === target) {
      next ??= rows.slice(0, i);
    } else if (next) next.push(rows[i]);
  }
  // Consuming the last local row closes the same valence as one born
  // empty. Distinct empty-array identities are not grammatical alternatives.
  const retained = next ?? rows;
  return retained.length ? retained : undefined;
}

/** For disjoint positive-width Actions, the first end past a source
 * position bounds every possible overlap. Keep the cursor for local
 * Events. An out-of-order argument can still select any earlier owner. */
function firstActionPast(actions: readonly AdviceFrame[], position: number, cursor: number): number {
  let low = 0, high = actions.length;
  if (cursor && actions[cursor - 1].span.end > position) high = cursor;
  else {
    if (cursor === high || actions[cursor].span.end > position) return cursor;
    low = cursor + 1;
    if (low === high || actions[low].span.end > position) return low;
  }
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (actions[middle].span.end <= position) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** An explicit warning can own a direct Object and a further Site
 * selected by WITH. An untyped complementary Event cannot weaken it.
 * The selected roles retain that meaning under every wording provider. */
export function selectedWarningSite(frame: AdviceFrame): AdviceArgument | undefined {
  if (frame.force !== AdviceForce.Warning || frame.args.length !== 2 ||
      frame.args[0].role !== AdviceArgumentRole.Object || frame.args[0].relation) return undefined;
  const site = frame.args[1];
  if (site.role !== AdviceArgumentRole.Site || site.relation !== AdviceRelation.With ||
      !site.span || site.span.end !== frame.span.end ||
      !site.conceptId && !site.coding && !site.codings?.length) return undefined;
  const directive = intrinsicActionDirective(frame);
  return directive?.explicit && directive.safetyScopeTarget ? site : undefined;
}

function directAvoidanceArgument(frame: AdviceFrame, argument: AdviceArgument, end: number, acceptsActivity: boolean,
  relation?: AdviceRelation):
  AdviceArgument | undefined {
  if (frame.force === AdviceForce.Warning && frame.predicate.semanticClass === "avoidance" &&
      !frame.polarity && !frame.modality && (!frame.relation || frame.relation === relation) &&
      !argument.relation && !argument.quantity && argument.span &&
      argument.span.start > frame.span.start && argument.span.end === end &&
      (argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Substance ||
        acceptsActivity && argument.role === AdviceArgumentRole.Activity)) return argument;
}

/** An affirmative avoidance predicate owns its direct Site or Substance
 * and, for a local relative adjunct, its direct Activity. The nominal is
 * not a Site or dose of a coordinated independent administration. */
export function directAvoidanceNominal(frame: AdviceFrame, acceptsActivity = false): AdviceArgument | undefined {
  if (frame.args.length === 1)
    return directAvoidanceArgument(frame, frame.args[0], frame.span.end, acceptsActivity);
}

/** Use the selected Action's own Duration, not the surrounding time envelope
 * or the Duration of an independently authored Action. */
export function selectedBoundedAvoidanceNominal(frame: AdviceFrame): AdviceArgument | undefined {
  if (frame.args.length !== 2) return;
  const [nominal, duration] = frame.args;
  const high = nominal.span?.end;
  if (high === undefined || duration.role !== AdviceArgumentRole.Duration ||
      duration.relation && duration.relation !== AdviceRelation.For ||
      !duration.quantity || !duration.span || duration.span.start < high ||
      duration.span.start >= duration.span.end || duration.span.end !== frame.span.end) return;
  return directAvoidanceArgument(frame, nominal, high, false, duration.relation);
}

/** Selected anatomical complements of a warning stay on that directive;
 * an Amount, Time or unowned Site still requires a separate recipient. */
export function standaloneWarningArguments(frame: AdviceFrame): boolean {
  let object = false, substance = false, localTime = false, allClocks = true;
  for (const arg of frame.args) {
    if (arg.role === AdviceArgumentRole.Amount ||
        arg.role === AdviceArgumentRole.Site && selectedWarningSite(frame) !== arg && directAvoidanceNominal(frame) !== arg) return false;
    if (arg.role === AdviceArgumentRole.Object) object = true;
    if (arg.role === AdviceArgumentRole.Substance && !arg.relation && arg.span &&
        (arg.conceptId || arg.coding?.code) && arg.span.start > frame.span.start && arg.span.end < frame.span.end)
      substance = true;
    if (arg.role === AdviceArgumentRole.Time) {
      if (frame.polarity || frame.modality || frame.predicate.semanticClass !== "avoidance" ||
          !arg.span || arg.span.start < frame.span.start || arg.span.end > frame.span.end) return false;
      localTime = true;
      if (!isClockTimeArgument(arg)) allClocks = false;
    }
  }
  // A timed avoidance keeps its Object, or an actual coded Substance and
  // only its authored Clock, on its own warning instead of the earlier Dose.
  return !localTime || object || substance && allClocks;
}

export function selectedActionEventsCompatible(
  actions: readonly AdviceFrame[] | undefined, events: readonly HpsgEventSelection[] | undefined,
  dose?: HpsgDoseFeature, method?: HpsgMethodFeature,
  durations?: readonly HpsgDurationComplement[], ordered = false, sourceTokens?: HpsgSign["tokens"]
): boolean {
  if (!actions?.length) return true;
  if (durations) for (const duration of durations) {
    if (duration.kind !== "duration" || duration.selectedScope === "administration") continue;
    for (const action of actions) for (const argument of action.args) {
      // The complete measured Time already owns its elapsed quantity. A smaller
      // duration daughter inside that exact constituent cannot also bound a course.
      // A separately authored duration remains available outside the Time span.
      if (argument.role === AdviceArgumentRole.Time && argument.quantity && argument.span &&
          argument.span.start <= duration.sourceRange.start && duration.sourceRange.end <= argument.span.end)
        return false;
      if (argument.role !== AdviceArgumentRole.Duration || !argument.quantity || !argument.span ||
          duration.sourceRange.start > argument.span.start || argument.span.end > duration.sourceRange.end) continue;
      const localDuration = selectedActionLocalDuration(action);
      // The same actual Duration cannot be both a procedure's complement and
      // a medication course. Its full action daughter retains the local value.
      if (argument === localDuration || selectedActionAttachment(action, dose, method, argument) === "procedure")
        return false;
    }
  }
  if (!events?.length) return true;
  const binding = dose?.actionBinding;
  let consumingHead: AdviceFrame | undefined;
  if (binding?.preparation && binding.administration) {
    const origin = selectedActionOrigin(binding.administration);
    for (let i = 0, length = actions.length; i < length; i++) {
      if (selectedActionOrigin(actions[i]) === origin) { consumingHead = actions[i]; break; }
    }
  }
  let first = 0;
  for (const event of events) {
    // An explicit interval determiner selects its own measure. That
    // measure cannot displace the Event's independent point in time.
    if (event.daughters.length === 1 && event.daughters[0].quantity && event.start > 0 && sourceTokens) {
      const lead = sourceTokens[event.start - 1];
      if (lead && EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(lead)) &&
          actions.some(action => action.predicate.semanticClass === "repeat" &&
            (event.owner ? selectedActionOrigin(action) === selectedActionOrigin(event.owner) :
              action === actions[actions.length - 1] && sourceTokens[event.start - 2]?.sourceEnd === action.span.end)))
        return false;
    }
    // A fronted Activity cannot acquire a head from the previous sentence.
    if (event.owner && selectedActionOrigin(event.owner).span.end <= event.source.start &&
        (event.initialActivity || locallyGovernedActivity(event, actions, sourceTokens, method))) return false;
    // An actual preparation/use mother owns the consumer's local Immediate.
    // Its selected Time cannot simultaneously fill a meal's zero-offset slot.
    if (consumingHead) {
      const daughters = event.daughters;
      // A measured material governed by an argument-only relation
      // between the bound preparation and its recipient still needs
      // an Action owner. It cannot be an independent instruction.
      if (!event.owner && !event.timing && !event.condition && event.representation === "instruction" &&
          daughters.length === 1 && event.arguments?.length === 1 && binding?.argument.span &&
          binding.argument.span.end <= event.source.start && event.source.end <= consumingHead.span.start) {
        const daughter = daughters[0], argument = event.arguments[0];
        if (daughter.argumentRelation && !daughter.relation && argument.relation === daughter.argumentRelation &&
            argument === daughter.nominal.argument && argument.quantity?.unit &&
            (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance)) return false;
      }
      for (let d = 0, length = daughters.length; d < length; d++) {
        if (!(d in daughters)) continue;
        const source = daughters[d].immediateSource;
        if (!source) continue;
        const args = consumingHead.args;
        for (let i = 0, count = args.length; i < count; i++) {
          if (!(i in args)) continue;
          const argument = args[i];
          if (argument.role === "time" &&
              (argument.conceptId === "immediacy" || argumentEventTiming(argument) === EventTiming.Immediate) &&
              argument.span?.start === source.start && argument.span.end === source.end) return false;
        }
      }
    }
    if (ordered) first = firstActionPast(actions, event.source.start, first);
    for (let index = first; index < actions.length; index++) {
      const action = actions[index];
      if (ordered && action.span.start >= event.source.end) break;
      if (!overlaps(action.span, event.source)) continue;
      // A quantified Time is a single argument of the selected Repeat.
      // Consuming a proper subspan would let another dose borrow one
      // of its alternatives. Independent times remain available outside it.
      if (action.predicate.semanticClass === "repeat" && event.daughters[0]?.nominal.event) {
        const origin = selectedActionOrigin(action);
        // A recurrent Time and a separately governed Event are two
        // complements of Repeat. The second governor cannot modify
        // the first nominal and discharge both arguments by itself.
        const lead = event.daughters[0], last = event.daughters[event.daughters.length - 1];
        // A frequency cannot consume the direct nominal as
        // well as the separately quantified Time it precedes.
        const object = origin.args[0], position = origin.args[1];
        if (lead.recurring && object?.role === AdviceArgumentRole.Object && object.span &&
            !object.relation && object.span.start === event.source.start && position?.authoredPhrase &&
            position.span && isLocalRepeatEvent(position) && object.span.end <= position.span.start &&
            position.span.start < event.source.end && !actionLexicalValences.get(origin)?.dose) return false;
        // A meal already consumed as a fixed-clock schedule
        // qualifier cannot also be an independent Time argument
        // beside that same clock on a dependent Repeat.
        if (event.daughters.length === 1 && lead.relation && !lead.quantity &&
            event.timing && !event.timing.schedule.when?.length && event.timing.arguments.length === 1 &&
            !actionLexicalValences.get(origin)?.dose) {
          for (let i = 1; i < origin.args.length; i++) {
            const clock = origin.args[i - 1], meal = origin.args[i];
            if (meal.role === AdviceArgumentRole.Time && meal.relation === lead.relation &&
                meal.span?.end === event.source.end && meal.span.start >= event.source.start &&
                argumentEventTiming(meal) === lead.nominal.event?.timing &&
                isClockTimeArgument(clock) && clock.span && clock.span.end <= event.source.start) return false;
          }
        }
        if (last.relation && !last.quantity && !actionLexicalValences.get(origin)?.dose) {
          for (let i = 1; i < origin.args.length; i++) {
            const first = origin.args[i - 1], second = origin.args[i];
            // The quantifier can be a separate daughter. A reading
            // beginning inside the first Time still cannot move the
            // second Time's governor onto that same nominal.
            if (!first.authoredPhrase || !first.span || first.span.start > event.source.start ||
                event.source.start >= first.span.end || !isLocalRepeatEvent(first) ||
                second.relation !== last.relation || second.span?.end !== event.source.end ||
                first.span.end > second.span.start) continue;
            // A coordinated companion also owns its governor and
            // connective. They cannot coordinate the daypart itself.
            if (repeatAccompaniment(second) && second.components?.length && event.kind === "coordination" &&
                lead.relation === second.relation && first.normalized === lead.nominal.event?.timing) return false;
            if (second.role !== AdviceArgumentRole.Time) continue;
            if (event.daughters.length === 1 && first.normalized === lead.nominal.event?.timing) return false;
            // Attaching the meal governor to the final daypart or
            // distributing it over the list loses its own nominal.
            const members = first.components;
            if (members?.length === 2 * event.daughters.length - 1 && event.daughters.every((part, j) =>
                !part.quantity && (!part.relation || part.relation === second.relation) &&
                part.nominal.event?.timing === members[2 * j].text)) return false;
          }
        }
        for (const argument of origin.args) {
          const span = argument.span, source = event.source;
          if (!span || span.start > source.start || span.end < source.end) continue;
          // Even a frequency starting at the Object's numeral
          // cannot discharge a longer direct nominal by itself.
          // Other selected complements can license a local event.
          if (origin.args.length === 1 && argument.role === AdviceArgumentRole.Object &&
              source.end < span.end && !actionLexicalValences.get(origin)?.dose) {
            // The quantifier can remain on a separate daughter of a
            // coordinated Event. It still lies inside this same Object.
            const lead = sourceTokens?.[event.start - 1];
            if (event.daughters[0].recurring || lead && span.start < lead.sourceStart &&
                EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(lead))) return false;
          }
          if (argument.components && argument.authoredPhrase &&
              (span.start < source.start || source.end < span.end) && isLocalRepeatEvent(argument)) return false;
        }
      }
      let measuredEvent = false;
      const daughters = event.daughters;
      for (let d = 0, length = daughters.length; d < length; d++) {
        if (d in daughters && daughters[d].quantity) { measuredEvent = true; break; }
      }
      const localDuration = measuredEvent ? selectedActionLocalDuration(action) : undefined;
      for (const argument of action.args) {
        if (!argument.span) continue;
        // Only the exact Duration licensed by the selected procedural head is
        // closed here. A provisional bound on a dose can still select its event.
        if (measuredEvent && overlaps(argument.span, event.source) &&
            (argument === localDuration || argument.role === AdviceArgumentRole.Duration && argument.quantity &&
              selectedActionAttachment(action, dose, method, argument) === "procedure")) {
          // The local measure can be the very same argument that the
          // selected procedural Event contributes to its own head.
          if (event.owner === action && event.representation === "instruction" &&
              event.arguments?.some(value => equalStructuredValues(value, argument))) continue;
          return false;
        }
        // The complete Activity keeps its selected role and governor. A shorter
        // registered head plus location must not weaken that same source into an
        // opaque Time wrapper; genuinely expanded unknown events remain eligible.
        const eventArguments = event.arguments;
        // Repeat can select a complete WITH meal as its Time. The
        // same nominal cannot then become a Substance or shed its
        // article as an independent Object. Keep wider coordinations.
        if (argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.With &&
            action.predicate.semanticClass === "repeat" && action.force === AdviceForce.Sequence &&
            !actionLexicalValences.get(selectedActionOrigin(action))?.dose &&
            event.kind === "complement" && !event.timing && eventArguments?.length === 1 &&
            (!event.owner || selectedActionOrigin(event.owner) === selectedActionOrigin(action))) {
          const selected = eventArguments[0];
          if (selected.relation === argument.relation && selected.span?.start === argument.span.start &&
              selected.span.end <= argument.span.end && (selected.role === AdviceArgumentRole.Substance ||
                selected.role === AdviceArgumentRole.Object) && argumentEventTiming(argument)) return false;
        }
        // A warning or a typed direct participant with its own WITH Site
        // cannot lose that Site to a coincident opaque Object or a prefix
        // plus an independent Site. Wider or typed arguments still compete.
        if (argument.role === AdviceArgumentRole.Site && argument.relation === AdviceRelation.With &&
            event.kind === "complement" && !measuredEvent && !event.timing &&
            (!event.owner || selectedActionOrigin(event.owner) === selectedActionOrigin(action)) &&
            event.daughters.length === 1 && eventArguments?.length === 1) {
          const nominal = event.daughters[0].nominal, selected = eventArguments[0];
          if (nominal.kind === "opaque" && !nominal.argument && !nominal.adjuncts?.length &&
              selected.role === AdviceArgumentRole.Object && selected.relation === argument.relation &&
              selected.span?.start === argument.span.start && selected.span.end <= argument.span.end &&
              (selectedWarningSite(action) === argument ||
                (argument.conceptId || argument.coding || argument.codings?.length) &&
                action.args.some(direct => !direct.relation && !direct.quantity &&
                  (direct.role === AdviceArgumentRole.Container || direct.role === AdviceArgumentRole.Object) &&
                  (direct.conceptId || direct.coding || direct.codings?.length) &&
                  direct.span && direct.span.end <= event.source.start))) return false;
        }
        if (argument.role === "activity" && !measuredEvent && eventArguments) {
          for (let i = 0, length = eventArguments.length; i < length; i++) {
            if (!(i in eventArguments)) continue;
            const selected = eventArguments[i];
            // A selected interval and a temporal modifier assign different
            // relations to the same Activity. Its head's interval valence
            // already binds that nominal, even for a shared surface form.
            if (selected.role === "activity" && selected.span?.start === argument.span.start &&
                selected.span.end === argument.span.end &&
                relationHasSemanticClass(argument.relation ?? action.relation, "interval") &&
                relationHasSemanticClass(selected.relation, "temporal")) return false;
            if (selected.role === "time" && selected.authoredPhrase &&
                selected.span?.end === argument.span.end && selected.span.start <= argument.span.start) return false;
          }
        }
        // An independently selected Time cannot reappear as the
        // beginning of a longer unregistered measured material.
        if (argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.With &&
            argument.normalized && argument.span.end === selectedActionOrigin(action).span.end &&
            event.source.end > argument.span.end && eventArguments?.length === 1) {
          const candidate = eventArguments[0];
          if (candidate.role === AdviceArgumentRole.Substance && candidate.relation === argument.relation &&
              candidate.span?.start === argument.span.start && candidate.quantity?.unit &&
              candidate.span.end > argument.span.end && event.kind === "complement" &&
              daughters.length === 1 && daughters[0].nominal.specificity !== 4 &&
              !candidate.components?.length && !candidate.sourceRelationCoding && !candidate.relationAlternatives?.length)
            return false;
        }
        const material = argument.role === "material" || argument.role === "substance" ||
          argument.role === "destination" && argument.relation === "with";
        const qualitativeAmount = argument.role === AdviceArgumentRole.Amount && !argument.quantity &&
          Boolean(argument.conceptId || argument.coding?.code || argument.codings?.length);
        if (!(material || qualitativeAmount || argument.role === "time" && argument.quantity)) continue;
        if (overlaps(argument.span, event.source) &&
            !(event.source.start <= argument.span.start && argument.span.end <= event.source.end)) return false;
        // A complete selected material keeps the extent closed by its actual
        // action daughter, even when the original action head was bare.
        // Nominal coordination cannot extend that argument through a later head.
        if ((argument.role === "material" || argument.role === "substance") && eventArguments) {
          for (let i = 0, length = eventArguments.length; i < length; i++) {
            if (!(i in eventArguments)) continue;
            const selected = eventArguments[i];
            if ((selected.role !== "material" && selected.role !== "substance") ||
                !selected.span || selected.span.start > argument.span.start) continue;
            // The shared nominal keeps its full extent even when its
            // conjuncts project separately. Repeated governors are
            // independent, as are arguments outside this same selection.
            const end = !i && event.kind === "coordination" && eventArguments.length > 1 &&
              eventArguments.length === daughters.length && selected.relation === argument.relation &&
              daughters.slice(1).every(d => d.bare && d.relation === selected.relation)
              ? event.source.end : selected.span.end;
            if (argument.span.end <= end &&
                (selected.span.start !== argument.span.start || end !== argument.span.end) &&
                end > selectedActionOrigin(action).span.end) return false;
          }
        }
        // An opaque Object cannot replace a complete typed material or qualitative
        // amount merely because its source envelope contains that daughter.
        if ((material || qualitativeAmount) && eventArguments) {
          for (let i = 0, length = eventArguments.length; i < length; i++) {
            if (!(i in eventArguments)) continue;
            const selected = eventArguments[i];
            if (selected.role === "object" && !selected.conceptId &&
                !selected.coding && !selected.codings?.length && selected.span &&
                selected.span.start <= argument.span.start && argument.span.end <= selected.span.end) return false;
          }
        }
      }
    }
  }
  return true;
}

/** A closed reference is local advice only while its two exact
 * original occurrences and the already positioned Amount survive. */
export function selectedPositionedReferenceAdvice(
  event: HpsgEventSelection, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgSynsem["head"]["dose"], method: HpsgSynsem["head"]["method"]
): boolean {
  const own = event.positionedReference;
  if (!own || !actions || !event.owner || event.source !== own.source ||
      dose !== own.previousDose || method !== own.previousMethod) return false;
  const origins = selectedActionOccurrences(actions);
  const primary = dose.actionBinding?.administration ?? dose.actionBinding?.frame;
  const current = origins.current(own.reference);
  return !!primary && !!origins.current(primary) && !!current && origins.current(event.owner) === current &&
    selectedActionOrigin(primary) !== selectedActionOrigin(current);
}

/** The actual current owner has already discharged this exact Event. A local
 * clock reading remains open only where the original Time selector can refine it. */
export function selectedEventBindingClosed(frame: AdviceFrame, event: HpsgEventSelection): boolean {
  if (event.owner !== frame) return false;
  const prior = selectedActionBinding(frame);
  if (!prior || prior.events.indexOf(event) < 0) return false;
  if (event.representation === "instruction" && event.arguments?.length === event.daughters.length) {
    for (let index = 0; index < event.arguments.length; index++) {
      const argument = event.arguments[index], daughter = event.daughters[index];
      if (argument.role === AdviceArgumentRole.Time && argument.span && !daughter.timing &&
          daughter.nominal.event) return false;
    }
  }
  return true;
}

/** The native identity observation for one actual Action/Event pair.
 * Closed transport may retain this point without constructing a combined
 * parent array. The ordinary ordered operator uses the same guards. */
export function inheritedActionEvent(owner: AdviceFrame, event: HpsgEventSelection): boolean {
  if (!selectedEventBindingClosed(owner, event) ||
      owner.force === AdviceForce.Warning || eventHasActionDaughter(event)) return false;
  if (event.representation === "instruction") {
    if (event.arguments?.some(argument => argument.quantity && argument.span)) return false;
    if (event.instruction && boundMaterialComplement(owner, event)) return false;
  }
  return true;
}

/** With disjoint current Actions, an already selected Event cannot acquire
 * a second owner. Keep all operations which can still change a row, publish
 * a new argument or transfer a measured complement on the general path. */
export function inheritedOrderedEvents(
  actions: readonly AdviceFrame[], events: readonly HpsgEventSelection[] | undefined
): boolean {
  if (!events) return true;
  let next = 0;
  for (const event of events) {
    const owner = event.owner;
    if (!owner) return false;
    next = firstActionPast(actions, owner.span.start, next);
    if (actions[next] !== owner || !inheritedActionEvent(owner, event)) return false;
  }
  return true;
}

const measuredSchedulePair = Symbol("selected measured schedule pair");
interface MeasuredScheduleEventTransfer {
  readonly [measuredSchedulePair]: true;
  readonly event: HpsgEventSelection;
  readonly recipient: AdviceFrame;
}

/** The original binary join can hold two independently completed local
 * Time readings of the same measured Action. In that join only, the
 * registered daughters license the selected recipient even before the
 * schedule-only Event has an Action argument binding. */
export function complementaryMeasuredScheduleEvent(
  left: HpsgSynsem, right: HpsgSynsem, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): MeasuredScheduleEventTransfer | undefined {
  if (left.cont.eventSelections?.length !== 1 || right.cont.eventSelections?.length !== 1) return;
  const recipient = actions?.[0], binding = dose?.actionBinding;
  if (!recipient || actions?.length !== 1 || recipient.polarity || recipient.modality || !binding || binding.preparation ||
      method?.headClass !== "administration" || !selectedActionOwnsMethod(recipient, method) ||
      recipient.args.indexOf(binding.argument) < 0) return;
  function local(source: HpsgSynsem) {
    const own = source.valence.instructionActions?.[0];
    const chosen = source.head.dose?.actionBinding, event = source.cont.eventSelections?.[0];
    const clock = event?.timing?.schedule, time = event?.timing?.arguments[0], daughter = event?.daughters[0];
    if (!own || source.valence.instructionActions?.length !== 1 || own.polarity || own.modality ||
        !chosen || chosen.preparation || chosen.argument !== binding!.argument ||
        own.args.length !== 2 || own.args.indexOf(chosen.argument) < 0 ||
        selectedActionOrigin(own) !== selectedActionOrigin(recipient!) ||
        !selectedActionDescendsFrom(own, chosen.administration ?? chosen.frame) ||
        source.cont.utterance || source.cont.guard || source.cont.condition || source.valence.prn ||
        source.valence.instructionConditionAntecedents?.length || source.cont.clinicalAdjunct ||
        source.valence.instructionCoordinations?.length || source.cont.coordinationMarker ||
        !event || event.owner !== own || event.condition ||
        event.kind !== "complement" || event.representation !== "schedule" || event.coordination ||
        event.daughters.length !== 1 || !daughter?.nominal.event || daughter.unresolved ||
        !time?.span || time.role !== AdviceArgumentRole.Time || event.timing?.arguments.length !== 1 ||
        own.args.indexOf(time) < 0 || time.span.start < event.source.start || time.span.end !== event.source.end ||
        !chosen.argument.span || chosen.argument.span.end > event.source.start ||
        clock?.when?.length !== 1 || clock.timeOfDay?.length || clock.eventAlternatives?.length ||
        !clock.sourceRanges?.some(range => range === event.source)) return;
    return { own, event, time, clock, daughter };
  }
  const a = local(left), b = local(right);
  if (!a || !b || a.own === b.own || overlaps(a.event.source, b.event.source)) return;
  const first = a.daughter.quantity ? a : b, companion = first === a ? b : a;
  const measure = first.daughter.quantity;
  if (!measure || measure.ranged || measure.bound || measure.comparator ||
      (first.daughter.relation !== AdviceRelation.Before && first.daughter.relation !== AdviceRelation.After) ||
      typeof first.clock.offset !== "number" || first.clock.offset !== measure.minutes ||
      first.clock.when![0] === companion.clock.when![0] || companion.daughter.quantity || companion.clock.offset !== undefined || !companion.time.normalized ||
      companion.time.normalized !== companion.clock.when![0]) return;
  const hasDisplacement = selectedActionDescendsFrom(recipient, first.own);
  const hasCompanion = selectedActionDescendsFrom(recipient, companion.own);
  if (hasDisplacement === hasCompanion) return;
  return { [measuredSchedulePair]: true, event: hasDisplacement ? companion.event : first.event, recipient };
}

/** Carry a named Event only along its actual occurrence or an original
 * selected transfer with a receipt for that Event and its recipient. */
export function selectedEventRecipient(
  event: HpsgEventSelection, actions: readonly AdviceFrame[],
  condition: HpsgConditionFeature | undefined = event.condition,
  occurrences: SelectedActionOccurrenceIndex = selectedActionOccurrences(actions),
  paired?: MeasuredScheduleEventTransfer
): { index: number; source: HpsgEventSelection } | undefined {
  const source = event.owner;
  if (!source) return;
  const exact = occurrences.get(source);
  if (exact !== undefined) return { index: exact, source: event };
  if (paired?.[measuredSchedulePair] && paired.event === event) {
    const index = occurrences.get(paired.recipient);
    if (index !== undefined && actions[index] === paired.recipient) return { index, source: event };
  }
  const boundEvents = selectedActionBinding(source)?.events;
  if (!boundEvents || boundEvents.indexOf(event) < 0) return;
  const args = event.arguments ?? event.timing?.arguments;
  if (!args?.length) return;
  // Origin only bounds the search to this lexical occurrence. It never
  // licenses a transfer between its selected readings.
  let selected: { index: number; source: HpsgEventSelection } | undefined;
  for (const action of occurrences.origins.get(selectedActionOrigin(source)) ?? []) {
    const index = occurrences.get(action);
    if (index === undefined) continue;
    const bound = selectedActionBinding(action)?.events.find(previous => {
      const priorArgs = previous.arguments ?? previous.timing?.arguments;
      return previous.owner && occurrences.current(previous.owner) === action &&
        previous.source === event.source && previous.daughters === event.daughters &&
        previous.representation === event.representation && previous.timing === event.timing &&
        previous.condition === event.condition &&
        priorArgs && sameArguments(priorArgs, args) && args.every(argument => action.args.indexOf(argument) >= 0);
    });
    if (!bound) {
      const sense = withholdingSenseOwner(action);
      if (!sense || !selectedActionDescendsFrom(source, sense) ||
          event.representation !== "instruction" || !event.timing ||
          !condition?.frames.some(frame => occurrences.current(frame) === action)) continue;
      // A detached lexical sense can complete its already selected local
      // Time/Activity, not overwrite that port with a rival Material.
      let compatible = true;
      for (const argument of args) {
        if (!argument.span || argument.quantity ||
            argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Activity ||
            action.args.some(local => local.span && overlaps(local.span, argument.span!) &&
              (local.role !== argument.role || local.quantity ||
               local.relation && argument.relation && local.relation !== argument.relation))) {
          compatible = false;
          break;
        }
      }
      if (!compatible) continue;
    }
    if (selected !== undefined) return;
    selected = { index, source: bound ?? event };
  }
  return selected;
}

/** Discharge completed event valence against the selected enclosing command.
 * Bare event instructions retain their adjunct carrier; they create no head. */
export function bindSelectedActionEvents(
  actions: AdviceFrame[] | undefined,
  events: readonly HpsgEventSelection[] | undefined,
  instructions: CanonicalAdditionalInstructionExpr[] | undefined,
  sourceText?: (start: number, end: number) => string,
  selectedAmounts?: readonly HpsgInstructionAmount[], ordered = false, context?: HpsgUnificationContext
): { actions: AdviceFrame[] | undefined; instructions: CanonicalAdditionalInstructionExpr[] | undefined;
  doses?: HpsgDoseFeature[]; events?: readonly HpsgEventSelection[]; changes?: readonly SelectedEventChange[] } {
  if (!actions?.length || !events?.length) return { actions, instructions, events };
  let eligible = false;
  for (let i = 0, length = events.length; i < length; i++) {
    if (!(i in events)) continue;
    const event = events[i];
    if (event.arguments?.length || event.representation === "schedule" ||
        eventHasActionDaughter(event) || hasRegisteredEventAdvice(event)) { eligible = true; break; }
  }
  if (!eligible) return { actions, instructions, events };
  let selected = actions;
  let rows = instructions;
  let selectedEvents = events;
  let first = 0;
  let unresolvedOwner = false;
  let occurrences: SelectedActionOccurrenceIndex | undefined;
  const changes: SelectedEventChange[] = [];
  let doses: HpsgDoseFeature[] | undefined;
  for (const event of events) {
    const actionEvent = eventHasActionDaughter(event);
    if (!actionEvent && !event.arguments?.length && event.representation !== "schedule" &&
        !hasRegisteredEventAdvice(event)) {
      if (event.owner) unresolvedOwner = true;
      continue;
    }
    let ownerIndex = -1, localEvent = event;
    if (event.owner) {
      // A unique actual member is authoritative even when another
      // constructor refers to it as a predecessor. Always consult the
      // original selected list, including after a prior Event rewrote it.
      if (ordered && !occurrences) {
        first = firstActionPast(actions, event.owner.span.start, first);
        if (actions[first] === event.owner) ownerIndex = first;
      } else if (!occurrences) {
        const exact = actions.indexOf(event.owner);
        if (exact >= 0 && actions.indexOf(event.owner, exact + 1) < 0) ownerIndex = exact;
      }
      if (ownerIndex < 0) {
        const recipient = selectedEventRecipient(event, actions, event.condition,
          occurrences ??= selectedActionOccurrences(actions));
        if (recipient) { ownerIndex = recipient.index; localEvent = recipient.source; }
      }
      if (actions[ownerIndex] !== event.owner) unresolvedOwner = true;
    } else {
      for (let index = 0; index < selected.length; index++) {
        const frame = selected[index];
        if (frame.span.start > event.source.start || event.source.end > frame.span.end) continue;
        if (ownerIndex < 0 || frame.span.end - frame.span.start <
            selected[ownerIndex].span.end - selected[ownerIndex].span.start) ownerIndex = index;
      }
    }
    if (ownerIndex < 0) continue;
    const owner = selected[ownerIndex];
    const closedBinding = selectedEventBindingClosed(owner, localEvent);
    const reading = closedBinding ? localEvent : selectEventTimeReading(owner, localEvent);
    const measuredDose = measuredComplementDose(owner, reading, selectedAmounts);
    if (measuredDose && (!doses || doses.indexOf(measuredDose) < 0)) (doses ??= []).push(measuredDose);
    let ownerInstruction: CanonicalAdditionalInstructionExpr | undefined;
    const measuredTime = !closedBinding && reading.owner === owner &&
      reading.representation === "instruction" && !reading.timing &&
      reading.daughters[0]?.unresolved && reading.daughters[0].quantity &&
      reading.arguments?.length === 1 && reading.arguments[0].role === AdviceArgumentRole.Time &&
      reading.arguments[0].relation && reading.arguments[0].span === reading.source &&
      reading.instruction?.attachment === "administration" &&
      !reading.instruction.coding && !reading.instruction.i18n;
    const activity = !closedBinding && reading.kind === "complement" &&
      reading.representation === "instruction" && reading.timing &&
      reading.arguments?.length === 1 && reading.arguments[0].role === AdviceArgumentRole.Activity &&
      reading.arguments[0].relation === reading.daughters[0]?.relation &&
      reading.instruction?.attachment === "administration" &&
      !reading.instruction.coding && !reading.instruction.i18n;
    const warning = owner.force === AdviceForce.Warning && owner.polarity === AdvicePolarity.Negate;
    // The selected daughter is the lexical argument itself. Span overlap
    // or a match between two independently built argument values is weaker.
    const daughter = reading.daughters.length === 1 ? reading.daughters[0] : undefined;
    const nominal = daughter?.nominal.argument;
    const incorporated = !closedBinding && !warning && nominal && reading.representation === "instruction" &&
      reading.instruction?.attachment === "administration" && !reading.instruction.coding &&
      !reading.instruction.i18n && !reading.timing && reading.arguments?.length === 1 &&
      nominal.relation && nominal.relation === daughter?.relation && nominal.relation === reading.arguments[0].relation &&
      owner.span.start <= reading.source.start && reading.source.end <= owner.span.end &&
      owner.args.indexOf(nominal) >= 0;
    if (!actionEvent && rows && daughter && (incorporated ||
        warning && (daughter.relation === AdviceRelation.With || measuredTime || activity))) {
      const origin = selectedActionOrigin(owner);
      for (let r = 0, length = rows.length; r < length; r++) {
        const row = rows[r];
        // The code on the literal warning belongs to the same selected
        // Action. Its Activity completes that row with the original code.
        if (row.attachment === "independent" && row.frames?.length === 1 &&
            (!row.coding || activity && row.frames[0] === owner && row.text === owner.sourceText) &&
            (measuredTime || incorporated ? !row.i18n && row.frames[0] === owner && row.text === owner.sourceText :
              selectedActionOrigin(row.frames[0]) === origin &&
              row.frames[0].span.start === owner.span.start && row.frames[0].span.end === owner.span.end)) {
          ownerInstruction = row;
          break;
        }
      }
      // A Method projection can lack the independent row. Only its
      // original head and the very same licensed nominal can supply it.
      if (!ownerInstruction && incorporated && owner.sourceText &&
          owner.span.end === reading.source.end && owner === origin &&
          nominal === actionLexicalValences.get(owner)?.nominal && rows.indexOf(reading.instruction!) >= 0) {
        ownerInstruction = { text: owner.sourceText, frames: [owner], attachment: "independent" };
        // The Method selected this Event via its local complement. A
        // registered reader can observe that derivation independently of
        // the lexical row, so retain the daughter's actual source evidence.
        if ((!context || !canPlanNativeUnification(context)) && reading.instruction?.evidence)
          ownerInstruction.evidence = reading.instruction.evidence;
      }
    }
    const bound = closedBinding ? owner : bindEvent(owner, reading, sourceText, ownerInstruction,
      reading === event ? context : undefined);
    // A changed or cached frame ends with the event completed by bindEvent.
    const boundEvents = bound !== owner ? selectedActionBinding(bound)!.events : undefined;
    const boundReading = boundEvents ? boundEvents[boundEvents.length - 1] : reading;
    if (reading !== event) selectedEvents = replaceSelectedEvent(selectedEvents, event, reading, changes);
    if (bound !== owner) {
      if (selected === actions) selected = actions.slice();
      selected[ownerIndex] = bound;
    }
    if (ownerInstruction && boundReading.instruction?.attachment === "independent" &&
        boundReading.instruction.frames?.[0] === bound) {
      const independent = rows!.indexOf(ownerInstruction) >= 0;
      let updatedRows: CanonicalAdditionalInstructionExpr[] | undefined;
      for (let r = 0, length = rows!.length; r < length; r++) {
        const row = rows![r];
        if (!(r in rows!) || row === event.instruction && row !== ownerInstruction && independent) {
          updatedRows ??= rows!.slice(0, r);
          continue;
        }
        const replacement = row === ownerInstruction || row === event.instruction ? boundReading.instruction! : row;
        if (!updatedRows && replacement !== row) updatedRows = rows!.slice(0, r);
        if (updatedRows) updatedRows.push(replacement);
      }
      rows = updatedRows ?? rows;
      selectedEvents = replaceSelectedEvent(selectedEvents, reading, boundReading, changes);
      continue;
    }
    if (actionEvent) {
      rows = removeSelectedInstruction(rows, event.instruction);
      if (bound !== owner && eventHasOnlyWithoutOrAdministrationDaughters(event) && rows) {
        let updatedRows: CanonicalAdditionalInstructionExpr[] | undefined;
        for (let r = 0, length = rows.length; r < length; r++) {
          if (!(r in rows)) continue;
          const row = rows[r];
          const frame = row.frames?.length === 1 ? row.frames[0] : undefined;
          if (!frame || selectedActionOrigin(frame) !== selectedActionOrigin(owner) ||
              frame.span.start !== selectedActionOrigin(owner).span.start) continue;
          // This complete directive row shares the actual head's newly closed
          // Activity; retaining its preliminary nominal would duplicate advice.
          // The head's Amount and the governed Activity are not conjuncts.
          const wording = bound.args.some(arg => arg.role === AdviceArgumentRole.Activity &&
            arg.relation === AdviceRelation.Without) ? "selected-action-without-advice" : undefined;
          const replacement = { ...selectNativeAdditionalInstruction(bound.sourceText, [bound], undefined, wording),
            attachment: row.attachment, evidence: row.evidence };
          (updatedRows ??= rows.slice())[r] = replacement;
        }
        rows = updatedRows ?? rows;
      }
      const completed = boundReading.owner === bound ? boundReading : completeBoundEvent(bound, reading, true, undefined, context);
      if (completed !== reading) selectedEvents = replaceSelectedEvent(selectedEvents, reading, completed, changes);
      continue;
    }
    // Completion can remove a provisional Material row from the Event. The
    // selected reading still supplies the ownership proof for removing that row.
    // The selected local indication and cadence belong to this
    // Repeat. Its exact Event argument already fills the Time slot
    // on the action and cannot also instruct the administration.
    const localTime = bound.predicate.semanticClass === "repeat" && event.instruction?.attachment === "administration" &&
      !event.instruction.coding && !event.instruction.i18n &&
      (boundReading.arguments?.length === 1 && repeatCadenceAdjunct(boundReading.arguments[0]) &&
        bound.args.indexOf(boundReading.arguments[0]) >= 0 || measuredRepeatActivity(bound, boundReading)) &&
      (selectedPrnRepeatTime(bound) || selectedPrnRepeatMaterial(bound));
    // A quantified Event already selected on this procedure is a
    // Time argument. Its local row cannot also direct the prescription.
    const point = boundReading.arguments?.length === 1 && boundReading.arguments[0];
    const localPoint = point && point.authoredPhrase && point.role === AdviceArgumentRole.Time &&
      bound.predicate.semanticClass === "activity" && bound.args[0]?.role === AdviceArgumentRole.Object &&
      bound.args.indexOf(point) >= 0 && selectedLocalEventInstruction(boundReading) &&
      !event.instruction?.coding && !event.instruction?.i18n;
    // An opaque material workflow can be retained as the primary
    // Action's exact authored Time. Omit only its provisional uncoded
    // row; both the selected argument and the bound Event retain source.
    const workflow = point && !bound.polarity && !bound.modality && opaqueWorkflowArgument(boundReading) &&
      point.span?.start === event.source.start && point.span.end === event.source.end &&
      bound.args.indexOf(point) >= 0 && event.instruction?.attachment === "administration" &&
      !event.instruction.coding && !event.instruction.i18n && !event.instruction.frames?.length &&
      selectedAmounts?.some(({ dose }) => {
        const binding = dose.actionBinding;
        return !!binding?.nominal && !binding.preparation && dose.attachmentClass !== "procedure" &&
          nominalContainsSelectedAmount(binding.nominal, binding.argument) &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(bound);
      });
    if (workflow) {
      rows = removeSelectedInstruction(rows, event.instruction);
      const completed = completeBoundEvent(bound, boundReading, false, undefined, context);
      selectedEvents = replaceSelectedEvent(selectedEvents, reading, { ...completed, instruction: undefined }, changes);
      continue;
    }
    if (localTime || localPoint || boundMaterialComplement(bound, reading)) {
      if (event.instruction) rows = removeSelectedInstruction(rows, event.instruction);
      const completed = completeBoundEvent(bound, boundReading, false, undefined, context);
      if (completed !== reading) selectedEvents = replaceSelectedEvent(selectedEvents, reading, completed, changes);
      continue;
    }
    if (boundReading === reading && reading.owner === bound) continue;
    if (event.arguments?.length && rows?.length) {
      let updatedRows: CanonicalAdditionalInstructionExpr[] | undefined;
      for (let r = 0, length = rows.length; r < length; r++) {
        if (!(r in rows)) continue;
        const row = rows[r];
        if (row.attachment !== "administration" || row !== event.instruction) continue;
        const completed = boundReading.owner === bound ? boundReading : completeBoundEvent(bound, reading, false, undefined, context);
        // Preserve the exact selected row, including its original source proof.
        if (completed !== reading) selectedEvents = replaceSelectedEvent(selectedEvents, reading, completed, changes);
        if (completed.instruction !== row) (updatedRows ??= rows.slice())[r] = completed.instruction!;
      }
      rows = updatedRows ?? rows;
    }
  }
  // Complete all previously selected Event views through the same actual
  // occurrence map. Local argument rows are views, not copies of the full Action.
  // The first pass already proved membership for every actual owner.
  // Only a predecessor, an unexamined owner or a changed projection can
  // require rebinding. Never apply this proof to newly selected Events.
  const revisitOwners = unresolvedOwner || selected !== actions || selectedEvents !== events;
  let current = selected === actions ? occurrences : undefined;
  if (revisitOwners) for (let position = 0; position < selectedEvents.length; position++) {
    const event = selectedEvents[position];
    // Another pass can only replace a retained predecessor. An exact
    // member is either current or ambiguous, neither requires replacement.
    if (!event.owner || !current && selected.indexOf(event.owner) >= 0) continue;
    const owner = (current ??= selectedActionOccurrences(selected)).current(event.owner);
    if (!owner || owner === event.owner) continue;
    const completed = completeRetainedEvent(owner, event, context);
    if (completed === event) continue;
    selectedEvents = replaceSelectedEvent(selectedEvents, event, completed, changes);
    if (event.instruction && completed.instruction && rows) {
      rows = mapSelectedCarriers(rows, row => row === event.instruction ? completed.instruction! : row);
    }
  }
  // bindEvent creates a new owner with its own list. Publish all exact
  // replacements of retained complements together, including those whose
  // local instruction row was completed before the final ownership pass.
  // Inherited Actions must keep their original binding for sibling parses.
  if (selected !== actions && changes.length) {
    for (let position = 0; position < selected.length; position++) {
      const owner = selected[position];
      if (actions[position] === owner) continue;
      const binding = selectedActionBinding(owner)!;
      let revised: HpsgEventSelection[] | undefined;
      for (const { before, after } of changes) {
        if (after.owner !== owner || !after.arguments?.length || before.arguments !== after.arguments ||
            before.daughters !== after.daughters) continue;
        const prior = (revised ?? binding.events).indexOf(before);
        if (prior >= 0 && after.arguments.every(argument => owner.args.indexOf(argument) >= 0))
          (revised ??= binding.events.slice())[prior] = after;
      }
      if (revised) replaceSelectedActionEvents(owner, revised);
    }
  }
  return { actions: selected, instructions: rows, doses, events: selectedEvents,
    ...(changes.length ? { changes } : {}) };
}

/** The selected Time covers this entire domain of governed clocks. */
export function selectedRelativeClockChoice(argument: AdviceArgument, clocks: readonly HpsgClockDaughter[]): boolean {
  return argument.role === AdviceArgumentRole.Time && !!argument.clockAlternatives?.length &&
    clocks.length > 1 && argument.span?.start === clocks[0].sourceRange.start &&
    argument.span.end === clocks[clocks.length - 1].sourceRange.end &&
    clocks.every(item => item.relation === AdviceRelation.Before || item.relation === AdviceRelation.After);
}

/** One selected Time must retain both Clock arguments and the particular
 * connective between them. A shared head by itself is not an OR owner. */
function selectedClockAlternativeArgument(
  owner: AdviceFrame, range: TextRange, clocks: readonly HpsgClockDaughter[]
): AdviceArgument | undefined {
  return owner.args.find(argument => {
    const span = argument.span;
    return argument.role === AdviceArgumentRole.Time && !!span &&
      span.start < range.start && range.end < span.end && clocks.every(clock =>
        clock.arguments?.length && clock.arguments.every(part => part.span &&
          span.start <= part.span.start && part.span.end <= span.end));
  });
}

export function ownsClockAlternative(
  owner: AdviceFrame, range: TextRange, clocks: readonly HpsgClockDaughter[]
): boolean {
  return !!selectedClockAlternativeArgument(owner, range, clocks);
}

/** The right Action can still be executable before a governing directive
 * is selected. Only its own local Time can close a second, inner marker. */
export function clockAlternativeSelection(operand: HpsgSynsem) {
  const marker = operand.cont.coordinationMarker, range = marker?.sourceRange;
  const temporal = operand.valence.temporal, clocks = temporal?.clocks;
  if (!range || marker?.implicit || marker?.coordination !== "disjunction" ||
      !clocks || clocks.length < 2 || temporal?.eventAnchors?.length) return;
  const owner = clocks[0].owner;
  if (!owner || !operand.valence.instructionActions || operand.valence.instructionActions.indexOf(owner) < 0 ||
      !clocks.every(clock => clock.owner === owner &&
        (clock.sourceRange.end <= range.start || range.end <= clock.sourceRange.start)) ||
      !clocks.some(clock => clock.sourceRange.end <= range.start) ||
      !clocks.some(clock => range.end <= clock.sourceRange.start)) return;
  const argument = selectedClockAlternativeArgument(owner, range, clocks);
  if (argument) return { owner, argument };
}

export function clockAlternativeOwner(operand: HpsgSynsem): AdviceFrame | undefined {
  return clockAlternativeSelection(operand)?.owner;
}

/** An overt count can coincide with the end of a registered noun.
 * Prefer the whole nominal only when the same governing Action also
 * closes exactly the same recurrence after the nominated complement. */
export function ownsDeclaredAccompaniment(s: HpsgSynsem, other: HpsgSynsem): boolean {
  const a = s.cont.eventSelections, b = other.cont.eventSelections;
  if (a?.length !== 1 || b?.length !== 1 || a[0] === b[0] ||
      a[0].kind !== "complement" || b[0].kind !== "complement" ||
      a[0].representation !== "instruction" || b[0].representation !== "instruction" ||
      a[0].start !== b[0].start || a[0].end <= b[0].end ||
      a[0].daughters.length !== 1 || b[0].daughters.length !== 1) return false;
  const complete = a[0].daughters[0], shorter = b[0].daughters[0];
  const noun = complete.nominal, term = noun.argument;
  if (noun.specificity !== 4 || !term || complete.relation !== shorter.relation ||
      noun.start !== shorter.nominal.start || noun.end <= shorter.nominal.end ||
      term.role !== AdviceArgumentRole.Material && term.role !== AdviceArgumentRole.Substance &&
      term.role !== AdviceArgumentRole.Object) return false;
  const left = a[0].owner, right = b[0].owner;
  if (!left || !right || selectedActionOrigin(left) !== selectedActionOrigin(right) ||
      !s.valence.temporal?.independentCadence || !other.valence.temporal?.independentCadence) return false;
  const x = s.head.schedule, y = other.head.schedule;
  if (!x?.frequency || !x.period || !x.periodUnit || y?.frequency !== x.frequency ||
      x.period !== y.period || x.periodUnit !== y.periodUnit) return false;
  const after = x.sourceRanges, before = y.sourceRanges;
  return after?.length === 1 && before?.length === 1 && before[0].end === after[0].end &&
    before[0].start >= b[0].source.end && before[0].start < a[0].source.end && a[0].source.end <= after[0].start;
}

/** A fully resolved anatomical nominal can precede its Action's Amount.
 * A coordinated Site resolves each head; it cannot use one pooled code. */
export function typedMeasuredSiteArgument(argument: AdviceArgument): boolean {
  if (argument.role !== AdviceArgumentRole.Site) return false;
  if (argument.coding?.code) return true;
  const parts = argument.components;
  if (!parts || parts.length < 3 || parts.length % 2 === 0) return false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i % 2 ? part.role !== "qualifier" || coordinationConnectorKind(part.text) !== "conjunction"
      : part.role !== "head" || !part.coding?.code) return false;
  }
  return true;
}

/** The measured Method owns its original Site and Manner in
 * either order after its own measured Amount has closed. */
export function measuredSiteManner(owner: AdviceFrame, amount: AdviceArgument, openThrough?: AdviceRelation): {
  readonly site: AdviceArgument & { readonly span: TextRange };
  readonly manner: AdviceArgument & { readonly span: TextRange };
} | undefined {
  if (owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence ||
      amount.role !== AdviceArgumentRole.Amount || !amount.quantity?.unit || !amount.span ||
      owner.args.length !== 3) return;
  let site: (AdviceArgument & { readonly span: TextRange }) | undefined;
  let manner: typeof site;
  let selectedAmount = false;
  for (const argument of owner.args) {
    if (argument === amount) { selectedAmount = true; continue; }
    if (!argument.span || amount.span.end > argument.span.start || argument.span.end > owner.span.end) return;
    if (argument.role === AdviceArgumentRole.Site && !site && (openThrough ? argument.relation === openThrough :
        typedMeasuredSiteArgument(argument) && !!argument.relation && relationHasSemanticClass(argument.relation, "locative")))
      site = argument as AdviceArgument & { readonly span: TextRange };
    else if (argument.role === AdviceArgumentRole.Manner && !argument.relation && !manner)
      manner = argument as AdviceArgument & { readonly span: TextRange };
    else return;
  }
  if (selectedAmount && site && manner && (site.span.end <= manner.span.start || manner.span.end <= site.span.start))
    return { site, manner };
}

export function ownsProcedureSite(argument: AdviceFrame["args"][number], site: NonNullable<HpsgSynsem["valence"]["site"]>): boolean {
  // An article-bearing nominal keeps its whole selected argument; the
  // anatomical nucleus may retain the narrower range for lookup.
  const span = argument.span, range = site.range, nominal = site.nominalRange;
  return !!(argument.role === AdviceArgumentRole.Site && span && range &&
    span.end === range.end && (span.start === range.start ||
      nominal?.start === span.start && nominal.end === span.end && nominal.start <= range.start) &&
    argument.coding?.code === site.coding?.code && argument.coding?.system === site.coding?.system);
}
