import { composeLocalizedRecords, localizedValue } from "./localization";
import { ENGLISH_COURSE, ENGLISH_DAY_NAMES } from "./locales/course/en";
import { THAI_COURSE, THAI_DAY_NAMES } from "./locales/course/th";
import { joinLocalizedTokens } from "./locale-realization";
import lexicalClasses from "./hpsg/lexical-classes.json";

const WEEKDAY_ARGUMENTS = new Map<string, { day: string; labels: Record<string, string> }>();
const RECURRING_ENGLISH_WEEKDAYS = new Set<string>();
export function isRecurringWeekdayForm(surface: string): boolean {
  return RECURRING_ENGLISH_WEEKDAYS.has(surface);
}
for (const entry of lexicalClasses.calendarWeekdayLexemes) {
  const weekday = { day: entry.day, labels: { en: ENGLISH_DAY_NAMES[entry.day], th: THAI_DAY_NAMES[entry.day] } };
  for (const form of entry.en) WEEKDAY_ARGUMENTS.set(form, weekday);
  for (const form of entry.recurringEn) RECURRING_ENGLISH_WEEKDAYS.add(form);
  // Contextual short Thai aliases remain the calendar parser's responsibility.
  for (const form of entry.th) {
    WEEKDAY_ARGUMENTS.set(form, weekday);
    WEEKDAY_ARGUMENTS.set(lexicalClasses.calendarWeekdayPrefix + form, weekday);
  }
}

/** The calendar grammar has selected a complete, conjunctive weekday
 * nominal. Retain the authored order and the locale's own list grammar. */
export function weekdayListLabels(days: readonly string[]): Record<string, string> {
  const en: string[] = [], th: string[] = [];
  for (const day of days) {
    en.push(ENGLISH_COURSE.weekdayName(day));
    th.push(THAI_COURSE.weekdayName(day));
  }
  return { en: ENGLISH_COURSE.joinList(en), th: THAI_COURSE.joinList(th) };
}

/** Wording for already selected weekday alternatives. Never render a
 * disjunction by reparsing its source or by joining it as a list of days. */
export function weekdayChoiceLabels(groups: readonly (readonly string[])[], connectors?: readonly string[]) {
  if (groups.length < 2) return;
  const words: Record<string, Record<string, string>> = lexicalClasses.actionCoordinationConnectorI18n;
  const records: Record<string, string>[] = [];
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (!group.length || group.some(day => !Object.prototype.hasOwnProperty.call(ENGLISH_DAY_NAMES, day))) return;
    if (i) {
      const marker = connectors?.[i - 1] ?? "or";
      records.push({ en: marker, ...words[marker] });
    }
    records.push(weekdayListLabels(group));
  }
  return composeLocalizedRecords(records, (words, locale) => joinLocalizedTokens(locale, words));
}

/** Realize an already selected weekday Time through the existing locale labels. */
export function localizedWeekdayArgument(
  value: string, locale: string | undefined, weekdayName?: (day: string) => string
): string | undefined {
  const weekday = WEEKDAY_ARGUMENTS.get(value.trim().toLowerCase());
  if (!weekday) return undefined;
  return weekdayName?.(weekday.day) ?? localizedValue(weekday.labels, locale) ?? localizedValue(weekday.labels, "en");
}

export function hasRegisteredWeekdayForm(value: string): boolean {
  return WEEKDAY_ARGUMENTS.has(value);
}
