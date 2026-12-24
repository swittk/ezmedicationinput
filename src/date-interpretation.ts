import {
  calendarDateLexicon as fixedLexicalCalendarDateLexicon,
  temporalDateRelations as fixedLexicalTemporalDateRelations
} from "./hpsg/lexical-classes.json";
import { getMedicationLexerLocalePack } from "./lexer/locale";
import type { TEMPORAL_DATE_RELATION_SOURCES } from "./hpsg/lexical-classes";
import { resolvedMedicationSourceLocale } from "./locale-detection";
import {
  CanonicalCalendarEventExpr,
  MedicationDateOrder,
  MedicationDatePolicy,
  MedicationDateResolver,
  MedicationDateResolverContext,
  MedicationDateResolverResult,
  ParseOptions
} from "./types";

export type MedicationDateRelation =
  | "event"
  | "start-inclusive"
  | "start-exclusive"
  | "end-inclusive"
  | "end-exclusive";

export interface MedicationDateListMatch {
  start: number;
  end: number;
  sourceText: string;
  /** True when medication syntax explicitly introduced the date relation (for example `until` or `วันที่`). */
  explicitLead?: boolean;
  /** Span of the complete disjunction when this event is a coordinated operand. */
  eventChoice?: { start: number; end: number };
  relation: MedicationDateRelation;
  events: CanonicalCalendarEventExpr[];
  unresolved: boolean;
}

const DATE_RESOLVERS = new Map<string, MedicationDateResolver>();
const YEARFUL_SLASH_DATE_SOURCE = String.raw`\d{1,2}\/\d{1,2}\/\d{2,4}`;
const ISO_DATE_SOURCE = String.raw`\d{4}-\d{2}-\d{2}`;
const NUMERIC_DATE_SOURCE = String.raw`(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{1,2}-\d{1,2}(?:-\d{2,4})?)`;
export type MedicationNamedDatePart="day"|"month"|"year"|{readonly literal:string};
export interface RelativeCivilDateLexicon {
  /** Nouns selecting an event whose civil date is not yet established. */
  referenceNouns?:readonly string[];
  /** Civil-day displacement from the order date denoted by a deictic word. */
  deicticDays?:ReadonlyArray<{readonly surface:string;readonly daysAfterOrder:number}>;
}
export interface MedicationDateLexicon {
  /** Complete finite governor vocabulary for this pack. Regex-only compatibility
   * matchers cannot invent additional licensed composition rows. */
  governors?:ReadonlyArray<{readonly relation:MedicationDateRelation;readonly surface:string}>;
  /** Each part occupies one original token; date coordinates use registered
   * named months and the same civil-date policy as ordinary source literals. */
  namedLayouts?:ReadonlyArray<readonly MedicationNamedDatePart[]>;
  months?: ReadonlyArray<{ month: number; forms: readonly string[] }>;
  listSeparator?: string;
  eventLead?: string;
  endInclusiveExtra?: string;
  monthBoundary?: string;
  relations?: Partial<typeof TEMPORAL_DATE_RELATION_SOURCES>;
}

export interface MedicationDateLexicalFeatures {
  readonly governors?:MedicationDateLexicon["governors"];
  readonly namedLayouts:NonNullable<MedicationDateLexicon["namedLayouts"]>;
  readonly headPatterns:ReadonlyArray<readonly [MedicationDateRelation,string]>;
  namedMonths: ReadonlyMap<string, number>;
  monthToken: RegExp;
  textualDmy: RegExp;
  textualMdy: RegExp;
  components: RegExp;
  requiredLead: string;
  list: string;
  yearfulList: string;
  listScans: readonly [RegExp, RegExp];
  licensedListScan: RegExp;
  choiceLeadScan?: RegExp;
  choiceMember?: RegExp;
  leadPrefix: RegExp;
  leadListAnchored: RegExp;
  listAnchored: RegExp;
  yearfulListAnchored: RegExp;
  leads: ReadonlyArray<{ group: string; relation: MedicationDateRelation }>;
}

const NAMED_DATE_CAPTURES = (() => {
  try { return new RegExp("(?<lead>a)", "u").test("a"); } catch { return false; }
})();

