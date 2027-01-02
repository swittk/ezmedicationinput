import { getLocalWeekday, getTimeParts, parseClockParts } from "../execution/calendar";
import { eventVisitClocks } from "../execution/engine";
import { isNextDoseReference } from "../locale-realization";
/** "Hold 08:00 or 20:00", "skip the 8 PM dose or call the clinic": the order
 * does not say which dose is withheld. A dose that might be the held one is
 * not confirmed as due, while supply still covers every dose that can be given.
 * The selected action already keeps the choice in the course and on both wire
 * formats, so each option is applied here as the ordinary definite hold. */
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation } from "../types";
import { EventTiming } from "../types";
import type { CanonicalInstructionCondition, CanonicalInstructionGraph, FhirDayOfWeek, MedicationCondition, NextDueDoseOptions } from "../types";
import type { AdviceArgument, AdviceFrame, FhirExtension } from "../types";
import type { CanonicalAdministration, CanonicalCourse, CanonicalRecurrence, CanonicalStage } from "../canonical/course";
import { parseInstructionGraphExtension, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "../instruction-graph-fhir";
import { statedConditionTiming } from "../instruction-graph";
import { lexInput } from "../lexer/lex";
import { getDayOfWeekMeaning } from "../lexer/meaning";
import { clockHourInRange, coordinationConnectorKind, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS,
  DOSE_TARGET_FILLERS, DOSE_TARGET_NOMINAL_MODIFIERS, DOSE_TARGET_SLOT_HEADS, LIST_SEPARATORS, MEAL_RELATION_BY_TOKEN, MEAL_TIMING_BY_RELATION,
  normalizeTokenLower, parseClockAt, resolveEventTimingExpression } from "../hpsg/lexical-classes";
import { DAY_OF_WEEK_TOKENS, EVENT_TIMING_TOKENS } from "../maps";
import { equalStructuredValues } from "../stable-structure";
import { arrayIncludes } from "../utils/array";

const HOLD_LEMMA = "hold", WITHHOLD_CLASS = "withhold-administration";
const BEDTIME = EventTiming["Before Sleep"];
const DISJUNCTION_CUE = /(?:^|[\s\d])or\s|หรือ|\//iu;

interface HoldTarget { clocks: string[]; events: EventTiming[]; days: FhirDayOfWeek[] }
/** One uncertain hold: every option it names, and whether another action may replace it. */
interface UncertainHold { options: HoldTarget[]; optional: boolean; condition?: MedicationCondition }

/** An event name; Thai compounds such as "อาหารเช้า" are joined back from their words. */
function eventAt(words: readonly string[], surfaces: readonly string[], start: number): { timing: EventTiming; length: number } | undefined {
  for (let length = Math.min(3, surfaces.length - start); length > 1; length--) {
    const timing = EVENT_TIMING_TOKENS[surfaces.slice(start, start + length).join("")];
    if (timing) return { timing, length };
  }
  return resolveEventTimingExpression(words, start);
}

/** A named dose: "bedtime", "ก่อนนอน" or "before breakfast". */
function namedEvent(words: readonly string[], surfaces: readonly string[], start: number): { timing: EventTiming; length: number } | undefined {
  const direct = eventAt(words, surfaces, start);
  if (direct) return direct;
  const relation = MEAL_RELATION_BY_TOKEN.get(words[start]), event = relation && eventAt(words, surfaces, start + 1);
  if (!event) return undefined;
  const timing = relation === "before" && event.timing === BEDTIME ? BEDTIME : MEAL_TIMING_BY_RELATION.get(relation!)?.get(event.timing);
  return timing && { timing, length: event.length + 1 };
}

/** "08:00 or 20:00 on Monday": a day or a dose written once belongs to every option. */
function shareSingleMention(options: HoldTarget[]): void {
  const day = options.filter(option => option.days.length), slot = options.filter(option => option.clocks.length || option.events.length);
  if (day.length === 1 && slot.length === options.length)
    for (const option of options) option.days = day[0].days.slice();
  else if (slot.length === 1 && day.length === options.length)
    for (const option of options) { option.clocks = slot[0].clocks.slice(); option.events = slot[0].events.slice(); }
}

/** Read a complete list of clocks, weekdays or named doses, split at each "or". */
function readTargets(text: string): HoldTarget[] | undefined {
  const tokens = lexInput(text), words = tokens.map(normalizeTokenLower);
  const surfaces = tokens.map(token => token.lower);
  const options: HoldTarget[] = [{ clocks: [], events: [], days: [] }];
  for (let index = 0; index < tokens.length;) {
    const current = options[options.length - 1], word = words[index];
    const connector = coordinationConnectorKind(word);
    if (connector === "disjunction") {
      if (!current.clocks.length && !current.events.length && !current.days.length) return undefined;
      options.push({ clocks: [], events: [], days: [] });
      index++;
      continue;
    }
    const clock = parseClockAt(tokens, index);
    if (clock) {
      current.clocks.push(clock.value);
      index += clock.tokens.length;
      continue;
    }
    const day = DAY_OF_WEEK_TOKENS[word], days = day ? [day] : getDayOfWeekMeaning(tokens[index]);
    if (days?.length) {
      current.days.push(...days);
      index++;
      continue;
    }
    const event = namedEvent(words, surfaces, index);
    if (event) {
      current.events.push(event.timing);
      index += event.length;
      continue;
    }
    // Any other word may qualify the target, so the hold stays for review.
    if (connector !== "conjunction" && !LIST_SEPARATORS.has(word) && !DOSE_TARGET_FILLERS.has(word) &&
        !DOSE_TARGET_NOMINAL_MODIFIERS.has(word) && !DOSE_TARGET_SLOT_HEADS.has(word)) return undefined;
    index++;
  }
  if (options.length > 1) shareSingleMention(options);
  return options;
}

/** The typed predicate of an "if" or "when" edge. "SBP < 90 after dialysis" is asked as written, not as any low SBP. */
function conditionPredicate(value: CanonicalInstructionCondition, timing?: AdviceArgument): MedicationCondition | undefined {
  if ("operator" in value) {
    if (value.operator === "not") {
      const condition = conditionPredicate(value.operands[0], timing);
      return condition && { kind: "not", condition };
    }
    const conditions = value.operands.map(operand => conditionPredicate(operand, timing));
    return conditions.every(Boolean) && conditions.length
      ? { kind: value.operator, conditions: conditions as MedicationCondition[] } : undefined;
  }
  const text = value.text?.trim() || value.measurement?.text.trim();
  if (timing && text) {
    const stated = `${text} ${statedConditionTiming(timing)}`;
    return { kind: "state", name: stated, text: stated, expected: true };
  }
  if (value.measurement) return value.measurement;
  return !text || value.quantity ? undefined
    : { kind: "state", name: text, expected: true, text, ...(value.coding?.code && value.coding.system
      ? { finding: { ...value.coding, system: value.coding.system, code: value.coding.code } } : {}) };
}

/** Another action offered instead of this hold: "skip it or call the clinic". */
function hasAlternativeAction(graph: CanonicalInstructionGraph, index: number): boolean {
  return [index - 1, index].some(left => {
    const first = graph.actions[left], second = graph.actions[left + 1];
    return Boolean(first && second && second.span.start >= first.span.end &&
      coordinationConnectorKind(graph.sourceText.slice(first.span.end, second.span.start)) === "disjunction");
  });
}

function isHold(frame: AdviceFrame): boolean {
  return frame.polarity !== AdvicePolarity.Negate && !frame.modality &&
    (frame.predicate.semanticClass === WITHHOLD_CLASS ||
      // "Hold 08:00 or 20:00" names only dose times, so nothing is physically held.
      frame.predicate.lemma === HOLD_LEMMA);
}

function uncertainHold(graph: CanonicalInstructionGraph, index: number): UncertainHold | undefined {
  const frame = graph.actions[index];
  if (!isHold(frame)) return undefined;
  let options: HoldTarget[] = [{ clocks: [], events: [], days: [] }];
  for (const argument of frame.args) {
    if (argument.quantity || argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Object &&
        argument.role !== AdviceArgumentRole.Theme) return undefined;
    const targets = readTargets(argument.text);
    if (!targets) return undefined;
    const combined: HoldTarget[] = [];
    for (const left of options) for (const right of targets) combined.push({ clocks: [...left.clocks, ...right.clocks],
      events: [...left.events, ...right.events], days: [...left.days, ...right.days] });
    options = combined;
  }
  const optional = hasAlternativeAction(graph, index);
  if (options.length < 2 && !optional) return undefined;
  const guards = graph.relations?.filter(relation => relation.toActionIndex === index && relation.fromActionIndex === undefined) ?? [];
  if (!guards.length) return { options, optional };
  if (guards.length > 1 || guards[0].conditionTiming || !guards[0].condition ||
      guards[0].kind !== AdviceRelation.If && guards[0].kind !== AdviceRelation.OnlyIf && guards[0].kind !== AdviceRelation.When) return undefined;
  const condition = conditionPredicate(guards[0].condition);
  return condition && { options, optional, condition };
}

interface Selected { clocks: string[]; events: EventTiming[] }

/** The clocks inside a named part of the day, such as "morning". */
function daypartClocks(recurrence: CanonicalRecurrence, event: EventTiming, delayMinutes = 0): string[] {
  const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
  return range ? (recurrence.clocks ?? []).filter(clock => {
    const { hour, minute } = parseClockParts(clock);
    return clockHourInRange(Math.floor((hour * 60 + minute + delayMinutes) / 60) % 24, range);
  }) : [];
}

/** "The morning dose" names one visit. Rows at 08:00 and 10:00 leave it open which one. */
function namesSeveralVisits(members: readonly CanonicalAdministration[], target: HoldTarget): boolean {
  return target.events.some(event => new Set(members.reduce<number[]>((visits, member) => visits.concat(
    member.schedule?.recurrence ? daypartClocks(member.schedule.recurrence, event, member.delayMinutes).map(clock => {
      const { hour, minute } = parseClockParts(clock);
      return hour * 60 + minute + (member.delayMinutes ?? 0);
    }) : []), [])).size > 1);
}

/** The member's own positions named by this target. */
function selectPositions(recurrence: CanonicalRecurrence, target: HoldTarget, delayMinutes = 0): Selected {
  // "Hold 08:00" names the visit itself, so a delayed 08:00 row is its 09:00 visit.
  const clocks = (recurrence.clocks ?? []).filter(clock => target.clocks.some(named => {
    const visit = parseClockParts(clock), wanted = parseClockParts(named);
    return delayMinutes && visit && wanted
      ? visit.hour * 60 + visit.minute + delayMinutes === wanted.hour * 60 + wanted.minute
      : equalStructuredValues(wanted, visit);
  }));
  const events: EventTiming[] = [];
  for (const event of target.events) {
    const members = DOSE_TARGET_EVENT_MEMBERS.get(event) ?? [event];
    for (const anchor of recurrence.anchors ?? [])
      if (arrayIncludes(members, anchor as EventTiming) && !arrayIncludes(events, anchor as EventTiming)) events.push(anchor as EventTiming);
    const within = daypartClocks(recurrence, event, delayMinutes);
    if (within.length === 1 && !arrayIncludes(clocks, within[0])) clocks.push(within[0]);
  }
  return { clocks, events };
}

type EventConfig = Pick<NextDueDoseOptions, "eventClock" | "mealOffsets">;
type HoldGuards = Map<MedicationCondition, { base?: MedicationCondition; condition: MedicationCondition; days: FhirDayOfWeek[] }>;

/** Apply one named option to one administration. Undefined means it cannot be applied faithfully. */
function holdMember(
  member: CanonicalAdministration, target: HoldTarget, condition: MedicationCondition | undefined, guards: HoldGuards, timeZone: string, config?: EventConfig
): CanonicalAdministration[] | undefined {
  const recurrence = member.schedule?.recurrence;
  if (!recurrence || !target.days.length && !condition) return undefined;
  const held: CanonicalAdministration = { ...member };
  if (condition) {
    held.predicate = { kind: "not", condition };
    guards.set(held.predicate, { base: member.predicate, condition, days: target.days });
  } else {
    held.excludedWeekdays = [...new Set([...(member.excludedWeekdays ?? []), ...target.days])];
  }
  if (!target.clocks.length && !target.events.length) return [held];
  const { clocks, events } = selectPositions(recurrence, target, member.delayMinutes);
  // Breakfast at 08:00 and the 08:00 clock are one visit, so they stay together.
  // "30 minutes before breakfast" is the 07:30 visit when breakfast is at 08:00.
  const instants = (anchor: string) => eventVisitClocks(anchor, recurrence, config ?? {}).map(clock => parseClockParts(clock));
  const resolved = (anchor: string) => { const visits = instants(anchor); return visits.length === 1 ? visits[0] : undefined; };
  const visits = [...clocks.map(clock => parseClockParts(clock)), ...events.map(resolved)];
  const coincides = (at: ReturnType<typeof resolved>) => Boolean(at) && visits.some(visit => equalStructuredValues(visit, at));
  for (const clock of recurrence.clocks ?? []) if (!arrayIncludes(clocks, clock) && coincides(parseClockParts(clock))) clocks.push(clock);
  for (const anchor of (recurrence.anchors ?? []) as EventTiming[])
    if (!arrayIncludes(events, anchor) && coincides(resolved(anchor))) events.push(anchor);
  const all = [...(recurrence.clocks ?? []), ...(recurrence.anchors ?? [])], chosen = clocks.length + events.length;
  if (!chosen) return [member];
  if (chosen === all.length) return [held];
  // "With meals" beside 08:00 gives that visit too, so the row cannot be divided there without repeating it.
  const sides = [true, false].map(keep => [
    ...(recurrence.clocks ?? []).filter(clock => arrayIncludes(clocks, clock) === keep).map(clock => parseClockParts(clock)),
    ...((recurrence.anchors ?? []) as EventTiming[]).filter(anchor => arrayIncludes(events, anchor) === keep).reduce<ReturnType<typeof instants>>(
      (visits, anchor) => visits.concat(instants(anchor)), [])]);
  if (sides[0].some(visit => sides[1].some(other => equalStructuredValues(visit, other)))) return undefined;
  // A shared dose count or authored maximum cannot be divided between the two parts.
  if (member.limits?.length || recurrence.count !== undefined || recurrence.countMax !== undefined || recurrence.sharedCount || recurrence.occurrenceCap ||
      recurrence.frequencyMax !== undefined || recurrence.frequency !== undefined && recurrence.frequency !== all.length) return undefined;
  // A complete timestamp is one visit, so it stays with the part that owns its clock or daypart.
  const named = (event: string): boolean => {
    const at = getTimeParts(new Date(event), timeZone);
    const states = (clock: string) => { const own = parseClockParts(clock); return own.hour === at.hour && own.minute === at.minute; };
    return clocks.some(states) || events.some(anchor => {
      const visit = resolved(anchor), range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(anchor);
      return visit ? visit.hour === at.hour && visit.minute === at.minute : range && clockHourInRange(at.hour, range);
    });
  };
  const timestamps = (keep: boolean) => member.schedule?.explicitEvents?.filter(event => event.length <= 10 || named(event) === keep);
  const part = (source: CanonicalAdministration, keep: boolean): CanonicalAdministration => {
    const times = recurrence.clocks?.filter(clock => arrayIncludes(clocks, clock) === keep);
    const anchors = recurrence.anchors?.filter(anchor => arrayIncludes(events, anchor as EventTiming) === keep);
    const schedule = { ...member.schedule!, recurrence: { ...recurrence,
      clocks: times?.length ? times : undefined, anchors: anchors?.length ? anchors : undefined,
      ...(recurrence.frequency !== undefined ? { frequency: (times?.length ?? 0) + (anchors?.length ?? 0) } : {}) },
      ...(member.schedule?.explicitEvents ? { explicitEvents: timestamps(keep) } : {}) };
    // "BID" names the original pair, not either part.
    if (recurrence.frequency !== undefined) delete schedule.code;
    return { ...source, schedule };
  };
  const parts = [part(member, false), part(held, true)];
  // Without its own timestamps a part would repeat by clock instead.
  return member.schedule?.explicitEvents?.length ? parts.filter(value => value.schedule!.explicitEvents!.length) : parts;
}

/** A saved row keeps its graph undecoded. Only a hold beside an "or" is worth decoding. */
function memberGraph(member: CanonicalAdministration, bounded = false): CanonicalInstructionGraph | undefined {
  if (member.syntax) return member.syntax.instructionGraph;
  const extensions = (member.provenance?.data as { extension?: FhirExtension[] } | undefined)?.extension;
  const graph = extensions?.find(entry => entry.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL);
  if (bounded) return graph && parseInstructionGraphExtension(extensions);
  if (!graph?.extension?.some(field => field.url === "sourceText" && DISJUNCTION_CUE.test(field.valueString ?? "")) ||
      !graph.extension.some(field => field.url === "action" && field.extension?.some(part =>
        part.url === "predicateLemma" && part.valueString === HOLD_LEMMA ||
        part.url === "semanticClass" && part.valueString === WITHHOLD_CLASS))) return undefined;
  return parseInstructionGraphExtension(extensions);
}

/** A bounded prohibition is an exception at a visit, never a standing
 * predicate on whichever member happened to carry its text. */
export function boundedHold(member: CanonicalAdministration) {
  const graph = memberGraph(member, true);
  if (!graph) return;
  for (const edge of graph.relations ?? []) {
    // "When dizzy" and "only if dizzy" withhold the dose just as "if dizzy" does; "unless" withholds it otherwise.
    if (!edge.condition || edge.fromActionIndex !== undefined || edge.kind !== AdviceRelation.If &&
        edge.kind !== AdviceRelation.When && edge.kind !== AdviceRelation.OnlyIf && edge.kind !== AdviceRelation.Unless) continue;
    const frame = graph.actions[edge.toActionIndex];
    if (!frame || frame.args.length !== 1 || frame.modality ||
        !(frame.predicate.semanticClass === "administration" && frame.polarity === AdvicePolarity.Negate ||
          frame.predicate.semanticClass === WITHHOLD_CLASS && frame.polarity !== AdvicePolarity.Negate)) continue;
    const arg = frame.args[0];
    const days = arg.role === AdviceArgumentRole.Duration && arg.relation === AdviceRelation.For &&
      arg.quantity?.unit === "d" ? arg.quantity.value : undefined;
    if (!(arg.role === AdviceArgumentRole.Object && isNextDoseReference(arg.text)) &&
        !(days && days > 0 && Number.isInteger(days))) continue;
    const condition = conditionPredicate(edge.condition, edge.conditionTiming?.relation ? edge.conditionTiming : undefined);
    if (condition) return { guard: { kind: "not" as const, condition: edge.kind === AdviceRelation.Unless
      ? { kind: "not" as const, condition } : condition }, days };
  }
}

/** Conditions that withhold a dose: "do not take if dizzy" and "unless dizzy"
 * are the same typed fact. A requirement such as "only if dizzy" is not listed,
 * and neither is an "otherwise" dose, which negates the requirement of another branch of its choice. */
export function standingHolds(course: CanonicalCourse): Set<MedicationCondition> {
  const holds = new Set<MedicationCondition>();
  const parts = ({ predicate }: CanonicalAdministration): MedicationCondition[] =>
    predicate?.kind === "all" ? predicate.conditions : predicate ? [predicate] : [];
  for (const { administrations } of course.stages) for (const member of administrations) {
    const group = member.choice?.groupId;
    const branches = group === undefined ? [] : administrations.filter(other => other !== member && other.choice?.groupId === group);
    for (const part of parts(member))
      if (part.kind === "not" && !branches.some(other => parts(other).some(value => equalStructuredValues(value, part.condition)))) holds.add(part);
  }
  return holds;
}

type Choices = NextDueDoseOptions["alternativeChoices"];
/** Rows of a branch the caller did not choose are never given, so they hold nothing. */
export function chosenMembers(stage: CanonicalStage, choices: Choices): CanonicalAdministration[] {
  return stage.administrations.filter(({ choice }) => {
    for (; choice && choices?.[choice.groupId] !== undefined; choice = choice.nested)
      if (choices[choice.groupId] !== choice.branchId) return false;
    return true;
  });
}

/** Holds written in this stage, once each even when several rows repeat them. */
function stageHolds(stage: CanonicalStage, choices: Choices): Array<UncertainHold & { owner: CanonicalAdministration }> {
  const holds: Array<UncertainHold & { owner: CanonicalAdministration }> = [];
  for (const owner of chosenMembers(stage, choices)) {
    const graph = memberGraph(owner);
    if (graph) for (let index = 0; index < graph.actions.length; index++) {
      const hold = uncertainHold(graph, index);
      if (hold && !holds.some(other => equalStructuredValues(other.options, hold.options) &&
          equalStructuredValues(other.condition, hold.condition))) holds.push({ ...hold, owner });
    }
  }
  return holds;
}

interface AppliedHolds {
  course: CanonicalCourse;
  /** Each divided part and the administration it came from. */
  origins: Map<CanonicalAdministration, { administration: CanonicalAdministration; administrationIndex: number }>;
  guards: HoldGuards;
}

/** A dose that follows a divided one waits for every part, so each part completes under its own number. */
function separateCompletions(members: CanonicalAdministration[], origins: AppliedHolds["origins"]): CanonicalAdministration[] {
  if (!members.some(member => member.phasePredecessors?.length)) return members;
  let last = Math.max(0, ...members.map(member => member.sourceMember ?? 0));
  const seen = new Set<number>(), added = new Map<number, number[]>();
  const copy = (member: CanonicalAdministration, change: Partial<CanonicalAdministration>) => {
    const next = { ...member, ...change }, origin = origins.get(member);
    if (origin) origins.set(next, origin);
    return next;
  };
  const numbered = members.map(member => {
    const id = member.sourceMember;
    if (id === undefined || !seen.has(id)) { if (id !== undefined) seen.add(id); return member; }
    added.set(id, [...(added.get(id) ?? []), ++last]);
    return copy(member, { sourceMember: last });
  });
  return added.size ? numbered.map(member => member.phasePredecessors?.some(id => added.has(id))
    ? copy(member, { phasePredecessors: member.phasePredecessors.reduce<number[]>(
        (ids, id) => ids.concat(id, added.get(id) ?? []), []) }) : member) : members;
}

/** Apply the chosen options of every uncertain hold, or nothing when a named dose is missing. */
function applyHolds(course: CanonicalCourse, timeZone: string, config: EventConfig | undefined, choices: Choices,
  choose: (hold: UncertainHold) => readonly HoldTarget[]): AppliedHolds | undefined {
  const origins: AppliedHolds["origins"] = new Map(), guards: HoldGuards = new Map();
  let changed = false;
  const stages = course.stages.map(stage => {
    let members = stage.administrations;
    const chosen = chosenMembers(stage, choices);
    for (const hold of stageHolds(stage, choices)) {
      const named = (target: HoldTarget) => target.clocks.length + target.events.length > 0;
      // Every named dose must exist; otherwise the reference is unresolved, not a hold.
      if (hold.options.some(target => namesSeveralVisits(chosen, target) || named(target) && !chosen.some(member => {
        const recurrence = member.schedule?.recurrence, found = recurrence && selectPositions(recurrence, target, member.delayMinutes);
        return found && found.clocks.length + found.events.length > 0;
      }))) continue;
      let next: CanonicalAdministration[] | undefined = members;
      for (const target of choose(hold)) {
        const result: CanonicalAdministration[] = [];
        for (const member of next!) {
          const source = origins.get(member)?.administration ?? member;
          const parts = arrayIncludes(chosen, source) && (named(target) || source === hold.owner) ? holdMember(member, target, hold.condition, guards, timeZone, config) : [member];
          if (!parts) { next = undefined; break; }
          for (const part of parts) {
            if (part !== member) origins.set(part, { administration: source,
              administrationIndex: stage.administrations.indexOf(source) });
            result.push(part);
          }
        }
        if (!next) break;
        next = result;
      }
      if (next && next !== members) { members = next; changed = true; }
    }
    if (members === stage.administrations) return stage;
    // Dividing one row moves the rows after it; each keeps its supplied position.
    for (const member of members) if (!origins.has(member))
      origins.set(member, { administration: member, administrationIndex: stage.administrations.indexOf(member) });
    return { ...stage, administrations: separateCompletions(members, origins) };
  });
  return changed ? { course: { ...course, stages }, origins, guards } : undefined;
}

/** A held position asks the caller about the stated condition itself. */
export function holdEvaluator(
  guards: HoldGuards, evaluate: NonNullable<NextDueDoseOptions["evaluateCondition"]>, timeZone = "UTC", supplied?: () => void
): NonNullable<NextDueDoseOptions["evaluateCondition"]> {
  return function allowed(condition, at): boolean | undefined {
    const guard = guards.get(condition);
    if (!guard) return evaluate(condition, at);
    if (guard.base && allowed(guard.base, at) !== true) return false;
    if (guard.days.length && !arrayIncludes(guard.days, getLocalWeekday(new Date(at), timeZone))) return true;
    // An unknown answer does not confirm the dose, but the dose may still be needed.
    const held = evaluate(guard.condition, at);
    if (held !== undefined) return !held;
    supplied?.();
    return supplied ? true : undefined;
  };
}

/** Withhold every dose that might be the held one. */
export function withholdUncertainDoses(course: CanonicalCourse, timeZone = "UTC", config?: EventConfig, choices?: Choices): AppliedHolds | undefined {
  return applyHolds(course, timeZone, config, choices, hold => hold.options);
}

/** Each way the order can be followed, one option at a time. */
export function uncertainHoldOutcomes(course: CanonicalCourse, timeZone = "UTC", config?: EventConfig, choices?: Choices): AppliedHolds[] | undefined {
  const holds: UncertainHold[] = [];
  for (const stage of course.stages) holds.push(...stageHolds(stage, choices));
  // Another action can replace the hold, so every dose may still be needed.
  // Separate holds are chosen separately; supply then covers the whole order.
  if (holds.length !== 1 || holds[0].optional) return undefined;
  const outcomes: AppliedHolds[] = [];
  for (let option = 0; option < holds[0].options.length; option++) {
    const applied = applyHolds(course, timeZone, config, choices, hold => [hold.options[option]]);
    if (!applied) return undefined;
    outcomes.push(applied);
  }
  return outcomes;
}
