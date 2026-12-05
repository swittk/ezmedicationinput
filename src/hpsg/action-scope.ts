import { NON_OCULAR_DOSE_UNITS, OCULAR_ROUTE_CODES } from "./lexical-classes";
import type { HpsgEventSelection } from "./event-constituents";
import type { HpsgConditionFeature, HpsgActivityDaughter, HpsgPrnFeature } from "./signature";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, type AdviceArgument, type TextRange } from "../types";
import { selectedActionOrigin, selectedActionOwnsMethod, selectedActionAttachment } from "./action-binding";
import type { HpsgClockDaughter, HpsgInstructionAmount, HpsgInstructionReference, HpsgDoseFeature, HpsgMethodFeature, HpsgScheduleFeature, HpsgSiteFeature, HpsgRouteFeature, HpsgSign, HpsgSynsem } from "./signature";

/** An unmeasured selected head cannot acquire another head's measured daughter.
 * An explicit preparation/reference construction names the consuming head. */
export function selectedMethodScope(
  method: HpsgMethodFeature | undefined, doses: readonly (HpsgDoseFeature | undefined)[],
  actions: readonly AdviceFrame[] | undefined
): HpsgMethodFeature | undefined {
  if (!method?.sourceRange) return method;
  const action = actions?.find(frame => selectedActionOwnsMethod(selectedActionOrigin(frame), method));
  if (!action) {
    const sources = method.sourceRanges ?? [method.sourceRange];
    const governed = actions?.some(frame => frame.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
      argument.span && sources.every(source => source && argument.span!.start <= source.start && source.end <= argument.span!.end)));
    return governed ? { ...method, headClass: "procedure" } : method;
  }
  const bindings = doses.map(dose => dose?.actionBinding).filter((binding): binding is NonNullable<typeof binding> => Boolean(binding));
  if (bindings.some(binding => selectedActionOwnsMethod(selectedActionOrigin(binding.administration ?? binding.frame), method)))
    return method.headClass === "administration" ? method : { ...method, headClass: "administration" };
  const repeatedAdministration = action.predicate.semanticClass === "administration" &&
    bindings.some(binding => binding.frame.predicate.lemma === action.predicate.lemma &&
      binding.frame.predicate.semanticClass === action.predicate.semanticClass);
  if (repeatedAdministration || method.doseReference || action.args.some(argument =>
      argument.role === AdviceArgumentRole.Amount && argument.quantity)) return method;
  if (doses.some(Boolean) && !bindings.length && action.predicate.semanticClass !== "administration" ||
      bindings.some(binding => actions?.some(candidate =>
      selectedActionOrigin(candidate) === selectedActionOrigin(binding.frame)) &&
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(action)))
    return method.headClass === "procedure" ? method : { ...method, headClass: "procedure" };
  return method;
}

/** Preserve actual measured daughters across association; never rebuild a dose
 * from action arguments after a competing head has occupied the canonical slot. */
export function mergeInstructionAmounts(left: HpsgSynsem, right: HpsgSynsem): readonly HpsgInstructionAmount[] | undefined {
  const result: HpsgInstructionAmount[] = [];
  const add = (member: HpsgInstructionAmount) => {
    const binding = member.dose.actionBinding;
    if (!binding) return;
    const index = result.findIndex(prior => prior.dose.actionBinding &&
      selectedActionOrigin(prior.dose.actionBinding.frame) === selectedActionOrigin(binding.frame) &&
      prior.dose.actionBinding.argument === binding.argument);
    if (index < 0) result.push(member);
    else if (member.dose !== result[index].dose) result[index] = {
      dose: binding.administration || !result[index].dose.actionBinding?.administration ? member.dose : result[index].dose,
      method: member.method ?? result[index].method
    };
  };
  for (const member of left.valence.instructionAmounts ?? []) add(member);
  for (const member of right.valence.instructionAmounts ?? []) add(member);
  if (left.head.dose?.actionBinding) add({ dose: left.head.dose });
  if (right.head.dose?.actionBinding) add({ dose: right.head.dose });
  if (!result.length) return undefined;
  return result.map(member => {
    const binding = member.dose.actionBinding!;
    const owner = selectedActionOrigin(binding.administration ?? binding.frame);
    const method = [left.head.method, right.head.method].find(value => value && selectedActionOwnsMethod(owner, value));
    if (!method || method === member.method) return member;
    const sources = (method.sourceRanges ?? (method.sourceRange ? [method.sourceRange] : []))
      .filter(range => owner.span.start <= range.start && range.end <= owner.span.end);
    return { ...member, method: sources.length ? { ...method, sourceRange: sources[0], sourceRanges: sources } : method };
  });
}