/** Compile the existing date grammar's lexical slots once per registered pack. */
export function compileMedicationDateLexicon(configured: MedicationDateLexicon): MedicationDateLexicalFeatures {
  const defaults = fixedLexicalCalendarDateLexicon;
  const dateLexicon = {
    months: configured.months ?? defaults.months,
    listSeparator: configured.listSeparator ?? defaults.listSeparator,
    eventLead: configured.eventLead ?? defaults.eventLead,
    endInclusiveExtra: configured.endInclusiveExtra ?? defaults.endInclusiveExtra
  };
  const relations = {
    startInclusive: configured.relations?.startInclusive ?? fixedLexicalTemporalDateRelations.startInclusive,
    startExclusive: configured.relations?.startExclusive ?? fixedLexicalTemporalDateRelations.startExclusive,
    endInclusive: configured.relations?.endInclusive ?? fixedLexicalTemporalDateRelations.endInclusive,
    endExclusive: configured.relations?.endExclusive ?? fixedLexicalTemporalDateRelations.endExclusive
  };
  const NAMED_MONTHS = new Map<string, number>();
  for (const entry of dateLexicon.months) for (const form of entry.forms) NAMED_MONTHS.set(form.toLowerCase(), entry.month);
  const NAMED_MONTH_NAME_SOURCE = "(?:" + [...NAMED_MONTHS.keys()].map(form =>
    form.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|") + ")";
  const DATE_LIST_SEPARATOR_SOURCE = `(?:${dateLexicon.listSeparator})`;
  const MD_HEAD = String.raw`${NAMED_MONTH_NAME_SOURCE}\s+\d{1,2}(?!\d)`;
  const DAY_YEAR = String.raw`\d{1,2}(?:,\s*|\s+)\d{4}(?![\d/-])`;
  // A named month and a closing year can enclose coordinated days.
  // Keep the components separate so each disjunct retains its own span.
  const SHARED_MDY = String.raw`${MD_HEAD}(?:${DATE_LIST_SEPARATOR_SOURCE}\d{1,2}(?!\d))*${DATE_LIST_SEPARATOR_SOURCE}${DAY_YEAR}`;
  const TEXTUAL_DMY_DATE_SOURCE = String.raw`\d{1,2}\s+${NAMED_MONTH_NAME_SOURCE}\s+\d{4}`;
  const TEXTUAL_MDY_DATE_SOURCE = String.raw`${NAMED_MONTH_NAME_SOURCE}\s+\d{1,2}(?:,\s*|\s+)\d{4}`;
  // Only a calendar governor or a licensed date context can supply
  // a missing year. Leave a bare dose followed by a month word alone.
  const YEARFUL_TEXTUAL_DATE_SOURCE = String.raw`(?:${TEXTUAL_DMY_DATE_SOURCE}|${TEXTUAL_MDY_DATE_SOURCE}|${SHARED_MDY})`;
  const YEARLESS_SUFFIX = String.raw`(?=$|[\s,.;:()])(?!(?:,\s*|\s+)\d{2,}(?![\d:]))`;
  const YEARLESS_DMY = String.raw`\d{1,2}\s+${NAMED_MONTH_NAME_SOURCE}`;
  const YEARLESS_TEXTUAL_DATE_SOURCE = String.raw`(?:${YEARLESS_DMY}|${NAMED_MONTH_NAME_SOURCE}\s+\d{1,2})${YEARLESS_SUFFIX}`;
  const TEXTUAL_DATE_SOURCE = String.raw`(?:${YEARFUL_TEXTUAL_DATE_SOURCE}|${YEARLESS_TEXTUAL_DATE_SOURCE})`;
  const CALENDAR_DATE_SOURCE = String.raw`(?:${ISO_DATE_SOURCE}|${NUMERIC_DATE_SOURCE}|${TEXTUAL_DATE_SOURCE})`;
  const DATE_LIST_PART_SOURCE = String.raw`(?:${CALENDAR_DATE_SOURCE}|\d{1,2})`;
  const DATE_LIST_TAIL = `(?:${DATE_LIST_SEPARATOR_SOURCE}${DATE_LIST_PART_SOURCE})*`;
  const DATE_LIST_SOURCE = CALENDAR_DATE_SOURCE + DATE_LIST_TAIL;
  // A calendar lead can govern coordinated days sharing the last
  // member's named month. Never look for bare numbers in a free scan
  // where they could be quantities, clock components or fractions.
  const SHARED_MONTH = String.raw`(?:\d{1,2}(?!\d)${DATE_LIST_SEPARATOR_SOURCE})+(?:${TEXTUAL_DMY_DATE_SOURCE}|${YEARLESS_DMY}${YEARLESS_SUFFIX})`;
  const CHOICE_ELEMENT = String.raw`(?:${TEXTUAL_DATE_SOURCE}|${DAY_YEAR}|\d{1,2}(?!\d))`;
  const CHOICE_MEMBER = `${CHOICE_ELEMENT}(?:${DATE_LIST_SEPARATOR_SOURCE}${CHOICE_ELEMENT})*`;
  const LED_DATE_LIST = `(?:${CALENDAR_DATE_SOURCE}|${SHARED_MONTH})${DATE_LIST_TAIL}`;
  const UNANCHORED_YEARFUL_DATE_LIST_SOURCE = String.raw`(?:${ISO_DATE_SOURCE}|${YEARFUL_SLASH_DATE_SOURCE}|${YEARFUL_TEXTUAL_DATE_SOURCE})(?:${DATE_LIST_SEPARATOR_SOURCE}${DATE_LIST_PART_SOURCE})*`;
  const DATE_EVENT_LEAD_SOURCE = dateLexicon.eventLead;
  const DATE_START_INCLUSIVE_LEAD_SOURCE = relations.startInclusive;
  const DATE_START_EXCLUSIVE_LEAD_SOURCE = relations.startExclusive;
  const DATE_END_INCLUSIVE_LEAD_SOURCE = `(?:${dateLexicon.endInclusiveExtra}|${relations.endInclusive})`;
  const DATE_END_EXCLUSIVE_LEAD_SOURCE = relations.endExclusive;
  const DATE_LEAD_REQUIRED_SOURCE = String.raw`(?:${DATE_START_INCLUSIVE_LEAD_SOURCE}|${DATE_START_EXCLUSIVE_LEAD_SOURCE}|${DATE_END_INCLUSIVE_LEAD_SOURCE}|${DATE_END_EXCLUSIVE_LEAD_SOURCE}|${DATE_EVENT_LEAD_SOURCE})`;
  // Preserve the relation chosen by the full lead + date match. Contextual
  // assertions in registered leads must see their following date only once.
  const leads = [
    { group: "dateStartInclusive", relation: "start-inclusive", source: DATE_START_INCLUSIVE_LEAD_SOURCE },
    { group: "dateStartExclusive", relation: "start-exclusive", source: DATE_START_EXCLUSIVE_LEAD_SOURCE },
    { group: "dateEndInclusive", relation: "end-inclusive", source: DATE_END_INCLUSIVE_LEAD_SOURCE },
    { group: "dateEndExclusive", relation: "end-exclusive", source: DATE_END_EXCLUSIVE_LEAD_SOURCE },
    { group: "dateEvent", relation: "event", source: DATE_EVENT_LEAD_SOURCE }
  ] as const;
  let capture = 2; // both combined regexes enclose the entire lead in capture 1
  const selectedLeads: MedicationDateLexicalFeatures["leads"][number][] = [];
  const alternatives = leads.map(lead => {
    if (NAMED_DATE_CAPTURES) {
      selectedLeads.push({ group: lead.group, relation: lead.relation });
      return "(?<" + lead.group + ">" + lead.source + ")";
    }
    selectedLeads.push({ group: String(capture), relation: lead.relation });
    // Count ordinary ES2015 captures in their original context. A provider
    // may use a backreference to a group outside this alternative.
    capture++;
    let inClass = false;
    for (let i = 0; i < lead.source.length; i++) {
      const c = lead.source[i];
      if (c === "\\") i++;
      else if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (!inClass && c === "(" && lead.source[i + 1] !== "?") capture++;
    }
    return "(" + lead.source + ")";
  });
  const DATE_RELATION_LEAD_SOURCE = "(?:" + alternatives.join("|") + ")";
  const TEXTUAL_DMY_DATE_RE = new RegExp(
    `^(\\d{1,2})\\s+(${NAMED_MONTH_NAME_SOURCE})(?:\\s+(\\d{4}))?$`,
    "iu"
  );
  const TEXTUAL_MDY_DATE_RE = new RegExp(
    `^(${NAMED_MONTH_NAME_SOURCE})\\s+(\\d{1,2})(?:(?:,\\s*|\\s+)(\\d{4}))?$`,
    "iu"
  );
  const DATE_COMPONENT_RE = new RegExp(
    String.raw`${ISO_DATE_SOURCE}|${NUMERIC_DATE_SOURCE}|${TEXTUAL_DMY_DATE_SOURCE}|${TEXTUAL_MDY_DATE_SOURCE}|${YEARLESS_DMY}${YEARLESS_SUFFIX}|${MD_HEAD}|(${DAY_YEAR})|\d{1,2}`,
    "giu"
  );
  // Stock month words use their declared boundaries. Registered forms may
  // start/end outside ASCII words and retain their own optional boundary.
  const boundary = configured.monthBoundary ??
    (configured.months ? "" : fixedLexicalCalendarDateLexicon.monthBoundary);
  // ASCII word boundaries alone miss a non-word script or a
  // dotted abbreviation. An explicit provider boundary stays exact.
  const ordinary = `${boundary}${NAMED_MONTH_NAME_SOURCE}${boundary}`;
  const separated = String.raw`(?:^|\s)${NAMED_MONTH_NAME_SOURCE}(?=$|[\s,.;:()])`;
  const NAMED_MONTH_TOKEN_RE = new RegExp(configured.monthBoundary !== undefined || configured.months
    ? ordinary : ordinary + "|" + separated, "iu");
  return {
    governors:configured.governors,namedLayouts:configured.namedLayouts??[],
    headPatterns:[["event",dateLexicon.eventLead],["start-inclusive",relations.startInclusive],["start-exclusive",relations.startExclusive],
      ["end-inclusive",relations.endInclusive],["end-inclusive",dateLexicon.endInclusiveExtra],["end-exclusive",relations.endExclusive]],
    namedMonths: NAMED_MONTHS,
    monthToken: NAMED_MONTH_TOKEN_RE,
    textualDmy: TEXTUAL_DMY_DATE_RE,
    textualMdy: TEXTUAL_MDY_DATE_RE,
    components: DATE_COMPONENT_RE,
    requiredLead: DATE_LEAD_REQUIRED_SOURCE,
    list: DATE_LIST_SOURCE,
    yearfulList: UNANCHORED_YEARFUL_DATE_LIST_SOURCE,
    listScans: [
      new RegExp(`(${DATE_RELATION_LEAD_SOURCE})(${LED_DATE_LIST})`, "giu"),
      new RegExp(`(${UNANCHORED_YEARFUL_DATE_LIST_SOURCE})`, "giu")
    ],
    choiceLeadScan: new RegExp(`(${DATE_RELATION_LEAD_SOURCE})(${LED_DATE_LIST}|${CHOICE_MEMBER})`, "giu"),
    choiceMember: new RegExp(`(${DATE_RELATION_LEAD_SOURCE})?(${CHOICE_MEMBER})`, "iuy"),
    licensedListScan: new RegExp(`(${DATE_LIST_SOURCE})`, "giu"),
    leadPrefix: new RegExp(`^${DATE_LEAD_REQUIRED_SOURCE}`, "iu"),
    leadListAnchored: new RegExp(`^(${DATE_RELATION_LEAD_SOURCE})(${LED_DATE_LIST})`, "iu"),
    listAnchored: new RegExp(`^(${DATE_LIST_SOURCE})`, "iu"),
    yearfulListAnchored: new RegExp(`^(${UNANCHORED_YEARFUL_DATE_LIST_SOURCE})`, "iu"),
    leads: selectedLeads
  };
}
const DEFAULT_DATE_LEXICON = compileMedicationDateLexicon({});
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/u;
// NUMERIC_DATE_SOURCE has already required matching separators. Read the
// fields directly, including numeric dates sliced out of a Thai run.
const NUMERIC_DATE_RE = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/u;

