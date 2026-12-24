import sourceWords from "../../locale-realization.json";
const onTreatmentDays = (first: number, last: number) => first === last ? `on day ${first}` : `on days ${first}–${last}`;
/** English course wording. Clinical scope and date arithmetic are supplied
 * by the canonical formatter; this module owns words and English inflection. */
import { RouteCode } from "../../types";
import { DEFAULT_ROUTE_SYNONYMS, ROUTE_TEXT } from "../../maps";
import type { CourseLanguage } from "../../localization";
import { joinLocalizedList } from "../../utils/text";

export const ENGLISH_DAY_NAMES: Record<string, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const UNITS: Readonly<Record<string, readonly [string, string]>> = {
  s: ["second", "seconds"],
  min: ["minute", "minutes"],
  h: ["hour", "hours"],
  d: ["day", "days"],
  wk: ["week", "weeks"],
  mo: ["month", "months"],
  a: ["year", "years"],
};
const MEASUREMENT_NAMES: Readonly<Record<string, string>> = {
  bp: "BP", sbp: "SBP", dbp: "DBP", hr: "HR", spo2: "SpO2",
  pulse: "pulse", ชีพจร: "pulse", temperature: "temperature",
};
export const ENGLISH_COURSE: CourseLanguage = {
  cycleScheduleWarning: reason => `Unresolved schedule: cycle day offsets cannot execute (${reason}); confirm or correct the cycle while retaining the prescribed dose.`,
  conditionFindingName: (fallback, translations, label) => translations?.en ?? label?.toLowerCase() ?? fallback,
  negateConditionFinding(name, words) {
    // Inheriting a different finding renderer or prefix leaves that wording
    // with its provider. Only the stock finite predicate takes do-support.
    if (words.conditionFindingName !== ENGLISH_COURSE.conditionFindingName ||
        words.notPrefix !== ENGLISH_COURSE.notPrefix) return undefined;
    const lead = "you have ";
    return name.startsWith(lead) ? "you do not have " + name.slice(lead.length) : undefined;
  },
  cycleDayOneDefinition: event => `Count ${event} as day 1`,
  namedCycleTiming: (cycle, days, startDay, maximum) => {
    const clauses: string[] = [];
    if (startDay !== undefined) clauses.push(`Starting on day ${startDay} of the ${cycle}`);
    if (days) clauses.push(`On ${/[-,]/u.test(days) ? "days" : "day"} ${days} of the ${cycle}`);
    if (maximum !== undefined) clauses.push(`For no more than ${maximum} ${maximum === 1 ? "day" : "days"} per ${cycle}`);
    return clauses.join("; ");
  },
  unresolvedCycleTiming: (days, periodDays, cycles, anchor) => {
    const details = [
      ...(days ? ["cycle days " + days] : []),
      ...(periodDays !== undefined ? [periodDays + "-day cycle"] : []),
      ...(cycles !== undefined ? [cycles + " cycles"] : []),
      ...(anchor ? ["cycle anchor " + anchor] : [])
    ];
    return "Unresolved cycle timing" + (details.length ? " (" + details.join("; ") + ")" : "");
  },
  notPrefix: "not ",
  allSeparator: " and ",
  anySeparator: " or ",
  onlyIf: "only if",
  otherwise: "otherwise",
  alternativeIntroducers:["else"],
  unless: "unless",
  exceptDates: "except",
  exceptWeekdays: "except ",
  choicePrefix: "Choose one: ",
  allowanceScope:{one:"One administration schedule:",pooled:"Shared administration allowance:",total:"for",maximum:"up to",unit:"dose",units:"doses"},
  choiceIntroducers:["either"],
  stageSeparator: " then ",
  sequentialPhase(text, style, generatedPrimary) {
    if (style === "short" || this.stageSeparator !== " then ") return this.stageSeparator + text;
    return generatedPrimary
      ? " Then " + text.charAt(0).toLowerCase() + text.slice(1)
      : " Then: " + text;
  },
  doseLabel: "Dose: ",
  applicationSites: (count) => "across " + count + " sites",
  sharedSelectionFor: "Use the same selection for",
  amountRoleNames: { ordered: "Ordered", calculated: "Calculated" },
  amountRoleLabel: (kind, role, sourceRole) => {
    const label = kind === "dose" ? "dose" : kind === "rate" ? "rate" : "rate range";
    return role ? (role === "ordered" ? "Ordered " : "Calculated ") + label + ": "
      : label[0].toUpperCase() + label.slice(1) + " (" + sourceRole + "): ";
  },
  occurrenceRuntimePrefix: "over",
  rateLabel: "Rate: ",
  rateRangeLabel: "Rate range: ",
  carrierVolumeLabel: "Carrier volume: ",
  unspecified: "unspecified",
  withAuthoredDirections: (current, source) => (current.startsWith("Current: ") ? current : "Current: " + current) + "; original directions: " + source,
  treatmentStart: "treatment start",
  cycleStart: "each cycle start",
  incompleteInterpretation: "INCOMPLETE medication interpretation — safety restrictions require review",
  retainedStructure: "Structured FHIR data is retained",
  maxAdministrationLabel: "maximum per administration: ",
  maxLifetimeLabel: "maximum lifetime: ",
  maxPeriodLabel: "maximum: ",
  occurrenceCap: cap => {
    const u=UNITS[cap.periodUnit];
    const unit=u?.[cap.period===1?0:1]??cap.periodUnit;
    return `maximum ${cap.max} doses per ${cap.period===1?unit:cap.period+" "+unit}`;
  },
  limitPeriod: (value, period, style) =>
    style === "short" ? value + " / " + period : value + " per " + period,
  maxDosageLabel: "maximum per dosage: ",
  courseLimitsLabel: "Across this course: ",
  stageLimitsLabel: "Within this stage: ",
  ifLimitExceeded: (action) => "If the limit is exceeded: " + action,
  eventWindow: (start, end) => `between ${start.replace(/^(?:with |at |in the )/u, "")} and ${end.replace(/^(?:with |at |in the )/u, "")}`,
  weekdayName: (day) => ENGLISH_DAY_NAMES[day] ?? day,
  measurementName: (name) => MEASUREMENT_NAMES[name] ?? name,
  lookupMeasurementName: (name) => MEASUREMENT_NAMES[name],
  joinList: (items) => joinLocalizedList(items,"and"),
  timeUnit: (unit, value) => UNITS[unit]?.[value === 1 ? 0 : 1],
  expression: (kind, detail) => `unevaluated ${kind} expression${detail ? ": " + detail : ""}`,
  upTo: (value) => "up to " + value,
  administrations: (frequency, period) => `${frequency} ${frequency === "1" ? "administration" : "administrations"}${period ? " per " + period : ""}`,
  dosingPeriod: (period) => `Dosing period: ${period}`,
  periodContext: (period) => ` (each period lasts ${period})`,
  startsWithinPeriod: (offset, context) => `Dosing starts ${offset} after the period begins${context}`,
  endsWithinPeriod: (offset, context) => `No doses during the final ${offset} of each period${context}`,
  treatmentDayStart: "the start of the first treatment day",
  afterPreviousPhase: "After the previous phase",
  nextDayAfterPreviousPhase: "the day after the previous phase",
  previousPhaseEnd: "the end of the previous phase",
  afterTreatmentStart: (offset) => `${offset} after treatment start`,
  relativeEvent: (offset, event, before) => `${offset} ${before ? "before" : "after"} ${event ?? "the event"}`,
  relativeTimeLimit: (point, comparator) => ({
    "<": "earlier than ", "<=": "no later than ", ">": "later than ", ">=": "no earlier than "
  }[comparator]) + point,
  eventCourseBoundary: (event, start) => (start ? "starting on " : "until ") + event,
  calendarWindow: (start, end) =>
    start && end ? `From ${start} until ${end}` : start ? `From ${start} onward` : end ? `Until ${end}` : "",
  calendarEvents: (events) => "Scheduled events: " + events.join(", "),
  dividedParts:count=>"in "+count+(count===1?" divided dose":" divided doses"),
  unresolvedDividedParts:c=>"in "+c.first+(c.kind==="choice"?" or ":"-")+c.second+" divided doses",
  reviewTiming: (source, boundary) => boundary === "end"
    ? "End timing requires review" + (source ? ": " + source : "")
    : (source ? sourceWords.cadenceReviewLead.en + " " + source : "Stage timing requires review"),
  dayRange: (first, last) => first === last ? `Day ${first}` : `Days ${first}–${last}`,
  fromDay: (first) => `From day ${first} onward`,
  throughDay: (last, inline) => `${inline ? "through" : "Through"} day ${last}`,
  onTreatmentDays,
  noDoseDays: (first, last) => `No doses ${onTreatmentDays(first, last)}.`,
  noDoseWindow: (start, end) => `No doses from ${start} until ${end}.`,
  unresolvedPhaseCount: "Phase repetition count is unspecified",
  phaseCount: (count) => `Perform this phase ${count} ${count === 1 ? "time" : "times"}`,
  repeatCount: (count) => `for ${count} ${count === 1 ? "cycle" : "cycles"}`,
  repeatCycle: (interval, exact, count, pause) => {
    if (count === 1) return exact ? `Perform this schedule for 1 cycle total (cycle interval: ${interval}).`
      : `1 cycle total; repeat-cycle interval: ${interval}.`;
    const iterations = count === undefined ? "" : ` for ${count} cycles total, including the first cycle`;
    return exact
      ? pause ? `Then stop for ${pause}. Repeat this schedule every ${interval}${iterations}.`
        : `Repeat this schedule every ${interval}${iterations} (offsets are measured from each cycle start).`
      : `Repeat-cycle interval: ${interval}${iterations}.`;
  },
};