export function mergeInstructionReferences(
  left: readonly HpsgInstructionReference[] | undefined, right: readonly HpsgInstructionReference[] | undefined
): readonly HpsgInstructionReference[] | undefined {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  for (const reference of right) if (!result.some(prior =>
      selectedActionOrigin(prior.frame) === selectedActionOrigin(reference.frame) && prior.argument === reference.argument))
    result.push(reference);
  return result;
}

/** A selected Activity referring to administration binds to one actual earlier
 * measured head. Ambiguous multiple administrations retain their open valence. */
export function referencedAdministrationDaughter(
  left: HpsgSynsem, right: HpsgSynsem, amounts: readonly HpsgInstructionAmount[] | undefined,
  actions: readonly AdviceFrame[] | undefined
): HpsgInstructionAmount | undefined {
  if (!amounts || amounts.length < 2 || !actions?.length) return undefined;
  const references: Array<{ source: TextRange; owner?: AdviceFrame }> = [];
  for (const source of [left, right]) {
    for (const reference of source.valence.instructionReferences ?? [])
      references.push({ source: reference.sourceRange, owner: reference.frame });
    for (const activity of source.valence.temporal?.activities ?? [])
      if (activity.value.relation === "after" && activity.value.activity.coding?.code === "18629005" &&
          activity.value.activity.coding.system === "http://snomed.info/sct") references.push({ source: activity.sourceRange });
    for (const event of source.cont.eventSelections ?? []) for (const daughter of event.daughters) {
      const nominal = daughter.nominal.argument;
      if (daughter.relation === "after" && nominal?.conceptId === "medication-administration" && nominal.span)
        references.push({ source: nominal.span });
    }
  }
  for (const reference of references) {
    const source = reference.source;
    const owner = reference.owner ? actions.find(frame => selectedActionOrigin(frame) === selectedActionOrigin(reference.owner!))
      : actions.find(frame => frame.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
      (argument.conceptId === "medication-administration" || argument.coding?.code === "18629005" &&
        argument.coding.system === "http://snomed.info/sct") && argument.span &&
      source.start <= argument.span.start && argument.span.end <= source.end));
    if (!owner || owner.polarity === AdvicePolarity.Negate) continue;
    const origin = selectedActionOrigin(owner);
    if (!amounts.some(member => selectedActionOrigin(member.dose.actionBinding!.administration ??
        member.dose.actionBinding!.frame) === origin)) continue;
    const prior = amounts.filter(member => {
      const binding = member.dose.actionBinding!, frame = selectedActionOrigin(binding.administration ?? binding.frame);
      return frame !== origin && frame.span.end <= origin.span.start && member.method &&
        frame.polarity !== AdvicePolarity.Negate && actions.some(action => selectedActionOrigin(action) === frame);
    });
    if (prior.length === 1) return prior[0];
  }
  return undefined;
}

export interface SelectedActionScope {
  owner?: AdviceFrame;
  argument?: AdviceArgument;
  attachmentClass: "administration" | "procedure";
}

/** The actual selected head and its exact complement license attachment.
 * No candidate program, source wording, or distant head is consulted. */