export function dateLexicalFeatures(locale: string): MedicationDateLexicalFeatures {
  return getMedicationLexerLocalePack(locale)?.dateLexicalFeatures ?? DEFAULT_DATE_LEXICON;
}

/** Read the already selected lead without rematching a context-free prefix. */
function matchedDateRelationLead(
  match: RegExpMatchArray & { groups?: Record<string, string | undefined> },
  lexicon: MedicationDateLexicalFeatures,
  includesLead: boolean
): { length: number; relation: MedicationDateRelation } {
  if (!includesLead) return { length: 0, relation: "event" };
  for (const candidate of lexicon.leads) {
    const lead = match.groups ? match.groups[candidate.group] : match[Number(candidate.group)];
    if (lead) return { length: lead.length, relation: candidate.relation };
  }
  return { length: 0, relation: "event" };
}

/** Register or replace a calendar resolver used by medication date interpretation. */
export function registerMedicationDateResolver(resolver: MedicationDateResolver): void {
  const id = resolver.id.trim().toLowerCase();
  if (!id) return;
  const normalized: MedicationDateResolver = Object.assign({}, resolver);
  normalized.id = id;
  DATE_RESOLVERS.set(id, normalized);
}

/** Return the currently registered calendar resolver ids. */
export function listMedicationDateResolvers(): string[] {
  return [...DATE_RESOLVERS.keys()];
}

