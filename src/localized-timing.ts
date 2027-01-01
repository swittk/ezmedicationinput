import { CanonicalAdditionalInstructionExpr, CanonicalScheduleExpr, CanonicalSigClause, EventTiming, FhirPeriodUnit } from "./types";
import { appendCycleDays, medicationConditionLexicalFeatures } from "./medication-condition";
import { registeredSubstanceWording } from "./advice";
import { EVENT_TIMING_TOKENS } from "./maps";
import { positionQualifiesClock } from "./hpsg/lexical-classes";
import { localizedTemporalInstruction } from "./instruction-action-locale-adapter";
import { getMedicationInstructionConcept } from "./instruction-concept-terminology";
import {
  getMealTimingGroup,
  isSingleDailyClockAnchor,
  isUnshiftedSingleDailyPosition,
  inferDailyOccurrenceCount,
  timingPreviewDescriptor,
  timingEventHasDirectionalRelation,
  type MealTimingGroup,
  type TimingSummaryOptions
} from "./timing-summary";

export type BedtimeJoinStyle = "adjacent" | "conjunction" | "separate";

export interface LocalizedTimingGrammar {
  readonly whenText: Partial<Record<EventTiming, string>>;
  joinList(parts: string[]): string;
  summarizeMealTimingGroup(group: MealTimingGroup): string;
  formatEventOffset?(eventText: string, schedule: CanonicalScheduleExpr, event?: EventTiming, mealGroup?: MealTimingGroup): string;
  bedtimeJoinStyle?(dailyCount: number | undefined): BedtimeJoinStyle;
}

function uniqueWhenEvents(schedule: CanonicalScheduleExpr | undefined): EventTiming[] {
  const when = schedule?.when ?? [];
  if (!when.length) {
    return [];
  }
  const unique: EventTiming[] = [];
  const seen = new Set<EventTiming>();
  for (const code of when) {
    if (!seen.has(code)) {
      seen.add(code);
      unique.push(code);
    }
  }
  return unique;
}

export function filterLocalizedWhenEvents(
  schedule: CanonicalScheduleExpr | undefined
): EventTiming[] {
  const unique = uniqueWhenEvents(schedule);
  if (!unique.length) return unique;
  const specificAfter = new Set<EventTiming>();
  const specificBefore = new Set<EventTiming>();
  const specificWith = new Set<EventTiming>();

  for (const code of unique) {
    if (
      code === EventTiming["After Breakfast"] ||
      code === EventTiming["After Lunch"] ||
      code === EventTiming["After Dinner"]
    ) {
      specificAfter.add(code);
    }
    if (
      code === EventTiming["Before Breakfast"] ||
      code === EventTiming["Before Lunch"] ||
      code === EventTiming["Before Dinner"]
    ) {
      specificBefore.add(code);
    }
    if (code === EventTiming.Breakfast || code === EventTiming.Lunch || code === EventTiming.Dinner) {
      specificWith.add(code);
    }
  }

  const hasAllAfter =
    specificAfter.has(EventTiming["After Breakfast"]) &&
    specificAfter.has(EventTiming["After Lunch"]) &&
    specificAfter.has(EventTiming["After Dinner"]);
  const hasAllBefore =
    specificBefore.has(EventTiming["Before Breakfast"]) &&
    specificBefore.has(EventTiming["Before Lunch"]) &&
    specificBefore.has(EventTiming["Before Dinner"]);
  const hasAllWith =
    specificWith.has(EventTiming.Breakfast) &&
    specificWith.has(EventTiming.Lunch) &&
    specificWith.has(EventTiming.Dinner);

  const filtered: EventTiming[] = [];
  for (const code of unique) {
    if (code === EventTiming["After Meal"] && hasAllAfter) {
      continue;
    }
    if (code === EventTiming["Before Meal"] && hasAllBefore) {
      continue;
    }
    if (code === EventTiming.Meal && hasAllWith) {
      continue;
    }
    filtered.push(code);
  }
  return filtered;
}

function applyLocalizedEventOffset(
  phrase: string,
  event: EventTiming,
  schedule: CanonicalScheduleExpr | undefined,
  grammar: LocalizedTimingGrammar,
  mealGroup?: MealTimingGroup
): string {
  if (!schedule ||
      (schedule.offset === undefined && schedule.offsetMin === undefined && schedule.offsetMax === undefined) ||
      !grammar.formatEventOffset) return phrase;
  return grammar.formatEventOffset(phrase, schedule, event, mealGroup);
}