export function selectedActionScope(
  sourceRange: TextRange, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  expectedOwner?: AdviceFrame, role?: AdviceArgumentRole
): SelectedActionScope {
  let owner: AdviceFrame | undefined, argument: AdviceArgument | undefined;
  for (const action of actions ?? []) {
    if (expectedOwner && selectedActionOrigin(action) !== selectedActionOrigin(expectedOwner)) continue;
    for (const candidate of action.args) {
      if (role && candidate.role !== role) continue;
      const span = candidate.span;
      if (!span || span.start >= sourceRange.end || sourceRange.start >= span.end) continue;
      if (!argument?.span || span.end - span.start < argument.span.end - argument.span.start) {
        owner = action; argument = candidate;
      }
    }
    if (expectedOwner && !owner) owner = action;
  }
  if (!owner) return { attachmentClass: expectedOwner ? "procedure" : "administration" };
  return { owner, argument, attachmentClass: selectedActionAttachment(owner, dose, method, argument) };
}

/** Scope is selected from actual daughters, never from other lexical candidates. */
export function selectClockDaughters(
  clocks: HpsgClockDaughter[] | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): HpsgClockDaughter[] | undefined {
  if (!clocks?.length) return clocks;
  return clocks.map(clock => {
    const selected = selectedActionScope(clock.sourceRange, actions, dose, method, undefined, AdviceArgumentRole.Time);
    const relative = (clock.relation === "before" || clock.relation === "after") &&
      selected.argument?.role === AdviceArgumentRole.Time && selected.argument.relation === clock.relation;
    const selectedScope = relative ? "procedure" : selected.attachmentClass;
    if (clock.owner === selected.owner && clock.selectedScope === selectedScope) return clock;
    return { ...clock, owner: selected.owner, selectedScope };
  });
}

/** A clock value remains tied to its own lexical daughter when schedules merge. */
export function scopeClockSchedule(
  schedule: HpsgScheduleFeature | undefined, clocks: readonly HpsgClockDaughter[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule?.timeOfDay?.length || !clocks?.length) return schedule;
  const contributed = new Set<string>(), admitted = new Set<string>();
  for (const clock of clocks) for (const value of clock.values) {
    contributed.add(value);
    if (clock.selectedScope !== "procedure") admitted.add(value);
  }
  const values = schedule.timeOfDay.filter(value => !contributed.has(value) || admitted.has(value));
  if (values.length === schedule.timeOfDay.length)
    return schedule.attachmentClass === "procedure" && values.some(value => admitted.has(value))
      ? { ...schedule, attachmentClass: "administration" } : schedule;
  const otherMeaning = Object.keys(schedule).some(key =>
    ["timeOfDay", "attachmentClass", "sourceRanges", "timingCode"].indexOf(key) < 0 &&
    schedule[key as keyof HpsgScheduleFeature] !== undefined);
  if (!values.length && !otherMeaning) return { ...schedule, attachmentClass: "procedure" };
  return { ...schedule, timeOfDay: values.length ? values : undefined, attachmentClass: "administration" };
}


/** A recipient remains local until its actual selected administration head owns it. */
export function scopeSelectedSite(
  site: HpsgSiteFeature | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): HpsgSiteFeature | undefined {
  if (!site?.actionOwner) return site;
  const sourceRange = site.range ?? site.actionOwner.args.find(argument =>
    argument.role === AdviceArgumentRole.Site)?.span ?? site.actionOwner.span;
  const scope = selectedActionScope(sourceRange, actions, dose, method, site.administrationOwner ?? site.actionOwner);
  return site.attachmentClass === scope.attachmentClass ? site : { ...site, attachmentClass: scope.attachmentClass };
}

/** A route supplied by a lexical method or Site keeps that daughter's scope. */
export function scopeSelectedRoute(
  route: HpsgRouteFeature | undefined, method: HpsgMethodFeature | undefined,
  site: HpsgSiteFeature | undefined, actions?: readonly AdviceFrame[], dose?: HpsgDoseFeature
): HpsgRouteFeature | undefined {
  if (!route?.sourceRange) return route;
  const overlaps = (span: TextRange | undefined) => span &&
    span.start < route.sourceRange!.end && route.sourceRange!.start < span.end;
  const activity = selectedActionScope(route.sourceRange, actions, dose, method, undefined, AdviceArgumentRole.Activity);
  const activityOwns = activity.argument?.span && activity.argument.span.start <= route.sourceRange.start &&
    route.sourceRange.end <= activity.argument.span.end;
  const attachmentClass = activityOwns ? activity.attachmentClass :
    overlaps(method?.sourceRange) ? method?.headClass :
    site?.actionOwner && overlaps(site.range) ? site.attachmentClass : undefined;
  return attachmentClass && route.attachmentClass !== attachmentClass ? { ...route, attachmentClass } : route;
}