export function referenceIsoDate(policy: MedicationDatePolicy | undefined): string {
  const value = policy?.referenceDate?.trim();
  if (value && /^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) {
      return value;
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function referenceYear(context: MedicationDateResolverContext): number {
  return Number(context.referenceDate.slice(0, 4));
}

// The built-in Gregorian resolver accepts only these explicit year values.
// YMD remains explicitly Gregorian in every locale; a Buddhist-era 2569
// written as 2569-10-25 must not silently schedule Gregorian year 2569.
const GREGORIAN_YEAR_MIN = 1600;
const GREGORIAN_YEAR_MAX = 2399;

function nearestCenturyYear(twoDigitYear: number, reference: number): number {
  const century = Math.floor(reference / 100) * 100;
  const candidates = [
    century - 100 + twoDigitYear,
    century + twoDigitYear,
    century + 100 + twoDigitYear
  ];
  let best = candidates[0];
  let distance = Math.abs(best - reference);
  for (let index = 1; index < candidates.length; index += 1) {
    const candidateDistance = Math.abs(candidates[index] - reference);
    if (candidateDistance < distance) {
      best = candidates[index];
      distance = candidateDistance;
    }
  }
  return best;
}

registerMedicationDateResolver({
  id: "gregory",
  calendarYearFromIsoYear(isoYearValue) {
    return isoYearValue;
  },
  resolveYear(sourceYear, sourceYearDigits, context): MedicationDateResolverResult | undefined {
    if (sourceYearDigits <= 2) {
      const calendarYear = nearestCenturyYear(sourceYear, referenceYear(context));
      return { isoYear: calendarYear, calendarYear, inferredYear: true };
    }
    if (sourceYear < GREGORIAN_YEAR_MIN || sourceYear > GREGORIAN_YEAR_MAX) return undefined;
    return { isoYear: sourceYear, calendarYear: sourceYear, inferredYear: false };
  }
});

registerMedicationDateResolver({
  id: "buddhist",
  calendarYearFromIsoYear(isoYearValue) {
    return isoYearValue + 543;
  },
  resolveYear(sourceYear, sourceYearDigits, context): MedicationDateResolverResult | undefined {
    if (sourceYearDigits <= 2) {
      const referenceBuddhistYear = referenceYear(context) + 543;
      const calendarYear = nearestCenturyYear(sourceYear, referenceBuddhistYear);
      return { isoYear: calendarYear - 543, calendarYear, inferredYear: true };
    }
    if (sourceYear < 2400 || sourceYear > 2999) return undefined;
    return { isoYear: sourceYear - 543, calendarYear: sourceYear, inferredYear: false };
  }
});

function validGregorianDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function leftPad(value: number, width: number): string {
  let text = String(value);
  while (text.length < width) text = `0${text}`;
  return text;
}

function isoDate(year: number, month: number, day: number): string {
  return `${leftPad(year, 4)}-${leftPad(month, 2)}-${leftPad(day, 2)}`;
}

function effectiveLocale(input: string, options?: ParseOptions): string {
  return resolvedMedicationSourceLocale(input,options);
}

function defaultCalendars(locale: string): string[] {
  return getMedicationLexerLocalePack(locale)?.defaultCalendars?.slice() ?? ["gregory"];
}

function effectiveDateOrder(locale:string,options?: ParseOptions): MedicationDateOrder {
  return options?.datePolicy?.dateOrder ?? getMedicationLexerLocalePack(locale)?.dateOrder ?? "DMY";
}

function dateFields(
  first: number,
  second: number,
  order: MedicationDateOrder
): { day: number; month: number } | undefined {
  const day = order === "MDY" ? second : first;
  const month = order === "MDY" ? first : second;
  if (day < 1 || day > 31 || month < 1 || month > 12) return undefined;
  return { day, month };
}

function nearestReferenceIsoYear(month: number, day: number, referenceDate: string): number | undefined {
  const reference = new Date(`${referenceDate}T00:00:00Z`);
  if (Number.isNaN(reference.getTime())) return undefined;
  const referenceYearValue = reference.getUTCFullYear();
  let bestYear: number | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestFuture = false;
  for (const year of [referenceYearValue - 1, referenceYearValue, referenceYearValue + 1]) {
    if (!validGregorianDate(year, month, day)) continue;
    const candidate = new Date(Date.UTC(year, month - 1, day));
    const delta = candidate.getTime() - reference.getTime();
    const distance = Math.abs(delta);
    const future = delta >= 0;
    if (
      distance < bestDistance ||
      (distance === bestDistance && future && !bestFuture)
    ) {
      bestYear = year;
      bestDistance = distance;
      bestFuture = future;
    }
  }
  return bestYear;
}

function inferredYearPlausible(
  isoYear: number,
  context: MedicationDateResolverContext,
  policy: MedicationDatePolicy | undefined
): boolean {
  const year = referenceYear(context);
  const past = Math.max(0, policy?.plausibleWindow?.pastYears ?? 5);
  const future = Math.max(0, policy?.plausibleWindow?.futureYears ?? 10);
  return isoYear >= year - past && isoYear <= year + future;
}

interface NumericDatePart {
  sourceText: string;
  start: number;
  end: number;
  day?: number;
  month?: number;
  year?: number;
  yearDigits?: number;
  yearWasExplicit?: boolean;
  /** ISO YYYY-MM-DD uses Gregorian YMD in any locale. */
  isoYearFirst?: boolean;
  namedMonth?: true;
}

function parseStructuralParts(listText: string, lexicon: MedicationDateLexicalFeatures): { parts: NumericDatePart[]; effectiveEnd: number } {
  const parts: NumericDatePart[] = [];
  let monthHead: NumericDatePart | undefined;
  lexicon.components.lastIndex = 0;
  for (let match = lexicon.components.exec(listText); match; match = lexicon.components.exec(listText)) {
    const text = match[0];
    if (match[1]) {
      if (!monthHead) break;
      // Resolve the calendar once on its closing day. Earlier days
      // borrow that result just as in a day-first list.
      parts.push({ sourceText: text, start: match.index, end: match.index + text.length,
        namedMonth: true, month: monthHead.month, day: parseInt(text, 10),
        year: Number(text.slice(-4)), yearDigits: 4, yearWasExplicit: true });
      monthHead.month = undefined;
      monthHead = undefined;
      continue;
    }
    const iso = text.match(ISO_DATE_RE);
    const full = iso ? null : text.match(NUMERIC_DATE_RE);
    const textualDmy = text.match(lexicon.textualDmy);
    const textualMdy = text.match(lexicon.textualMdy);
    const textualMonth = textualDmy
      ? lexicon.namedMonths.get(textualDmy[2].toLowerCase())
      : textualMdy
        ? lexicon.namedMonths.get(textualMdy[1].toLowerCase())
        : undefined;
    parts.push({
      sourceText: text,
      start: match.index,
      end: match.index + text.length,
      ...(iso
        ? {
            year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]),
            yearDigits: 4, yearWasExplicit: true, isoYearFirst: true
          }
        : full
        ? {
            day: Number(full[1]),
            month: Number(full[2]),
            year: full[3] !== undefined ? Number(full[3]) : undefined,
            yearDigits: full[3]?.length,
            yearWasExplicit: full[3] !== undefined
          }
        : textualDmy && textualMonth !== undefined
          ? {
              namedMonth: true as const, day: Number(textualDmy[1]),
              month: textualMonth,
              year: textualDmy[3] !== undefined ? Number(textualDmy[3]) : undefined,
              yearDigits: textualDmy[3]?.length,
              yearWasExplicit: textualDmy[3] !== undefined
            }
          : textualMdy && textualMonth !== undefined
            ? {
                namedMonth: true as const, day: Number(textualMdy[2]),
                month: textualMonth,
                year: textualMdy[3] !== undefined ? Number(textualMdy[3]) : undefined,
                yearDigits: textualMdy[3]?.length,
                yearWasExplicit: textualMdy[3] !== undefined
              }
            : { day: Number(text), yearWasExplicit: false })
    });
    const part = parts[parts.length - 1];
    if (part.month !== undefined) monthHead = textualMdy && !part.yearWasExplicit ? part : undefined;
  }
  if (!parts.length) return { parts, effectiveEnd: 0 };

  // Only an earlier bare day can borrow a following month. Discard
  // all trailing numbers so a following dose stays outside the list.
  while (parts.length && parts[parts.length - 1].month === undefined) parts.pop();
  if (!parts.length) return { parts, effectiveEnd: 0 };

  // Prefer the previous explicit year, or the first one ahead when
  // no year precedes this date. Bare days inherit after resolution.
  let year = parts.find(part => part.year !== undefined);
  for (const part of parts) {
    if (part.year !== undefined) year = part;
    else if (part.month !== undefined && year) {
      part.year = year.year;
      part.yearDigits = year.yearDigits;
    }
  }
  return { parts, effectiveEnd: parts[parts.length - 1].end };
}