function temporalInstructionPosition(instruction: CanonicalAdditionalInstructionExpr): EventTiming | undefined {
  const concept = getMedicationInstructionConcept(instruction.coding!.code!, instruction.coding!.system);
  return concept && EVENT_TIMING_TOKENS[concept.code];
}

function hasImmediateEventQualification(schedule: CanonicalScheduleExpr, event: EventTiming): boolean {
  const effectiveWhen = schedule.when?.length ? schedule.when
    : schedule.timingCode ? timingPreviewDescriptor(schedule.timingCode)?.when : undefined;
  return (effectiveWhen?.indexOf(event) ?? -1) >= 0 && timingEventHasDirectionalRelation(event) &&
    (schedule.offset === 0 && schedule.offsetMin === undefined && schedule.offsetMax === undefined ||
      (schedule.offset === undefined || schedule.offset === 0) && schedule.offsetMin === 0 && schedule.offsetMax === 0);
}

export function collectLocalizedWhenPhrases(
  schedule: CanonicalScheduleExpr | undefined,
  grammar: LocalizedTimingGrammar,
  options?: TimingSummaryOptions,
  inlineQualifiers?: ReadonlyMap<CanonicalAdditionalInstructionExpr, string>
): string[] {
  // The caller has already resolved Timing.code into effective event positions.
  // A complete inline Time owns only the same unshifted typed position.
  let eventSchedule = schedule;
  if (inlineQualifiers?.size && schedule?.when?.length &&
      (schedule.offset === undefined || schedule.offset === 0) &&
      (schedule.offsetMin === undefined && schedule.offsetMax === undefined ||
        schedule.offsetMin === 0 && schedule.offsetMax === 0)) {
    const covered = new Set<EventTiming>();
    for (const instruction of inlineQualifiers.keys()) {
      const position = temporalInstructionPosition(instruction);
      if (position && !hasImmediateEventQualification(schedule, position)) covered.add(position);
    }
    if (covered.size) eventSchedule = { ...schedule, when: schedule.when.filter(event => !covered.has(event)) };
  }
  const filtered = filterLocalizedWhenEvents(eventSchedule);
  if (!filtered.length) {
    return filtered;
  }

  const mealGroup = getMealTimingGroup(filtered, options);
  if (!mealGroup) {
    const phrases: string[] = [];
    for (const code of filtered) {
      const text = grammar.whenText[code];
      if (text) {
        phrases.push(applyLocalizedEventOffset(text, code, schedule, grammar));
      }
    }
    return phrases;
  }

  const groupedCodes = new Set<EventTiming>(mealGroup.codes);
  const phrases: string[] = [];
  let insertedGroup = false;
  for (const code of filtered) {
    if (groupedCodes.has(code)) {
      if (!insertedGroup) {
        phrases.push(applyLocalizedEventOffset(grammar.summarizeMealTimingGroup(mealGroup), code, schedule, grammar, mealGroup));
        insertedGroup = true;
      }
      continue;
    }
    const text = grammar.whenText[code];
    if (text) {
      phrases.push(applyLocalizedEventOffset(text, code, schedule, grammar));
    }
  }
  return phrases;
}

function inferExplicitDailyFrequency(schedule: CanonicalScheduleExpr | undefined): number | undefined {
  if (!schedule) {
    return undefined;
  }
  if (
    schedule.frequency !== undefined &&
    schedule.frequencyMax === undefined &&
    schedule.periodUnit === FhirPeriodUnit.Day &&
    (schedule.period === undefined || schedule.period === 1) &&
    schedule.periodMax === undefined
  ) {
    return schedule.frequency;
  }

  switch (schedule.timingCode?.toUpperCase()) {
    case "QD":
      return 1;
    case "BID":
      return 2;
    case "TID":
      return 3;
    case "QID":
      return 4;
    default:
      return undefined;
  }
}

function isBedtimeOnlyWhen(
  schedule: CanonicalScheduleExpr | undefined
): boolean {
  const filtered = filterLocalizedWhenEvents(schedule);
  return filtered.length === 1 && filtered[0] === EventTiming["Before Sleep"];
}

