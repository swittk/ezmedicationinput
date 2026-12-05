import { EventTiming } from "../types";
import { relationHasSemanticClass } from "../relation-terminology";
import type { AdviceArgument, AdviceFrame, CanonicalAdditionalInstructionExpr, TextRange } from "../types";
import type { HpsgClinicalAdjunctFeature, HpsgDurationComplement, HpsgInstructionManner, HpsgInstructionSupport, HpsgDoseFeature, HpsgMethodFeature, HpsgScheduleFeature, HpsgSign, HpsgSynsem } from "./signature";
import type { HpsgEventSelection } from "./event-constituents";

interface BoundAction {
  origin: AdviceFrame;
  events: readonly HpsgEventSelection[];
  dischargedArguments?: readonly AdviceArgument[];
  sourceText?: (start: number, end: number) => string;
}
const bindings = new WeakMap<AdviceFrame, BoundAction>();
const eventBindings = new WeakMap<AdviceFrame, WeakMap<HpsgEventSelection, AdviceFrame>>();
const actionDomains = new WeakMap<AdviceFrame, { span: TextRange; opaque: readonly TextRange[];
  dose?: HpsgDoseFeature; localDuration?: AdviceArgument }>();

/** Candidate source valence is finalized before chart composition. An internal
 * phrase in a complete opaque complement cannot escape to an earlier head. */
export function registerActionValenceDomain(
  frame: AdviceFrame, span: TextRange, opaque: readonly TextRange[], dose?: HpsgDoseFeature,
  localDuration?: AdviceArgument
): void {
  actionDomains.set(frame, { span, opaque, dose, localDuration });
}

function admitsSelectedComplement(frame: AdviceFrame, source: TextRange, detached: boolean): boolean {
  const domain = actionDomains.get(selectedActionOrigin(frame));
  if (!domain) return !detached;
  return domain.span.start <= source.start && source.end <= domain.span.end &&
    !domain.opaque.some(span => overlaps(span, source) && !(source.start <= span.start && span.end <= source.end));
}


export function selectedActionOrigin(frame: AdviceFrame): AdviceFrame {
  return bindings.get(frame)?.origin ?? frame;
}

/** Preserve the selected authored head when compiling a detached output shell. */
export function preserveSelectedActionOrigin(source: AdviceFrame, copy: AdviceFrame): AdviceFrame {
  bindings.set(copy, bindings.get(source) ?? { origin: source, events: [] });
  return copy;
}

const selectedActionIndexes = new WeakMap<readonly AdviceFrame[], ReadonlyMap<AdviceFrame, number>>();

/** Index only immutable selected daughters, never a preliminary action program. */
function selectedActionIndex(actions: readonly AdviceFrame[]): ReadonlyMap<AdviceFrame, number> {
  let index = selectedActionIndexes.get(actions);
  if (!index) {
    index = new Map(actions.map((frame, position) => [selectedActionOrigin(frame), position]));
    selectedActionIndexes.set(actions, index);
  }
  return index;
}

function selectActionArguments(frame: AdviceFrame, discharged: readonly AdviceArgument[]): AdviceFrame {
  if (!discharged.length) return frame;
  const excluded = new Set(discharged);
  const args = frame.args.filter(argument => !excluded.has(argument));
  if (args.length === frame.args.length) return frame;
  const prior = bindings.get(frame), next = { ...frame, args };
  bindings.set(next, { origin: prior?.origin ?? frame, events: prior?.events ?? [],
    sourceText: prior?.sourceText,
    dischargedArguments: [...(prior?.dischargedArguments ?? []), ...discharged] });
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
  const index = selectedActionIndex(actions);
  const heads = method.sourceRanges ?? [method.sourceRange];
  let consumed: Set<CanonicalAdditionalInstructionExpr> | undefined;
  const manners = members.filter(member => {
    const origin = selectedActionOrigin(member.frame), position = index.get(origin);
    if (position === undefined || actions[position].args.indexOf(member.argument) < 0 ||
        heads.some(range => origin.span.start <= range.start && range.end <= origin.span.end)) return true;
    (consumed ??= new Set()).add(member.instruction);
    return false;
  });
  return { manners: consumed ? manners.length ? manners : undefined : members, consumed };
}