function resolveDatePart(
  part: NumericDatePart,
  inherited: CanonicalCalendarEventExpr | undefined,
  locale: string,
  options?: ParseOptions
): CanonicalCalendarEventExpr | undefined {
  // A compressed day belongs to its donor's resolved calendar month/year.
  // Resolving its year independently can cross the nearest-year boundary.
  if (part.month === undefined) {
    if (!inherited || part.day === undefined) return undefined;
    const year = Number(inherited.isoDate.slice(0, 4));
    if (!validGregorianDate(year, inherited.month, part.day)) return undefined;
    return { ...inherited, isoDate: isoDate(year, inherited.month, part.day),
      day: part.day, sourceText: part.sourceText, inferredYear: true };
  }
  const source = part;
  if (source.day === undefined || source.month === undefined) return undefined;

  const dateContext: MedicationDateResolverContext = {
    locale,
    referenceDate: referenceIsoDate(options?.datePolicy)
  };

  // YYYY-MM-DD is structurally YMD. A year in the Buddhist range is a useful
  // best-effort Buddhist interpretation even in an English SIG when the
  // converted Gregorian year is clinically plausible around the reference
  // date. This supports Thai clinics that type English directions but BE dates
  // without turning arbitrary distant four-digit years into Buddhist dates.
  if (part.isoYearFirst) {
    if (source.year === undefined) return undefined;
    const enabledCalendars = options?.datePolicy?.calendars;
    const buddhistAllowed = enabledCalendars === undefined ||
      enabledCalendars.some(calendar => calendar.toLowerCase() === "buddhist");
    if (buddhistAllowed && source.year >= 2400 && source.year <= 2999) {
      const gregorianYear = source.year - 543;
      if (validGregorianDate(gregorianYear, source.month, source.day) &&
          inferredYearPlausible(gregorianYear, dateContext, options?.datePolicy)) {
        return {
          isoDate: isoDate(gregorianYear, source.month, source.day),
          calendar: "buddhist", calendarYear: source.year,
          month: source.month, day: source.day, sourceText: part.sourceText
        };
      }
    }
    if (source.year < GREGORIAN_YEAR_MIN || source.year > GREGORIAN_YEAR_MAX ||
        !validGregorianDate(source.year, source.month, source.day)) return undefined;
    return {
      isoDate: isoDate(source.year, source.month, source.day),
      calendar: "gregory", calendarYear: source.year,
      month: source.month, day: source.day, sourceText: part.sourceText
    };
  }

  const order = effectiveDateOrder(locale,options);
  const fields = dateFields(source.day, source.month, part.namedMonth ? "DMY" : order);
  if (!fields) return undefined;

  const context = dateContext;
  const configuredCalendars = options?.datePolicy?.calendars;
  const enabled = configuredCalendars !== undefined
    ? configuredCalendars.map((id) => id.toLowerCase())
    : defaultCalendars(locale);
  // A full four-digit BE year in a slash/DMY date is just as explicit as
  // BE year-first syntax. English clinical directions can carry Thai dates;
  // only offer the extra resolver when the caller has not fixed the calendars
  // and the converted year is plausible for the clinical reference date.
  if (configuredCalendars === undefined &&
      source.yearDigits === 4 &&
      source.year !== undefined && source.year >= 2400 && source.year <= 2999 &&
      inferredYearPlausible(source.year - 543, context, options?.datePolicy) &&
      enabled.indexOf("buddhist") === -1) {
    enabled.push("buddhist");
  }
  if (!enabled.length) return undefined;

  const candidates: CanonicalCalendarEventExpr[] = [];
  if (source.year === undefined || source.yearDigits === undefined) {
    const inferredIsoYear = nearestReferenceIsoYear(fields.month, fields.day, context.referenceDate);
    if (inferredIsoYear === undefined || !inferredYearPlausible(inferredIsoYear, context, options?.datePolicy)) {
      return undefined;
    }
    let preferredResolver: MedicationDateResolver | undefined;
    for (const id of enabled) {
      const resolver = DATE_RESOLVERS.get(id);
      if (resolver?.calendarYearFromIsoYear) {
        preferredResolver = resolver;
        break;
      }
    }
    const calendarYear = preferredResolver?.calendarYearFromIsoYear?.(inferredIsoYear);
    if (!preferredResolver || calendarYear === undefined) return undefined;
    candidates.push({
      isoDate: isoDate(inferredIsoYear, fields.month, fields.day),
      calendar: preferredResolver.id,
      calendarYear,
      month: fields.month,
      day: fields.day,
      sourceText: part.sourceText,
      inferredYear: true
    });
  } else {
    for (const id of enabled) {
      const resolver = DATE_RESOLVERS.get(id);
      if (!resolver) continue;
      const resolved = resolver.resolveYear(source.year, source.yearDigits, context);
      if (!resolved) continue;
      if (resolved.inferredYear && !inferredYearPlausible(resolved.isoYear, context, options?.datePolicy)) {
        continue;
      }
      if (!validGregorianDate(resolved.isoYear, fields.month, fields.day)) continue;
      candidates.push({
        isoDate: isoDate(resolved.isoYear, fields.month, fields.day),
        calendar: resolver.id,
        calendarYear: resolved.calendarYear,
        month: fields.month,
        day: fields.day,
        sourceText: part.sourceText,
        inferredYear: resolved.inferredYear || !part.yearWasExplicit || undefined
      });
    }
  }

  if (!candidates.length) return undefined;
  if (candidates.length === 1) return candidates[0];
  const ambiguity = options?.datePolicy?.ambiguity ?? "prefer-first";
  if (ambiguity === "reject") return undefined;
  return candidates[0];
}