function soleClock(schedule: CanonicalScheduleExpr): boolean {
  return isUnshiftedSingleDailyPosition(schedule) ||
    schedule.frequency === undefined && schedule.frequencyMax === undefined && schedule.periodMax === undefined &&
    schedule.offset === undefined && schedule.offsetMin === undefined && schedule.offsetMax === undefined &&
    inferExplicitDailyFrequency(schedule) === 1;
}

/** A standalone bedtime instruction is advice when the explicit clocks
 * cannot accept it. An actual scheduled Event keeps its own position. */
function separateClockAdvice(schedule: CanonicalScheduleExpr, instruction: CanonicalAdditionalInstructionExpr): boolean {
  const clocks = schedule.timeOfDay;
  if (!clocks?.length || schedule.when?.length || schedule.timingCode ||
      temporalInstructionPosition(instruction) !== EventTiming["Before Sleep"]) return false;
  return clocks.length !== 1 || !soleClock(schedule) ||
    !positionQualifiesClock(EventTiming["Before Sleep"], clocks[0]) &&
    !isSingleDailyClockAnchor(EventTiming["Before Sleep"], clocks[0]);
}

/** Keep materials separate from events so a liquid is never coordinated with a clock. */
export function administrationAdvice(clause: CanonicalSigClause, hasAdministration: boolean, locale: string) {
  const schedule = clause.schedule ?? clause.provisionalSchedule ?? {};
  let materials: Map<CanonicalAdditionalInstructionExpr, string> | undefined;
  let inline: Map<CanonicalAdditionalInstructionExpr, string> | undefined;
  let independent: Map<CanonicalAdditionalInstructionExpr, string> | undefined;
  for (const instruction of clause.additionalInstructions ?? []) {
    // A governed liquid belongs to the same administration, including
    // after projection to wire where the lexical frame is no longer present.
    if (hasAdministration && !instruction.coding && !instruction.i18n &&
        clause.method?.text?.toLowerCase() === "take") {
      const material = /^take with (\d+(?:\.\d+)?\s*[^\d\s]+\s+.+)$/iu.exec(instruction.text ?? "")?.[1];
      const thai = material && /^th(?:-|$)/iu.test(locale) && registeredSubstanceWording(material, locale);
      const phrase = thai ? "พร้อม" + thai : material && /^en(?:-|$)/iu.test(locale) ? "with " + material : undefined;
      if (phrase) {
        (materials ??= new Map()).set(instruction, phrase);
        continue;
      }
    }
    const temporal = localizedTemporalInstruction(instruction, locale);
    if (!temporal) continue;
    if (temporal.placement === "independent" || separateClockAdvice(schedule, instruction))
      (independent ??= new Map()).set(instruction, temporal.text);
    else if (hasAdministration) (inline ??= new Map()).set(instruction, temporal.text);
  }
  return { inline, independent, materials };
}

/** Only an inline qualifier and one explicit clock describe the same selected
 * position. Independent event phrases remain in the caller's existing list. */
