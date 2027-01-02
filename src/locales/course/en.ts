/** English course wording. Clinical scope and date arithmetic are supplied
 * by the canonical formatter; this module owns words and English inflection. */
import { RouteCode } from "../../types";
import { DEFAULT_ROUTE_SYNONYMS, ROUTE_TEXT } from "../../maps";
import type { CourseLanguage } from "../../localization";
import { isConditionState } from "../../condition-predicate";
import { elapsedTimeText, joinLocalizedList } from "../../utils/text";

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
// Only stock singular periods lose the numeral. Preserve qualified and custom periods.
const SINGLE_PERIODS = new Map<string, string>();
for (const code of Object.keys(UNITS)) SINGLE_PERIODS.set("1 " + UNITS[code][0], UNITS[code][0]);
const MEASUREMENT_NAMES: Readonly<Record<string, string>> = {
  bp: "BP", sbp: "SBP", dbp: "DBP", hr: "HR", spo2: "SpO2",
  pulse: "pulse", ชีพจร: "pulse", temperature: "temperature",
  ความดัน: "blood pressure", ความดันโลหิต: "blood pressure", bg: "BG",
};
// Finding labels are noun phrases. Supply the missing subject and verb only
// for stock findings, never for an observation key or a caller's sentence.
const COUNTABLE_FINDINGS = new Set(["fever", "headache", "migraine", "sore throat", "cramp", "spasm",
  "cough", "dry cough", "runny nose", "rash", "burning sensation", "red eye", "mouth ulcer", "panic attack",
  "seizure", "tremor", "depressed mood"]);

const FINDING_CLAUSES = new Map([
  ["dizziness", "you feel dizzy"], ["hoarse", "you are hoarse"], ["sleepiness", "you feel sleepy"],
  ["weight decreased", "you have lost weight"], ["sleep", "you have trouble sleeping"],
  ["itching", "you feel itchy"], ["lesion itching", "you have itching at the lesion"],
  ["wound itching", "you have itching at the wound"], ["scalp itching", "you have an itchy scalp"],
  ["eye itching", "you have itchy eyes"], ["wheeze", "you are wheezing"], ["sneezing", "you are sneezing"],
  ["blurring of visual image", "you have blurred vision"], ["diplopia", "you have double vision"],
  ["photophobia", "you are sensitive to light"], ["epiphora", "you have watery eyes"],
  ["blood in urine", "you have blood in your urine"], ["retention of urine", "you have urinary retention"],
  ["bleeding from vagina", "you have vaginal bleeding"], ["loss of appetite", "you have lost your appetite"],
  ["chill", "you have chills"], ["dysphagia", "you have difficulty swallowing"],
]);