/** Resolve one physically delimited original literal, never a list, a clause or
 * a neighboring dose. The original calendar provider exclusively decides year,
 * order and ambiguity. Missing-year dates require an authored calendar governor. */
/** A declared named lexical layout supplies the field positions; calendar
 * validity, DMY/MDY and two-digit year policies remain the single resolver's. */
export function resolveNamedDateFields(day:number,month:number,year:string|undefined,text:string,locale:string,options?:ParseOptions){
 const event=resolveDatePart({sourceText:text,start:0,end:text.length,day,month,namedMonth:true,
   year:year===undefined?undefined:Number(year),yearDigits:year?.length,yearWasExplicit:year!==undefined},undefined,locale,options);
 return event?{event,free:year!==undefined}:undefined;
}
export function resolveOriginalDateLiteral(text:string,locale:string,options?:ParseOptions){
 const lexicon=dateLexicalFeatures(locale);
 if(text.indexOf("-")>=0&&text.indexOf("/")>=0)return;
 if(!ISO_DATE_RE.test(text)&&!NUMERIC_DATE_RE.test(text)&&!lexicon.textualDmy.test(text)&&!lexicon.textualMdy.test(text))return;
 const {parts,effectiveEnd}=parseStructuralParts(text,lexicon),p=parts[0];
 if(parts.length!==1||p.start!==0||effectiveEnd!==text.length)return;
 const event=resolveDatePart(p,undefined,locale,options);
 return event?{event,free:!!p.yearWasExplicit}:undefined;
}
function resolveDateParts(parts: NumericDatePart[], locale: string, options?: ParseOptions) {
  const resolved = parts.map(part => part.month === undefined
    ? undefined : resolveDatePart(part, undefined, locale, options));
  // Resolve each coordinated group against its own following month
  // in one pass. An invalid donor also invalidates its bare days.
  let donor: CanonicalCalendarEventExpr | undefined;
  for (let index = parts.length - 1; index >= 0; index--) {
    const part = parts[index];
    if (part.month !== undefined) donor = resolved[index];
    else resolved[index] = resolveDatePart(part, donor, locale, options);
  }
  return resolved;
}