export function appendLocalizedClockAndQualifiers(
  events: string[], qualifiers: ReadonlyMap<CanonicalAdditionalInstructionExpr, string> | undefined,
  timingText: string | undefined, clock: string | undefined, schedule: CanonicalScheduleExpr,
  independent?: ReadonlyMap<CanonicalAdditionalInstructionExpr, string>
): void {
  // One supplied clock can be only one part of a multi-dose day. Join
  // only an unshifted qualifier for the sole daily position.
  const bareBedtime = schedule.timingTextIsLiteral && schedule.timingCode === EventTiming["Before Sleep"] &&
    timingText === schedule.timingCode;
  // A separately worded instruction can still carry the typed anchor of
  // one daily clock. Join only the two schedule labels, leaving its full
  // instruction in the independent advice shared by both language packs.
  const separate = !qualifiers?.size && independent?.size === 1 && events.length === 1 &&
    schedule.when?.length === 1 && !timingText;
  // An unshifted meal or bedtime on a single daily clock describes that
  // dose. Only join the bare anchor, never an independent instruction.
  if (clock && schedule.timeOfDay?.length === 1 && schedule.when?.length === 1 &&
      events.length === 1 && !timingText && !qualifiers?.size &&
      isUnshiftedSingleDailyPosition(schedule) && isSingleDailyClockAnchor(schedule.when[0], schedule.timeOfDay[0])) {
    events[0] += " " + clock;
    return;
  }
  const candidate = separate ? independent : !events.length ? qualifiers : undefined;
  if (clock && schedule.timeOfDay?.length === 1 && (!timingText || bareBedtime) && candidate?.size === 1 && soleClock(schedule)) {
    const [instruction, phrase] = candidate.entries().next().value!;
    const position = temporalInstructionPosition(instruction);
    const when = schedule.when?.length ? schedule.when : schedule.timingCode && !bareBedtime
      ? timingPreviewDescriptor(schedule.timingCode)?.when : undefined;
    const anchor = when?.length === 1 ? when[0] : bareBedtime && !when?.length ? EventTiming["Before Sleep"] : undefined;
    if (position && (!separate || position === anchor) && (!bareBedtime || position === EventTiming["Before Sleep"]) &&
        (positionQualifiesClock(position, schedule.timeOfDay[0], anchor) ||
         !when?.length && position === EventTiming["Before Sleep"] && isSingleDailyClockAnchor(position, schedule.timeOfDay[0]))) {
      if (separate) events[0] += " " + clock;
      else events.push(phrase + " " + clock);
      return;
    }
  }
  // "initially" qualifies the whole timing, so it follows the events it names.
  let closing: string | undefined;
  if (qualifiers) for (const [instruction, phrase] of qualifiers) {
    const position = temporalInstructionPosition(instruction);
    // The qualified event already states this bare inline position.
    if (getMedicationInstructionConcept(instruction.coding?.code ?? "", instruction.coding?.system)?.adverbial)
      closing = closing ? `${closing} ${phrase}` : phrase;
    else if (!position || !hasImmediateEventQualification(schedule, position)) events.push(phrase);
  }
  if (timingText) events.push(timingText);
  if (clock) events.push(clock);
  if (closing) {
    const last = events.pop();
    events.push(last ? `${last} ${closing}` : closing);
  }
}

export function combineLocalizedFrequencyAndEvents(
  schedule: CanonicalScheduleExpr | undefined,
  frequency: string | undefined,
  events: string[],
  grammar: LocalizedTimingGrammar,
  options?: TimingSummaryOptions
): { frequency?: string; event?: string } {
  if (!frequency) {
    if (!events.length) {
      return {};
    }
    return { event: grammar.joinList(events) };
  }
  if (!events.length) {
    return { frequency };
  }

  if (events.length === 1 && isBedtimeOnlyWhen(schedule)) {
    const dailyCount =
      inferExplicitDailyFrequency(schedule) ??
      inferDailyOccurrenceCount(schedule ?? {}, options);
    const style = grammar.bedtimeJoinStyle?.(dailyCount) ?? "separate";
    if (style === "adjacent") {
      return { frequency: `${frequency} ${events[0]}` };
    }
    if (style === "conjunction") {
      return { frequency: grammar.joinList([frequency, events[0]]) };
    }
  }

  return { frequency, event: grammar.joinList(events) };
}

/** Retain the calendar expansion as the authority. A cycle summary is safe
 * only if every event, including the last one, agrees with its source. */
export function calendarCycleSummary(events: NonNullable<CanonicalScheduleExpr["calendarEvents"]>) {
  const source = events[0]?.sourceText;
  if (!source || events.length < 2 || !source.includes("cycle")) return;
  const lexicon = medicationConditionLexicalFeatures("en").calendar.cycle;
  const match = new RegExp("^(?:" + lexicon.frame + ")", "iu").exec(source);
  if (!match?.[3]) return;
  const tail = source.slice(match[0].length), lead = lexicon.startLead.exec(tail);
  if (!lead) return;
  const anchor = tail.slice(lead[0].length, lead[0].length + 10);
  const rest = tail.slice(lead[0].length + 10), repeat = lexicon.repeatCount.exec(rest);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(anchor) || repeat?.[0] !== rest) return;
  const days: number[] = [], period = Number(match[3]), count = Number(repeat[1]);
  if (appendCycleDays(days, match[2], lexicon.dayPart && new RegExp(lexicon.dayPart, "giu")) ||
      !days.length || days.length * count !== events.length || days[0] < 1 || days[days.length - 1] > period ||
      days.some((day, i) => day !== days[0] + i)) return;
  const start = Date.parse(anchor);
  if (!events.every((event, i) => !event.fhirDateTime && event.sourceText === source &&
      Date.parse(event.isoDate) === start + (Math.floor(i / days.length) * period + days[i % days.length] - 1) * 86400000)) return;
  return { range: days.length === 1 ? String(days[0]) : days[0] + "-" + days[days.length - 1], period, count, anchor };
}