export const ENGLISH_COURSE: CourseLanguage = {
  cycleScheduleWarning: reason => `Unresolved schedule: cycle day offsets cannot execute (${reason}); confirm or correct the cycle while retaining the prescribed dose.`,
  dailyPositionConflict: kind => ({
    clocks: "Unresolved schedule (frequency-clock-count-conflict). More distinct clocks than prescribed daily doses. Confirm the times or daily count before execution.",
    mixed: "Unresolved schedule (frequency-clock-count-conflict). More independent clocks and events than prescribed daily doses. Confirm the times and events before execution.",
    events: "Unresolved schedule (frequency-clock-count-conflict). More distinct daily events than prescribed doses. Confirm the events or daily count before execution.",
  })[kind],
  conditionClause(administration, lead, body) {
    const text = lead === "only if" ? administration.replace(/ once only$/u, " once") : administration;
    return (text ? text + " " : "") + lead + " " + body;
  },
  conditionFindingName(fallback, translations, label) {
    const supplied = translations?.en;
    if (supplied && /^(?:you|the patient|patient)\s/iu.test(supplied)) return supplied;
    const name = (supplied === "painful" ? label : supplied || label)?.toLowerCase();
    if (!name) return fallback;
    return FINDING_CLAUSES.get(name) ?? "you have " + (COUNTABLE_FINDINGS.has(name) ? "a " : "") + name;
  },
  negateConditionFinding(name, words) {
    // Inheriting a different finding renderer or prefix leaves that wording
    // with its provider. Only the stock finite predicate takes do-support.
    if (words.conditionFindingName !== ENGLISH_COURSE.conditionFindingName ||
        words.notPrefix !== ENGLISH_COURSE.notPrefix) return undefined;
    if (name === "fasting") return "not fasting";
    if (name === "not eating") return "you are eating";
    if (name === "unable to eat") return "you can eat";
    if (name === "still awake") return "you are no longer awake";
    if (name === "symptoms") return "you have no symptoms";
    if (name === "skin irritation occurs") return "skin irritation does not occur";
    const perfect = /^(you have|the patient has|patient has) (lost|been|had) (.+)$/iu.exec(name);
    if (perfect) return perfect[1] + " not " + perfect[2] + " " + perfect[3];
    if (name === "awake") return "the patient is not awake";
    // A registered state or a stated patient is known to be one clause; other findings are negated as a whole.
    const copula = isConditionState(name) ? /^(.+?) (are|is) (.+)$/iu.exec(name) : /^(you|the patient|patient) (are|is) (?!not )(.+)$/iu.exec(name);
    if (copula) return copula[1] + " " + copula[2] + " not " + copula[3];
    const finite = /^(you|the patient|patient) (have|has|feel|feels|get|gets) (.+)$/iu.exec(name);
    if (!finite) return undefined;
    const verb = finite[2].toLowerCase();
    return finite[1] + (finite[1].toLowerCase() === "you" ? " do not " : " does not ") +
      (verb === "has" ? "have" : verb.replace(/s$/u, "")) + " " + finite[3];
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
  unless: "unless",
  onlyAtTime: "only",
  exceptAtTime: "except",
  exceptDates: "except",
  exceptWeekdays: "except ",
  choicePrefix: "Choose one: ",
  nextDaySequence: { transition: " then the next day ", memberSeparator: "; and " },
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
  rateLabel: "Rate: ",
  rateRangeLabel: "Rate range: ",
  carrierVolumeLabel: "Carrier volume: ",
  unspecified: "unspecified",
  withAuthoredDirections: (current, source) => (current.startsWith("Current: ") ? current : "Current: " + current) +
    (current.endsWith(".") ? " Original directions: " : "; original directions: ") + source,
  treatmentStart: "treatment start",
  cycleStart: "each cycle start",
  incompleteInterpretation: "INCOMPLETE medication interpretation — safety restrictions require review",
  retainedStructure: "Structured FHIR data is retained",
  maxAdministrationLabel: "maximum per administration: ",
  maxLifetimeLabel: "maximum lifetime: ",
  maxPeriodLabel: "maximum: ",
  limitPeriod: (value, period, style) =>
    style === "short" ? value + " / " + period : value + " per " + (SINGLE_PERIODS.get(period) ?? period),
  maxDosageLabel: "maximum per dosage: ",
  courseLimitsLabel: "Across this course: ",
  stageLimitsLabel: "Within this stage: ",
  ifLimitExceeded: (action) => "If the limit is exceeded: " + action,
  eventWindow: (start, end) => `between ${start.replace(/^(?:with |at |in the |after (?=waking))/u, "")} and ${end.replace(/^(?:with |at |in the |after (?=waking))/u, "")}`,
  weekdayName: (day) => ENGLISH_DAY_NAMES[day] ?? day,
  measurementName: (name) => MEASUREMENT_NAMES[name] ?? name,
  lookupMeasurementName: (name) => MEASUREMENT_NAMES[name],
  joinList: (items) => joinLocalizedList(items,"and"),
  timeUnitLabels: UNITS,
  timeUnit: (unit, value) => UNITS[unit]?.[value === 1 ? 0 : 1],
  expression: (kind, detail) => `unevaluated ${kind} expression${detail ? ": " + detail : ""}`,
  upTo: (value) => "up to " + value,
  administrations: (frequency, period) => `${frequency} ${frequency === "1" ? "administration" : "administrations"}${period ? " per " + (SINGLE_PERIODS.get(period) ?? period) : ""}`,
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
  from: (point) => `From ${point}`,
  calendarWindow: (start, end) => {
    const from = start && (/^(?:from|at|on)\s/iu.test(start) ? start : "From " + start);
    const until = end && (from ? "until " : "Until ") + end.replace(/^until\s+/iu, "");
    return from && until ? from + " " + until : from ? from + " onward" : until || "";
  },
  calendarEvents: (events) => "Scheduled events: " + events.join(", "),
  reviewTiming: (source, boundary) => boundary === "end"
    ? "End timing requires review" + (source ? ": " + source : "")
    : (source ? "Timing requires review: " + source : "Stage timing requires review"),
  dayRange: (first, last, context) => first === last
    ? first === 2 && context === "next-day" ? "On the next day (day 2 only)" : "On day " + first + " only"
    : `Days ${first}–${last}`,
  fromDay: (first) => `From day ${first} onward`,
  throughDay: (last) => `Through day ${last}`,
  noDoseDays: (first, last) => first === last ? "No doses on day " + first + "." : `No doses on days ${first}–${last}.`,
  noDoseWindow: (start, end) => `No doses from ${start} until ${end}.`,
  unresolvedPhaseCount: "Phase repetition count is unspecified",
  phaseCount: (count) => `Perform this phase ${count} ${count === 1 ? "time" : "times"}`,
  repeatCount: (count) => `for ${count} ${count === 1 ? "cycle" : "cycles"}`,
  repeatCycle: (interval, exact, count, pause) => {
    if (count === 1) return exact ? `Perform this schedule for 1 cycle total (cycle interval: ${interval}).`
      : `1 cycle total; repeat-cycle interval: ${interval}.`;
    const iterations = count === undefined ? "" : ` for ${count} cycles total, including the first cycle`;
    return exact
      ? pause ? `Then stop for ${pause}. Repeat this schedule every ${interval} from each cycle start${iterations}.`
        : `Repeat this schedule every ${interval}${iterations} (offsets are measured from each cycle start).`
      : `Repeat-cycle interval: ${interval}${iterations}.`;
  },
};

/** Native clause timing wording; shared formatting supplies resolved clock shifts. */
export const ENGLISH_CLAUSE_TIMING = {
  sharedAdministration: (body: string, total?: string) => total ? `A total of ${total}: ${body}` : body,
  clockWindow: (start: string, end: string, inclusive: boolean) =>
    `only between ${start} and ${end}${inclusive ? "" : " (end excluded)"}`,
  offset: (minutes: number) => elapsedTimeText(minutes, ENGLISH_COURSE.timeUnit) +
    (minutes < 0 ? " earlier each time" : " later each time"),
  delayAfterDose: (minutes: number) => elapsedTimeText(minutes, ENGLISH_COURSE.timeUnit) + " after the previous dose",
  dayShift: (days: number) => days === 1 ? "the following day" : days === -1 ? "the previous day"
    : Math.abs(days) + (days < 0 ? " days earlier" : " days later"),
  provisional: "unconfirmed timing requiring review before use"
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