/** Native clause timing wording; shared formatting supplies resolved clock shifts. */
export const ENGLISH_CLAUSE_TIMING = {
  repeatInterval: (count: number, period: string, compact: string, style: "short" | "long") =>
    style === "short" ? count + "x/" + compact : (count === 1 ? "" : count + " times ") + "every " + period,
  sharedAdministration: (body: string, total?: string) => `Schedule sharing its limits${total ? " and a total of " + total : ""}: ${body}`,
  clockWindow: (start: string, end: string, inclusive: boolean) =>
    `only between ${start} and ${end}${inclusive ? "" : " (end excluded)"}`,
  unmeasuredClockWindow: (start: string, end: string) => `from ${start} to ${end}`,
  offset: (minutes: number) => Math.abs(minutes) + (minutes < 0 ? " minutes earlier each time" : " minutes later each time"),
  dayShift: (days: number) => days === 1 ? "the following day" : days === -1 ? "the previous day"
    : Math.abs(days) + (days < 0 ? " days earlier" : " days later")
};

// These abbreviations are also ordinary English positional words. Only an
// exact label licenses their route meaning; a longer phrase retains its text.
const EXACT_ONLY_ROUTE_ABBREVIATIONS = new Set(["in", "top"]);

function qualifiedRouteHeadCode(normalized: string): RouteCode | undefined {
  // Match the route head of a qualified label; anatomical modifiers cannot
  // replace it with another route. Longest registered heads retain specificity.
  const qualifier = normalized.search(/[,;:(]/u);
  const routeHead = qualifier < 0 ? normalized : normalized.slice(0, qualifier).trim();
  for (let end = qualifier < 0 ? routeHead.lastIndexOf(" ") : routeHead.length;
       end > 0; end = routeHead.lastIndexOf(" ", end - 1)) {
    const head = routeHead.slice(0, end);
    if (EXACT_ONLY_ROUTE_ABBREVIATIONS.has(head)) continue;
    const code = DEFAULT_ROUTE_SYNONYMS[head]?.code;
    if (code) return code;
  }
  return undefined;
}

export interface RetainedRouteDisplay {
  text: string;
  kind: "technique" | "qualified" | "authored";
}

type RouteDisplayMatch = { code?: RouteCode } & (RetainedRouteDisplay | { kind?: undefined });

/** Classify a display label once for both route grammar and authored wording. */
export function matchRouteDisplay(
  text: string | undefined, suppliedCode: RouteCode | undefined, includeOtic: boolean,
  codingDisplay?: string, abbreviation?: string
): RouteDisplayMatch | undefined {
  const label = (codingDisplay ?? text)?.trim().replace(/\s+/gu, " ");
  if (!label) return undefined;
  const normalized = label.toLowerCase();
  const registered = DEFAULT_ROUTE_SYNONYMS[normalized];
  const head = normalized.startsWith("via ") ? normalized.slice(4) : normalized;
  const direct = (head === normalized ? registered : DEFAULT_ROUTE_SYNONYMS[head])?.code;
  // Omit an inferred otic route from Thai grammar while retaining its label.
  // An excluded exact match can still expose a registered qualified head.
  const admitted = !includeOtic && direct === RouteCode["Otic route"] ? undefined : direct;
  const selected = admitted ?? qualifiedRouteHeadCode(head);
  if (codingDisplay !== undefined && suppliedCode) {
    // A registered technique can already start with the actual short
    // route marker. A spelled-out route does not supply that abbreviation.
    const ownsMarker = selected === suppliedCode && abbreviation !== undefined &&
      head.split(/[\s,;:(]/u, 1)[0] === abbreviation.toLowerCase();
    return { code: suppliedCode, text: label, kind: ownsMarker ? "technique" : "qualified" };
  }
  const code = !includeOtic && selected === RouteCode["Otic route"] ? undefined : selected;
  if (registered) return registered.text === ROUTE_TEXT[registered.code]
    ? { code } : { code, text: label, kind: "technique" };
  const recognized = direct ?? selected;
  const identity = suppliedCode ?? recognized;
  if (identity && normalized === ROUTE_TEXT[identity]?.toLowerCase()) return { code };
  return { code, text: label, kind: identity && recognized === identity ? "qualified" : "authored" };
}