/** A declared treatment locus is an open recipient of the following actual
 * application head. Both selected daughters are required; no later head scan. */
export function bindTreatmentSiteDaughters(
  left: HpsgSign, right: HpsgSign, leftSynsem = left.synsem, rightSynsem = right.synsem
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const site = leftSynsem.valence.site, method = rightSynsem.head.method;
  if (left.span.end !== right.span.start || !site?.treatmentLocus || !site.actionOwner ||
      site.administrationOwner || rightSynsem.valence.site ||
      leftSynsem.nonlocal?.scopeRequirements?.length || leftSynsem.cont.scopeClosed) return undefined;
  const origin = selectedActionOrigin(site.actionOwner);
  if (origin.predicate.semanticClass !== "cleanse" || origin.polarity === AdvicePolarity.Negate ||
      !leftSynsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === origin))
    return undefined;
  const continuing = rightSynsem.valence.instructionActions?.filter(action =>
    selectedActionOrigin(action) !== origin);
  if (!method?.applicationVerb || !method.sourceRange) {
    if (!continuing?.length || continuing.some(action => action.predicate.semanticClass !== "cleanse" ||
        action.polarity === AdvicePolarity.Negate || action.args.some(argument =>
          argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Amount && argument.quantity)))
      return undefined;
    return { left: { ...leftSynsem, valence: { ...leftSynsem.valence, site: { ...site,
      preparationHeads: [...(site.preparationHeads ?? []), ...continuing] } } }, right: rightSynsem };
  }
  const application = rightSynsem.valence.instructionActions?.find(action =>
    selectedActionOwnsMethod(selectedActionOrigin(action), method));
  if (!application || application.polarity === AdvicePolarity.Negate ||
      application.args.some(argument => argument.role === AdviceArgumentRole.Site)) return undefined;
  // An intervening selected head is a separate daughter, not an implicit bridge.
  if (leftSynsem.valence.instructionActions?.some(action =>
      selectedActionOrigin(action) !== origin && action.span.start >= origin.span.end &&
      !site.preparationHeads?.some(head => selectedActionOrigin(head) === selectedActionOrigin(action)))) return undefined;
  const localMethod = leftSynsem.head.method && selectedActionOwnsMethod(origin, leftSynsem.head.method)
    ? { ...leftSynsem.head.method, headClass: "procedure" as const } : leftSynsem.head.method;
  return { left: { ...leftSynsem, head: { ...leftSynsem.head, method: localMethod },
    valence: { ...leftSynsem.valence, site: { ...site, administrationOwner: application,
      attachmentClass: "administration" } } }, right: rightSynsem };
}

function sameRange(left: TextRange, right: TextRange): boolean {
  return left.start === right.start && left.end === right.end;
}

/** Recompose only the selected event daughters at their action mother.
 * Unrelated clocks, cadence, bounds and source facts remain their own daughters. */