// A disjunction coordinates separate events. Share a named month or
// year across its members, but leave every connector available to the
// native alternative construction. A bare final number is never a date.
function eventAlternatives(
  input: string, start: number, leadLength: number, lexicon: MedicationDateLexicalFeatures,
  locale: string, options: ParseOptions | undefined, alternatives: ReadonlyMap<number, number>
): MedicationDateListMatch[] | undefined {
  if (!lexicon.choiceMember) return undefined;
  const starts: number[] = [];
  let cursor = start + leadLength, end = cursor;
  for (;;) {
    lexicon.choiceMember.lastIndex = cursor;
    const member = lexicon.choiceMember.exec(input);
    if (!member) break;
    const lead = matchedDateRelationLead(member, lexicon, !!member[1]);
    if (lead.relation !== "event") break;
    starts.push(cursor);
    cursor = lexicon.choiceMember.lastIndex;
    end = cursor;
    const next = alternatives.get(cursor);
    if (next === undefined) break;
    cursor = next;
  }
  if (starts.length < 2) return undefined;
  const { parts, effectiveEnd } = parseStructuralParts(input.slice(starts[0], end), lexicon);
  if (starts[0] + effectiveEnd <= starts[1]) return undefined;
  const resolved = resolveDateParts(parts, locale, options);
  const result: MedicationDateListMatch[] = [];
  // A member can itself be a list. Keep its conjunction intact,
  // and stop at the resolver's last date before an unrelated dose.
  let index = 0;
  for (let i = 0; i < starts.length && index < parts.length; i++) {
    const from = i ? starts[i] : start, limit = starts[i + 1] ?? end;
    const explicitLead = starts[0] + parts[index].start > from;
    const events: CanonicalCalendarEventExpr[] = [];
    let unresolved = false;
    while (index < parts.length && starts[0] + parts[index].start < limit) {
      const event = resolved[index++];
      if (event) events.push(event);
      else unresolved = true;
    }
    const to = starts[0] + parts[index - 1].end;
    result.push({ start: from, end: to, sourceText: input.slice(from, to), relation: "event",
      explicitLead, events: unresolved ? [] : events, unresolved });
  }
  return result;
}

function parseMatchedDateList(
  input: string,
  start: number,
  matchedText: string,
  options: ParseOptions | undefined,
  lexicon: MedicationDateLexicalFeatures,
  locale: string,
  lead: { length: number; relation: MedicationDateRelation },
  shapeOnly=false
): MedicationDateListMatch | undefined {
  const listText = matchedText.slice(lead.length);
  const structural = parseStructuralParts(listText, lexicon);
  if (!structural.parts.length || structural.effectiveEnd <= 0) return undefined;

  // Orthographic partition and meal-vector exclusion ask only for the extent.
  // Do not call a clinician's calendar resolver to decide where tokens split.
  if(shapeOnly)return {start,end:start+lead.length+structural.effectiveEnd,sourceText:matchedText.slice(0,lead.length+structural.effectiveEnd),explicitLead:!!lead.length,relation:lead.relation,events:[],unresolved:true};
  const events: CanonicalCalendarEventExpr[] = [];
  const resolved = resolveDateParts(structural.parts, locale, options);
  for (const event of resolved) {
    if (!event) {
      return {
        start,
        end: start + lead.length + structural.effectiveEnd,
        sourceText: input.slice(start, start + lead.length + structural.effectiveEnd),
        explicitLead: lead.length > 0,
        relation: lead.relation,
        events: [],
        unresolved: true
      };
    }
    events.push(event);
  }

  return {
    start,
    end: start + lead.length + structural.effectiveEnd,
    sourceText: input.slice(start, start + lead.length + structural.effectiveEnd),
    explicitLead: lead.length > 0,
    relation: lead.relation,
    events: lead.relation === "event" || events.length === 1 ? events : [],
    unresolved: lead.relation !== "event" && events.length !== 1
  };
}