function supportCondition(
  support: HpsgInstructionSupport, adjunct: HpsgClinicalAdjunctFeature | undefined, frame: AdviceFrame
): HpsgInstructionSupport {
  if (support.condition || !adjunct?.condition || adjunct.withholding || frame.polarity === "negate" ||
      frame.modality || !frame.args.length) return support;
  const range = adjunct.localRanges.find(candidate => support.sourceRange.end <= candidate.start &&
    frame.span.end <= candidate.end && frame.args.every(argument =>
      (argument.role === "object" || argument.role === "theme") && !argument.coding?.code &&
      !argument.conceptId && argument.span && candidate.start <= argument.span.start && argument.span.end <= candidate.end));
  return range ? { ...support, condition: { predicate: adjunct.condition, sourceRange: range } } : support;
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
  const index = actions?.length ? selectedActionIndex(actions) : undefined;
  const members = new Map<AdviceFrame, HpsgInstructionSupport>();
  for (const [supports, condition] of [[left, rightCondition], [right, leftCondition]] as const)
    for (const support of supports ?? []) {
      const origin = selectedActionOrigin(support.frame), position = index?.get(origin);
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
      schedule?.administrationOffsetMinutes === undefined || !schedule.relativeAdministrationInterval)
    return { interval, actions };
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  const position = selectedActionIndex(actions).get(owner);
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

/** Called only by the selected repeated-event refinement construction. */
export function selectRefiningActionTime(
  actions: AdviceFrame[], frame: AdviceFrame, events: readonly HpsgEventSelection[]
): AdviceFrame[] {
  const discharged = frame.args.filter(argument => argument.role === "time" && argument.span &&
    events.some(event => event.source.start <= argument.span!.start && argument.span!.end <= event.source.end));
  const selected = selectActionArguments(frame, discharged);
  if (selected === frame) return actions;
  const position = selectedActionIndex(actions).get(selectedActionOrigin(frame));
  if (position === undefined) return actions;
  const result = actions.slice(); result[position] = selected; return result;
}

/** The preparation/use mother selects its actual consumable nominal and
 * adjacent consuming head. Unknown gaps and another measured administration
 * cannot supply this complement. */
export function preparationUseDaughters(
  left: HpsgSign, right: HpsgSign, leftSynsem = left.synsem, rightSynsem = right.synsem
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const dose = leftSynsem.head.dose, binding = dose?.actionBinding;
  const method = rightSynsem.head.method;
  if (!binding?.preparation || binding.administration || !method?.sourceRange ||
      method.headClass === "procedure" || left.span.end !== right.span.start ||
      left.consumedTokenIndices.length !== left.span.end - left.span.start ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return undefined;
  const preparation = selectedActionOrigin(binding.frame);
  const continuesPreparation = (action: AdviceFrame): boolean =>
    action.predicate.semanticClass === "prepare" && action.polarity !== "negate" && !action.modality &&
    !action.args.some(argument => argument.quantity &&
      (argument.role === "amount" || argument.role === "theme" || argument.role === "object" ||
       argument.role === "substance" || argument.role === "material"));
  const preparationActions = leftSynsem.valence.instructionActions;
  if (!preparationActions?.some(action => selectedActionOrigin(action) === preparation) ||
      preparationActions.some(action => selectedActionOrigin(action) !== preparation &&
        preparation.span.end <= selectedActionOrigin(action).span.start && !continuesPreparation(action))) return undefined;
  const use = rightSynsem.valence.instructionActions?.find(action => {
    const origin = selectedActionOrigin(action);
    return origin.span.start <= method.sourceRange!.start && method.sourceRange!.end <= origin.span.end;
  });
  if (!use || use.polarity === "negate" || use.modality || preparation.span.end > use.span.start ||
      rightSynsem.valence.instructionActions?.some(action => {
        const origin = selectedActionOrigin(action);
        return origin !== selectedActionOrigin(use) && preparation.span.end <= origin.span.start &&
          origin.span.end <= use.span.start && !continuesPreparation(action);
      }) || use.args.some(argument => argument.role !== "time" && argument.role !== "meal_state" &&
        argument.role !== "manner" && argument.role !== "site" && argument.role !== "activity" &&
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
  if (!marked && incompatible) return undefined;
  return { left: { ...leftSynsem, head: { ...leftSynsem.head, dose: { ...dose,
    attachmentClass: "administration", actionBinding: { ...binding, administration: use } } } }, right: rightSynsem };
}

/** A consuming head's selected Immediate remains local when another selected
 * temporal/PRN daughter supplies the executable trigger. Maximums and course
 * bounds alone do not supply such a trigger. */
function hasPreparedUseTrigger(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (schedule.when?.some(event => event !== EventTiming.Immediate) ||
    schedule.timeOfDay?.length || schedule.activityTiming?.length || schedule.frequency !== undefined ||
    schedule.period !== undefined || schedule.calendarEvents?.length || schedule.dayOfWeek?.length ||
    schedule.eventWindow));
}
export function preparedUseSchedule(
  dose: HpsgDoseFeature | undefined, schedule: HpsgScheduleFeature | undefined, asNeeded: boolean,
  other?: HpsgScheduleFeature
): HpsgScheduleFeature | undefined {
  const binding = dose?.actionBinding, use = binding?.administration;
  if (!binding?.preparation || !use || !schedule?.when || schedule.when.indexOf(EventTiming.Immediate) < 0 ||
      !use.args.some(argument => argument.role === "time" && argument.conceptId === "immediacy")) return schedule;
  if (!asNeeded && !hasPreparedUseTrigger(schedule) && !hasPreparedUseTrigger(other)) return schedule;
  const when = schedule.when.filter(event => event !== EventTiming.Immediate);
  return { ...schedule, when: when.length ? when : undefined };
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

/** A selected medication-reference daughter may discharge a prior measured
 * amount. Both source heads and the registered nominal remain in the phrase. */
export function bindReferencedActionDose(
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  actions: readonly AdviceFrame[] | undefined
): HpsgDoseFeature | undefined {
  const reference = method?.doseReference, binding = dose?.actionBinding;
  if (!reference || !binding || doseBindingAcceptsMethod(dose, method) ||
      binding.frame.span.end > reference.frame.span.start ||
      reference.unit !== undefined && reference.unit !== dose.unit ||
      !actions?.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(binding.frame)) ||
      !actions.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(reference.frame))) return dose;
  return { ...dose, actionBinding: { ...binding, administration: reference.frame } };
}

/** The selected primary method and its exact dose daughter fill a provisional
 * nominal in that same authored action. A lexical Object is never copied into
 * the final carrier beside the Amount that discharged it. */
export function bindSelectedDoseArgument(
  actions: AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined
): AdviceFrame[] | undefined {
  const binding = dose?.actionBinding, source = binding?.argument.span;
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

/** Open bound amounts remain chart daughters until their selected head is present. */
export function hasOpenActionDose(synsem: HpsgSynsem): boolean {
  const binding = synsem.head.dose?.actionBinding;
  if (!binding) return false;
  if (synsem.head.method?.headClass !== "procedure" &&
      !doseBindingAcceptsMethod(synsem.head.dose, synsem.head.method)) return true;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  return !synsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === owner);
}

function overlaps(left: TextRange, right: TextRange): boolean {
  return left.start < right.end && right.start < left.end;
}

/** An actual selected measured nominal discharges the exact Amount licensed
 * by its selected head. Source containment and typed quantity must both agree. */
function measuredComplementDose(frame: AdviceFrame, event: HpsgEventSelection): HpsgDoseFeature | undefined {
  if (event.representation !== "instruction") return undefined;
  const dose = actionDomains.get(selectedActionOrigin(frame))?.dose;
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

function bindEvent(frame: AdviceFrame, event: HpsgEventSelection, sourceText?: (start: number, end: number) => string): AdviceFrame {
  if (!event.arguments?.length && event.representation !== "schedule") return frame;
  const prior = bindings.get(frame);
  if (prior && prior.events.indexOf(event) >= 0) return frame;
  const cached = eventBindings.get(frame)?.get(event);
  if (cached) return cached;
  const selected = event.arguments ?? [];
  const previous = prior?.events.find(value =>
    value.source.start === event.source.start && value.source.end === event.source.end);
  const supersededArguments = previous && previous.representation !== event.representation
    ? previous.arguments : undefined;
  const selectedAmount = measuredComplementDose(frame, event)?.actionBinding?.argument;
  let insertion = frame.args.length;
  const args: AdviceArgument[] = [];
  for (const argument of frame.args) {
    const provisionalScheduleNominal = argument.role === "object" || argument.role === "theme";
    // An exact schedule resolves an untyped nominal such as "1 hour". A
    // selected Time/Duration remains a source daughter of its authored action;
    // canonical schedule coverage decides only whether its wording is emitted.
    if (supersededArguments?.indexOf(argument) !== undefined && supersededArguments.indexOf(argument) >= 0 ||
        argument !== selectedAmount && argument.span && overlaps(argument.span, event.source) &&
        (event.representation !== "schedule" || provisionalScheduleNominal)) {
      insertion = Math.min(insertion, args.length);
    } else args.push(argument);
  }
  args.splice(insertion, 0, ...selected);
  // A canonical schedule with no changed action argument does not enlarge
  // that action's authored source or turn its temporal text into a local tail.
  if (!selected.length && args.length === frame.args.length) return frame;
  // Each selected complement owns its relation. A later event cannot impose
  // its governor on an unrelated Time such as Immediate or a first-dose
  // reference, so retain the authored head's compatibility summary unchanged.
  const relation = frame.relation;
  const span = { start: Math.min(frame.span.start, event.source.start),
    end: Math.max(frame.span.end, event.source.end) };
  const provenance = sourceText ?? prior?.sourceText;
  const next: AdviceFrame = {
    ...frame, args, span, relation,
    ...(provenance ? { sourceText: provenance(span.start, span.end) } : {})
  };
  bindings.set(next, { origin: prior?.origin ?? frame,
    events: [...(prior?.events ?? []).filter(value => value !== previous), event],
    sourceText: provenance, dischargedArguments: prior?.dischargedArguments });
  let cache = eventBindings.get(frame);
  if (!cache) eventBindings.set(frame, cache = new WeakMap());
  cache.set(event, next);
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
  for (const event of bindings.get(right)?.events ?? []) result = bindEvent(result, event, bindings.get(right)?.sourceText);
  return selectActionArguments(result, bindings.get(right)?.dischargedArguments ?? []);
}

/** A completed event cannot cut a complete selected typed nominal. The chart
 * must select compatible daughters before binding either interpretation. */
export function selectedActionEventsCompatible(
  actions: readonly AdviceFrame[] | undefined, events: readonly HpsgEventSelection[] | undefined,
  dose?: HpsgDoseFeature
): boolean {
  if (!actions?.length || !events?.length) return true;
  const binding = dose?.actionBinding;
  const consumingHead = binding?.preparation && binding.administration
    ? actions.find(action => selectedActionOrigin(action) === selectedActionOrigin(binding.administration!)) : undefined;
  for (const event of events) {
    // An actual preparation/use mother owns the consumer's local Immediate.
    // Its selected Time cannot simultaneously fill a meal's zero-offset slot.
    if (consumingHead && event.daughters.some(daughter => daughter.immediateSource &&
        consumingHead.args.some(argument => argument.role === "time" && argument.conceptId === "immediacy" &&
          argument.span?.start === daughter.immediateSource!.start && argument.span.end === daughter.immediateSource!.end)))
      return false;
    for (const action of actions) {
    if (!overlaps(action.span, event.source)) continue;
    const localDuration = actionDomains.get(selectedActionOrigin(action))?.localDuration;
    const measuredEvent = event.daughters.some(daughter => daughter.quantity);
    for (const argument of action.args) {
      if (!argument.span) continue;
      // Only the exact Duration licensed by the selected procedural head is
      // closed here. A provisional bound on a dose can still select its event.
      if (argument === localDuration && measuredEvent &&
          overlaps(argument.span, event.source)) return false;
      // The complete Activity keeps its selected role and governor. A shorter
      // registered head plus location must not weaken that same source into an
      // opaque Time wrapper; genuinely expanded unknown events remain eligible.
      if (argument.role === "activity" && !measuredEvent &&
          event.arguments?.some(selected => selected.role === "time" && selected.authoredPhrase &&
            selected.span?.end === argument.span!.end && selected.span.start <= argument.span!.start)) return false;
      if (!(argument.role === "material" || argument.role === "substance" ||
          argument.role === "time" && argument.quantity)) continue;
      if (overlaps(argument.span, event.source) &&
          !(event.source.start <= argument.span.start && argument.span.end <= event.source.end)) return false;
      // An opaque whole Object cannot replace a complete typed material
      // daughter merely because its source envelope contains that daughter.
      if ((argument.role === "material" || argument.role === "substance") &&
          event.arguments?.some(selected => selected.role === "object" && !selected.conceptId &&
            !selected.coding && !selected.codings?.length && selected.span &&
            selected.span.start <= argument.span!.start && argument.span!.end <= selected.span.end)) return false;
    }
    }
  }
  return true;
}

/** Discharge completed event valence against the selected enclosing command.
 * Bare event instructions retain their adjunct carrier; they create no head. */
export function bindSelectedActionEvents(
  actions: AdviceFrame[] | undefined,
  events: readonly HpsgEventSelection[] | undefined,
  instructions: CanonicalAdditionalInstructionExpr[] | undefined,
  sourceText?: (start: number, end: number) => string
): { actions: AdviceFrame[] | undefined; instructions: CanonicalAdditionalInstructionExpr[] | undefined;
  doses?: HpsgDoseFeature[]; events?: readonly HpsgEventSelection[] } {
  if (!actions?.length || !events?.some(event => event.arguments?.length || event.representation === "schedule"))
    return { actions, instructions, events };
  let selected = actions;
  let rows = instructions;
  let selectedEvents = events;
  let doses: HpsgDoseFeature[] | undefined;
  for (const event of events) {
    if (!event.arguments?.length && event.representation !== "schedule") continue;
    let ownerIndex = -1;
    for (let index = 0; index < selected.length; index++) {
      const frame = selected[index];
      if (frame.span.start > event.source.start || event.source.end > frame.span.end) continue;
      if (!admitsSelectedComplement(frame, event.source, false)) continue;
      if (ownerIndex < 0 || frame.span.end - frame.span.start <
          selected[ownerIndex].span.end - selected[ownerIndex].span.start) ownerIndex = index;
    }
    if (ownerIndex < 0) {
      // The completed adjunct can follow an independently selected cadence.
      // The closest preceding selected head is its syntactic governor; an
      // intervening selected command starts a different valence domain.
      for (let index = 0; index < selected.length; index++) {
        const frame = selected[index];
        if (frame.span.start >= event.source.start) continue;
        if (!admitsSelectedComplement(frame, event.source, true)) continue;
        if (ownerIndex < 0 || selected[ownerIndex].span.start < frame.span.start) ownerIndex = index;
      }
    }
    if (ownerIndex < 0) continue;
    const owner = selected[ownerIndex];
    const measuredDose = measuredComplementDose(owner, event);
    if (measuredDose && (!doses || doses.indexOf(measuredDose) < 0)) (doses ??= []).push(measuredDose);
    const bound = bindEvent(owner, event, sourceText);
    if (bound !== owner) {
      if (selected === actions) selected = actions.slice();
      selected[ownerIndex] = bound;
    }
    if (event.arguments?.length && rows?.length) rows = rows.map(row => {
      if (row.attachment !== "administration") return row;
      if (row !== event.instruction) return row;
      const source = event.instruction.evidence?.[0]?.spans[0];
      if (!source) return row;
      const frame: AdviceFrame = {
        ...bound,
        args: event.arguments!.slice(),
        relation: event.arguments!.find(argument => argument.relation)?.relation,
        span: { ...event.source },
        sourceText: source.text
      };
      preserveSelectedActionOrigin(bound, frame);
      // Binding retains the selected adjunct wording. Complete headed
      // warnings are materialized once after graph closure, using this exact
      // action identity rather than generating a second competing row here.
      const instruction = { ...row, frames: [frame] };
      selectedEvents = (selectedEvents ?? []).map(selectedEvent =>
        selectedEvent === event ? { ...event, instruction, owner: bound } : selectedEvent);
      return instruction;
    });
  }
  return { actions: selected, instructions: rows, doses, events: selectedEvents };
}