function eventScheduleAtMother(
  source: HpsgSynsem, previous: readonly HpsgEventSelection[], selected: readonly HpsgEventSelection[]
): HpsgScheduleFeature | undefined {
  const owned = previous.filter(event => event.timing);
  const admitted = selected.filter(event => event.timing && event.representation === "schedule");
  const schedule: HpsgScheduleFeature = { ...source.head.schedule };
  const directAnchors = source.valence.temporal?.eventAnchors?.filter(anchor =>
    !owned.some(event => event.timing!.anchors?.some(value =>
      value.event === anchor.event && sameRange(value.sourceRange, anchor.sourceRange))));
  const eventWhen = new Set(owned.reduce<string[]>((values, event) => values.concat(event.timing!.schedule.when ?? []), []));
  const when = (schedule.when ?? []).filter(value => !eventWhen.has(value) ||
    directAnchors?.some(anchor => anchor.event === value));
  for (const event of admitted) for (const value of event.timing!.schedule.when ?? [])
    if (when.indexOf(value) < 0) when.push(value);
  schedule.when = when.length ? when : undefined;
  const activities = (schedule.activityTiming ?? []).filter(value =>
    !owned.some(event => event.timing!.schedule.activityTiming?.indexOf(value) !== undefined &&
      event.timing!.schedule.activityTiming!.indexOf(value) >= 0));
  for (const event of admitted) for (const value of event.timing!.schedule.activityTiming ?? [])
    if (activities.indexOf(value) < 0) activities.push(value);
  schedule.activityTiming = activities.length ? activities : undefined;
  if (owned.some(event => event.timing!.schedule.eventAlternatives === schedule.eventAlternatives))
    schedule.eventAlternatives = admitted.find(event => event.timing!.schedule.eventAlternatives)?.timing!.schedule.eventAlternatives;
  for (const key of ["offset", "offsetMin", "offsetMax"] as const) {
    if (owned.some(event => event.timing!.schedule[key] !== undefined &&
        event.timing!.schedule[key] === schedule[key]))
      schedule[key] = admitted.find(event => event.timing!.schedule[key] !== undefined)?.timing!.schedule[key];
  }
  const independentRecurrence = source.valence.temporal?.recurrenceRanges?.some(range =>
    !owned.some(event => sameRange(event.source, range)));
  if (!independentRecurrence) for (const key of ["frequency", "period", "periodUnit", "timingCode"] as const) {
    if (owned.some(event => event.timing!.schedule[key] !== undefined &&
        event.timing!.schedule[key] === schedule[key])) {
      const contribution = admitted.find(event => event.timing!.schedule[key] !== undefined)?.timing!.schedule;
      if (key === "frequency") schedule.frequency = contribution?.frequency;
      else if (key === "period") schedule.period = contribution?.period;
      else if (key === "periodUnit") schedule.periodUnit = contribution?.periodUnit;
      else schedule.timingCode = contribution?.timingCode;
    }
  }
  const ranges = (schedule.sourceRanges ?? []).filter(range => !owned.some(event => sameRange(event.source, range)));
  for (const event of admitted) if (!ranges.some(range => sameRange(range, event.source))) ranges.push(event.source);
  schedule.sourceRanges = ranges.length ? ranges : undefined;
  if (!Object.keys(schedule).some(key => key !== "sourceRanges" && key !== "attachmentClass" &&
      schedule[key as keyof HpsgScheduleFeature] !== undefined)) return undefined;
  return schedule;
}

/** Exact event alternatives are selected by the actual action/dose mother,
 * including the actual condition mother. There is no source-program lookup. */
export function selectEventDaughters(
  source: HpsgSynsem, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  condition?: HpsgConditionFeature
): HpsgSynsem {
  const events = source.cont.eventSelections;
  if (!events?.some(event => event.timing)) return source;
  let changed = false;
  const selected = events.map(event => {
    if (!event.timing) return event;
    const scope = selectedActionScope(event.source, actions, dose, method, event.owner);
    const selectedCondition = condition ?? event.condition;
    const conditional = scope.owner && selectedCondition?.frames.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(scope.owner!));
    const representation = conditional || scope.attachmentClass === "procedure" ? "instruction" : "schedule";
    const owner = scope.owner;
    if (event.representation === representation && (!conditional || event.condition === selectedCondition) &&
        (!owner && !event.owner || owner && event.owner &&
          selectedActionOrigin(owner) === selectedActionOrigin(event.owner))) return event;
    changed = true;
    return { ...event, owner, representation, ...(conditional ? { condition: selectedCondition } : {}),
      arguments: representation === "instruction" ? event.timing.arguments : undefined,
      instruction: representation === "instruction" ? event.instruction ?? event.timing.instruction : undefined,
      administration: representation === "schedule" && owner ? { head: selectedActionOrigin(owner).span } : undefined
    } as HpsgEventSelection;
  });
  if (!changed) return source;
  let instructions = source.valence.instructions?.filter(row =>
    !events.some((event, index) => selected[index] !== event && event.instruction === row));
  for (let index = 0; index < selected.length; index++) {
    const instruction = selected[index].instruction;
    if (selected[index] !== events[index] && instruction && instructions?.indexOf(instruction) === -1)
      instructions.push(instruction);
    else if (selected[index] !== events[index] && instruction && !instructions) instructions = [instruction];
  }
  const temporal = source.valence.temporal;
  let anchors = temporal?.eventAnchors?.filter(anchor => !events.some(event => event.timing?.anchors?.some(value =>
    value.event === anchor.event && sameRange(value.sourceRange, anchor.sourceRange))));
  for (const event of selected) if (event.representation === "schedule") for (const anchor of event.timing?.anchors ?? [])
    (anchors ??= []).push(event.administration ? { ...anchor, administration: event.administration } : anchor);
  const recurrenceRanges = temporal?.recurrenceRanges?.filter(range =>
    !selected.some(event => event.representation === "instruction" && event.timing && sameRange(event.source, range)));
  const syntax = source.cont.eventSyntax;
  return { ...source, head: { ...source.head, schedule: eventScheduleAtMother(source, events, selected) },
    valence: { ...source.valence, instructions: instructions?.length ? instructions : undefined,
      ...(temporal || anchors?.length ? { temporal: { ...temporal,
        eventAnchors: anchors?.length ? anchors : undefined, recurrenceRanges } } : {}) },
    cont: { ...source.cont, eventSelections: selected,
      ...(syntax?.kind === "phrase" ? { eventSyntax: { ...syntax,
        selection: selected.find(event => event.source === syntax.selection.source) ?? syntax.selection } } : {}) }
  };
}