/** Scan structurally date-shaped numeric date lists, whether resolved or ambiguous. */
export function findMedicationDateListSpans(
  input: string,
  options?: ParseOptions,
  licensedDateContext = false
): MedicationDateListMatch[] {
  return scanMedicationDateListSpans(input, options, licensedDateContext);
}

export function scanMedicationDateListSpans(
  input: string, options: ParseOptions | undefined, licensedDateContext: boolean,
  alternativeEdges?: () => ReadonlyMap<number, number>, shapeOnly=false
): MedicationDateListMatch[] {
  const locale = effectiveLocale(input, options), lexicon = dateLexicalFeatures(locale);
  if (input.indexOf("/") < 0 && input.indexOf("-") < 0 && !lexicon.monthToken.test(input)) return [];
  const output: MedicationDateListMatch[] = [];
  const seen = new Set<string>();
  const edges = alternativeEdges?.();
  const led = edges?.size && lexicon.choiceLeadScan ? lexicon.choiceLeadScan : lexicon.listScans[0];
  const patterns = [led, licensedDateContext ? lexicon.licensedListScan : lexicon.listScans[1]];
  for (const pattern of patterns) {
    for (let cursor = 0; cursor <= input.length;) {
      pattern.lastIndex = cursor;
      const match = pattern.exec(input);
      if (!match) break;
      // Keep this scan's position before invoking registered date resolvers.
      cursor = pattern.lastIndex + (match[0].length === 0 ? 1 : 0);
      const lead = matchedDateRelationLead(match, lexicon, pattern === led);
      if (edges && lead.length && lead.relation === "event" && edges.has(cursor)) {
        const members = eventAlternatives(input, match.index, lead.length, lexicon, locale, options, edges);
        if (members) {
          for (const member of members) output.push(member);
          cursor = members[members.length - 1].end;
          continue;
        }
      }
      const parsed = parseMatchedDateList(input, match.index, match[0], options, lexicon, locale, lead,shapeOnly);
      if (parsed) {
        const key = `${parsed.start}:${parsed.end}`;
        if (!seen.has(key)) {
          seen.add(key);
          output.push(parsed);
        }
      }
    }
  }
  output.sort((left, right) => left.start - right.start || right.end - left.end);
  // Sorted by start then descending end; any containing span precedes its
  // child. One prefix maximum replaces an O(spans²) containment search.
  const maximal:MedicationDateListMatch[]=[];
  let greatestEnd=-1;
  for(const span of output){if(span.end<=greatestEnd)continue;maximal.push(span);greatestEnd=span.end;}
  if (!edges?.size) return maximal;
  // A schedule selects individual alternatives. A dependent Time
  // selects the entire constituent. No part of an invalid choice
  // supplies an executable subset.
  const grouped: MedicationDateListMatch[] = [];
  for (let i = 0; i < maximal.length; i++) {
    const first = maximal[i];
    grouped.push(first);
    if (!first.explicitLead || first.relation !== "event") continue;
    let j = i, invalid = first.unresolved;
    while (j + 1 < maximal.length && maximal[j + 1].relation === "event" &&
        edges.get(maximal[j].end) === maximal[j + 1].start) {
      j++;
      if (maximal[j].unresolved) invalid = true;
    }
    if (j === i) continue;
    const start = first.start, end = maximal[j].end;
    if (invalid) {
      grouped[grouped.length - 1] = { ...first, end, sourceText: input.slice(start, end),
        events: [], unresolved: true };
    } else {
      const choice = { start, end };
      first.eventChoice = choice;
      for (let k = i + 1; k <= j; k++) {
        maximal[k].eventChoice = choice;
        grouped.push(maximal[k]);
      }
    }
    i = j;
  }
  return grouped;
}

/** Resolve a date list beginning exactly at the supplied source offset. */
export function parseMedicationDateListAt(
  input: string,
  start: number,
  options?: ParseOptions,
  licensedDateContext = false
): MedicationDateListMatch | undefined {
  const locale = effectiveLocale(input, options), lexicon = dateLexicalFeatures(locale);
  if (
    start < 0 ||
    start >= input.length ||
    (input.indexOf("/", start) < 0 && input.indexOf("-", start) < 0 && !lexicon.monthToken.test(input.slice(start)))
  ) return undefined;
  const source = input.slice(start);
  const hasExplicitLead = lexicon.leadPrefix.test(source);
  const pattern = hasExplicitLead
    ? lexicon.leadListAnchored
    : licensedDateContext ? lexicon.listAnchored : lexicon.yearfulListAnchored;
  const match = source.match(pattern);
  if (!match) return undefined;
  return parseMatchedDateList(input, start, match[0], options, lexicon, locale,
    matchedDateRelationLead(match, lexicon, hasExplicitLead));
}

/** True when a source range overlaps a recognized date-shaped list span. */
export function sourceRangeOverlapsMedicationDate(
  input: string,
  start: number,
  end: number,
  options?: ParseOptions
): boolean {
  return findMedicationDateListSpans(input, options).some((span) =>
    start < span.end && span.start < end
  );
}
