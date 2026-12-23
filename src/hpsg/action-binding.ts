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
import type { HpsgEventComplement, HpsgEventNominal, HpsgEventSelection } from "./event-constituents-contracts";
import type { HpsgUnificationContext, IndependentActionSource, NativeProcedureSequenceSource, NativeUnificationSource } from "./unification-contracts";
import { canPlanNativeUnification } from "./native-unification-context";
import { JoinedVector, SourceCursor, materialize, phasePrefixes, type SourceVector, type PhaseList, foldPhaseRow, nativeSourceMeaning } from "./source-history";
import { conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { withholdingSenseOwner } from "./withholding-source";

/** An intrinsic withholding directive is not affirmative care even when
 * its surface is an imperative and its Object has no selected Dose. */
export function affirmativeProcedure(frame: AdviceFrame, definition?: MedicationInstructionActionDefinition): boolean {
  return !!definition?.procedural && frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
    frame.predicate.semanticClass !== "withhold-administration";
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

export function selectedActionOwnsMethod(frame: AdviceFrame, method: HpsgMethodFeature): boolean {
  if (method.actionOwner) {
    // The constructor chose this occurrence, not another reading of its origin.
    return selectedActionDescendsFrom(frame, method.actionOwner);
  }
  return originOwnsMethod(selectedActionOrigin(frame), method);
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

/** A composed procedure can retain the very Manner selected by
 * its PRN daughter even after projection into a measured member. */
export function ownsProcedureIndication(frame: AdviceFrame, manner: AdviceArgument): boolean {
  return selectedActionBinding(frame)?.localPrn === manner;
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

export interface SelectedEventChange {
  readonly before: HpsgEventSelection;
  readonly after: HpsgEventSelection;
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

export interface ExplicitProcedureNominalRoute {
  readonly owner: AdviceFrame;
  readonly site: TextRange;
  readonly route: TextRange;
  readonly code: NonNullable<HpsgRouteFeature["code"]>;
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

function selectedVerbalActivity(event: HpsgEventSelection): boolean {
  const args = event.timing?.arguments ?? event.arguments;
  return event.kind === "complement" && event.representation === "instruction" &&
    !event.condition && event.daughters.length === 1 &&
    event.daughters[0].nominal.actionSynsem?.valence.instructionDirectives?.length === 1 &&
    args?.[0]?.role === AdviceArgumentRole.Activity && !args[0].quantity;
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

const measuredSchedulePair = Symbol("selected measured schedule pair");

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