/** A closed fronted Activity and its actual following procedural head form a
 * condition. The original event and action remain the construction daughters. */
export function selectedActivityCondition(
  eventSign: HpsgSign, targetSign: HpsgSign,
  sourceText?: (start: number, end: number) => string
): HpsgConditionFeature | undefined {
  const syntax = eventSign.synsem.cont.eventSyntax;
  if (syntax?.kind !== "phrase" || syntax.selection.daughters.length !== 1) return undefined;
  const event = syntax.selection, daughter = event.daughters[0];
  if (!daughter.nominal.temporalActivity || daughter.quantity ||
      (daughter.relation !== "before" && daughter.relation !== "after")) return undefined;
  const actions = targetSign.synsem.valence.instructionActions;
  const source = event.timing?.arguments[0]?.span ?? daughter.nominal.argument?.span;
  const first = targetSign.tokens[0], last = targetSign.tokens[targetSign.tokens.length - 1];
  if (!source || !first || !last || event.source.end > first.sourceStart) return undefined;
  const owner = actions?.find(frame => frame.args.some(argument =>
    argument.role === AdviceArgumentRole.Activity && argument.span && sameRange(argument.span, source))) ??
    actions?.find(frame => frame.span.start === first.sourceStart && frame.span.end <= last.sourceEnd);
  if (!owner) return undefined;
  const scope = selectedActionScope(event.source, actions, targetSign.synsem.head.dose,
    targetSign.synsem.head.method, owner);
  if (scope.attachmentClass !== "procedure") return undefined;
  const text = event.timing?.instruction.text ?? event.instruction?.text;
  if (!text) return undefined;
  return { relation: daughter.relation as HpsgConditionFeature["relation"], text,
    fullText: sourceText?.(event.source.start, last.sourceEnd) ?? text + " " + owner.sourceText,
    sourceStart: event.source.start, sourceEnd: event.source.end,
    targetStart: first.sourceStart, targetEnd: last.sourceEnd, frames: [owner],
    safety: owner.polarity === AdvicePolarity.Negate || owner.force === AdviceForce.Warning || owner.force === AdviceForce.Caution,
    predicateTiming: { ...(event.timing?.arguments[0] ?? daughter.nominal.argument!), relation: daughter.relation as HpsgConditionFeature["relation"], span: source }
  };
}


/** Ocular abbreviations compete with cadence only after actual route/quantity
 * daughters are selected. An explicit ocular route remains a distinct license. */
