import {localizedConfig} from "./localization";
import { CanonicalScheduleExpr, EventTiming, FhirPeriodUnit } from "./types";
import {
  getMealTimingGroup,
  singleDailyEventClock,
  inferDailyOccurrenceCount,
  type MealTimingGroup,
  type TimingSummaryOptions
} from "./timing-summary";

export type BedtimeJoinStyle = "adjacent" | "conjunction" | "separate";

export interface LocalizedTimingGrammar {
  /** A selected original noun (potentially bilingual) can name an anchor that
   * the stock wording no longer identifies in the active vocabulary. */
  namedEvent?(noun:string,relation:"before"|"after"|"with"|undefined):string;
  readonly whenText: Partial<Record<EventTiming, string>>;
  joinList(parts: string[]): string;
  summarizeMealTimingGroup(group: MealTimingGroup): string;
  formatEventOffset?(eventText: string, schedule: CanonicalScheduleExpr, event?: EventTiming, mealGroup?: MealTimingGroup,noun?:string): string;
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
  mealGroup?: MealTimingGroup,noun?:string
): string {
  if (!schedule ||
      (schedule.offset === undefined && schedule.offsetMin === undefined && schedule.offsetMax === undefined) ||
      !grammar.formatEventOffset) return phrase;
  return grammar.formatEventOffset(phrase, schedule, event, mealGroup,noun);
}

export function collectLocalizedWhenPhrases(
  schedule: CanonicalScheduleExpr | undefined,
  grammar: LocalizedTimingGrammar,
  options?: TimingSummaryOptions
): string[] {
  const filtered = filterLocalizedWhenEvents(schedule);
  if (!filtered.length) {
    return [];
  }

  const selected=schedule?.eventNouns;
  const locale=options?.i18n?.locale??options?.locale;
  // A named external event cannot be combined into generic "before meals".
  const mealGroup = selected?.length ? undefined : getMealTimingGroup(filtered, options);
  if (!mealGroup) {
    const phrases: string[] = [];
    for (const code of filtered) {
      const n=selected?.find(n=>n.when===code);
      const noun=n&&(localizedConfig(n.noun.i18n,locale)??n.noun.text);
      const text = n&&noun&&grammar.namedEvent ? grammar.namedEvent(noun,n.relation) : grammar.whenText[code];
      if (text) {
        phrases.push(applyLocalizedEventOffset(text, code, schedule, grammar,undefined,noun));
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

function clockQualifiesEvent(schedule: CanonicalScheduleExpr, event: EventTiming): boolean {
  return schedule.timeOfDay?.length === 1 && (schedule.clockQualifier ? schedule.clockQualifier === event :
    singleDailyEventClock(schedule, event, schedule.timeOfDay));
}

/** A named position on the actual schedule remains a scheduled event.
 * Bedtime attached only as advice must not add another administration. */
export function separateClockAdvice(schedule: CanonicalScheduleExpr, event: EventTiming | undefined): boolean {
  return event === EventTiming["Before Sleep"] && !!schedule.timeOfDay?.length &&
    !schedule.when?.length && !schedule.timingCode && !clockQualifiesEvent(schedule, event);
}

/** Keep a qualified clock in the same phrase as its event. Independent
 * clock and event positions use the locale's ordinary list grammar. */
export function addLocalizedClock(
  schedule: CanonicalScheduleExpr, parts: string[], clock: string, grammar: LocalizedTimingGrammar,
  instructionEvent?: EventTiming
): void {
  const code = schedule.when?.length === 1 ? schedule.when[0]
    : !schedule.when?.length && instructionEvent === EventTiming["Before Sleep"] ? instructionEvent : undefined;
  if (code && parts.length && parts[0] === grammar.whenText[code] && clockQualifiesEvent(schedule, code))
    parts[0] += " " + clock;
  else parts.push(clock);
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