export function selectedSiteAcceptsDose(
  site: HpsgSiteFeature | undefined, dose: HpsgDoseFeature | undefined,
  route: HpsgRouteFeature | undefined
): boolean {
  if (!site || site.attachmentClass === "procedure" || site.source !== "abbreviation" ||
      !site.routeHint || !OCULAR_ROUTE_CODES.has(site.routeHint) || !dose?.unit ||
      !NON_OCULAR_DOSE_UNITS.has(dose.unit)) return true;
  const source = route?.sourceRange, nominal = site.range;
  const explicitRoute = source && nominal && (source.end <= nominal.start || nominal.end <= source.start);
  return Boolean(route && OCULAR_ROUTE_CODES.has(route.code) && explicitRoute);
}

export function selectActivityDaughters(
  activities: HpsgActivityDaughter[] | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): HpsgActivityDaughter[] | undefined {
  return activities?.map(activity => {
    const scope = selectedActionScope(activity.sourceRange, actions, dose, method, activity.owner, AdviceArgumentRole.Activity);
    return activity.owner === scope.owner && activity.selectedScope === scope.attachmentClass
      ? activity : { ...activity, owner: scope.owner, selectedScope: scope.attachmentClass };
  });
}

export function scopeActivitySchedule(
  schedule: HpsgScheduleFeature | undefined, activities: readonly HpsgActivityDaughter[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule?.activityTiming?.length || !activities?.length) return schedule;
  const values = schedule.activityTiming.filter(value =>
    !activities.some(activity => activity.value === value) ||
    activities.some(activity => activity.value === value && activity.selectedScope !== "procedure"));
  if (values.length === schedule.activityTiming.length) return schedule;
  const other = Object.keys(schedule).some(key =>
    ["activityTiming", "sourceRanges", "attachmentClass", "timingCode"].indexOf(key) < 0 &&
    schedule[key as keyof HpsgScheduleFeature] !== undefined);
  return !values.length && !other ? undefined
    : { ...schedule, activityTiming: values.length ? values : undefined };
}

type EventAnchor = NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>[number];
export function selectDirectEventAnchors(
  anchors: EventAnchor[] | undefined, events: readonly HpsgEventSelection[] | undefined,
  actions: readonly AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined
): EventAnchor[] | undefined {
  return anchors?.map(anchor => {
    // The closed main-chart phrase already selected its exact representation.
    if (events?.some(event => event.timing?.anchors?.some(value =>
        value.event === anchor.event && sameRange(value.sourceRange, anchor.sourceRange)))) return anchor;
    const scope = selectedActionScope(anchor.sourceRange, actions, dose, method, anchor.owner);
    return anchor.owner === scope.owner && anchor.selectedScope === scope.attachmentClass ? anchor
      : { ...anchor, owner: scope.owner, selectedScope: scope.attachmentClass };
  });
}

export function scopeDirectEventSchedule(
  schedule: HpsgScheduleFeature | undefined, anchors: readonly EventAnchor[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule?.when?.length || !anchors?.length) return schedule;
  const when = schedule.when.filter(value => !anchors.some(anchor => anchor.event === value) ||
    anchors.some(anchor => anchor.event === value && anchor.selectedScope !== "procedure"));
  if (when.length === schedule.when.length) return schedule;
  const other = Object.keys(schedule).some(key =>
    ["when", "sourceRanges", "attachmentClass", "timingCode"].indexOf(key) < 0 &&
    schedule[key as keyof HpsgScheduleFeature] !== undefined);
  return !when.length && !other ? undefined : { ...schedule, when: when.length ? when : undefined };
}

/** The actual complete head determines whether this predicate is a dose guard
 * or an instruction condition. A reference Time keeps its measured follow-up local. */
export function conditionTargetIsAdministration(target: HpsgSynsem, frames: readonly AdviceFrame[]): boolean {
  if (frames.some(frame => frame.polarity === AdvicePolarity.Negate ||
      frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution ||
      target.valence.instructionReferences?.some(reference =>
        selectedActionOrigin(reference.frame) === selectedActionOrigin(frame)))) return false;
  const dose = target.head.dose, binding = dose?.actionBinding;
  if (dose && dose.attachmentClass !== "procedure" && (!binding || frames.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(binding.administration ?? binding.frame)))) return true;
  const method = target.head.method, schedule = target.head.schedule;
  if (!method || method.headClass === "procedure" || frames.length > 1 ||
      frames.length && !selectedActionOwnsMethod(selectedActionOrigin(frames[0]), method)) return false;
  const localAccompaniment = frames.some(frame => frame.args.some(argument =>
    (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Substance ||
      argument.role === AdviceArgumentRole.Material) && argument.relation === "with"));
  return !localAccompaniment && Boolean(target.valence.site && method.applicationVerb || schedule &&
    (schedule.frequency !== undefined || schedule.period !== undefined || schedule.timeOfDay?.length ||
      schedule.when?.length || schedule.activityTiming?.length));
}

/** The condition and its target are opposite daughters. No source program or
 * preassigned target interval participates in this selection. */
export function selectedInstructionCondition(
  conditionSign: HpsgSign, targetSign: HpsgSign,
  sourceText?: (start: number, end: number) => string
): HpsgConditionFeature | undefined {
  const daughter = conditionSign.synsem.valence.instructionCondition;
  if (!daughter || conditionSign.synsem.cont.scopeClosed || targetSign.synsem.valence.instructionCondition) return undefined;
  const members = targetSign.tokens.filter(token => !/^[,;.!?:]$/u.test(token.original));
  const first = members[0], last = members[members.length - 1];
  if (!first || !last || !(daughter.sourceEnd <= first.sourceStart || last.sourceEnd <= daughter.sourceStart)) return undefined;
  // A complete separate sentence cannot become this condition's target merely
  // because it was composed with the adjacent instruction earlier in the chart.
  if (targetSign.tokens.some(token => /^[;.!?]$/u.test(token.original) &&
      first.sourceStart < token.sourceStart && token.sourceEnd < last.sourceEnd)) return undefined;
  const frames = targetSign.synsem.valence.instructionActions ?? [];
  if (!frames.length && !targetSign.synsem.head.dose) return undefined;
  if (frames.some(frame => frame.span.start < first.sourceStart || last.sourceEnd < frame.span.end)) return undefined;
  const binding = targetSign.synsem.head.dose?.actionBinding;
  if (binding && !frames.some(frame => selectedActionOrigin(frame) ===
      selectedActionOrigin(binding.administration ?? binding.frame)) && !targetSign.synsem.valence.instructionReferences?.length)
    return undefined;
  const administration = conditionTargetIsAdministration(targetSign.synsem, frames);
  if (administration && !daughter.clinicalGuard) return undefined;
  const safety = frames.some(frame => frame.polarity === AdvicePolarity.Negate ||
    frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution);
  return { relation: daughter.relation, text: daughter.text,
    fullText: sourceText?.(Math.min(first.sourceStart, daughter.sourceStart), Math.max(last.sourceEnd, daughter.sourceEnd)) ??
      daughter.text + " " + frames.map(frame => frame.sourceText).join(" "),
    sourceStart: daughter.sourceStart, sourceEnd: daughter.sourceEnd,
    targetStart: first.sourceStart, targetEnd: last.sourceEnd, frames, safety,
    ...(daughter.predicate ? { predicate: daughter.predicate } : {}),
    ...(daughter.predicateTiming ? { predicateTiming: daughter.predicateTiming } : {}) };
}

/** A conditional PRN nominal cannot escape a selected neighboring instruction
 * and turn an unrelated standing administration into an as-needed dose. */
export function selectedPrnTargetCompatible(
  prn: HpsgPrnFeature | undefined, target: HpsgSynsem
): boolean {
  if (!prn?.conditional || !prn.sourceRange) return true;
  const source = prn.sourceRange;
  const actions = target.valence.instructionActions;
  if (!actions?.length) return true;
  let adjacent: AdviceFrame | undefined;
  for (const frame of actions) {
    if (frame.span.end <= source.start && (!adjacent || adjacent.span.end < frame.span.end)) adjacent = frame;
  }
  if (!adjacent) for (const frame of actions) {
    if (source.end <= frame.span.start && (!adjacent || frame.span.start < adjacent.span.start)) adjacent = frame;
  }
  if (!adjacent) return true;
  return conditionTargetIsAdministration(target, [adjacent]);
}
