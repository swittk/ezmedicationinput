import {wholeHourOperand,normalizeTokenLower,parseClockToken} from "./clock-reading";
import {compactIntervalParts,mapIntervalUnit,mapFrequencyAdverb} from "../timing-period";
import {originalPositiveCardinal} from "./positive-cardinal";
import type {FhirPeriodUnit} from "../types";
import {
  DAY_OF_WEEK_TOKENS,
  DEFAULT_ROUTE_SYNONYMS,
  EVENT_TIMING_TOKENS,
  FrequencyDescriptor,
  ROUTE_TEXT,
  RouteSynonym,
  TIMING_ABBREVIATIONS
} from "../maps";
import { resolveMedicationInstructionAction } from "../instruction-action-terminology";
import type {ParseOptions} from "../types";
import { arrayIncludes } from "../utils/array";
import { EventTiming, FhirDayOfWeek, RouteCode } from "../types";
import { LexKind, LexToken } from "./token-types";
import meaningTerminologySource from "./meaning-terminology.json";

const CONNECTOR_WORDS = new Set([
  "to",
  "in",
  "into",
  "on",
  "onto",
  "at",
  "with",
  "and",
  "or",
  "per",
  "each",
  "every",
  "for",
  "after",
  "before",
  "then"
]);

const SITE_ANCHOR_WORDS = new Set([
  "to",
  "in",
  "into",
  "on",
  "onto",
  "at",
  "under",
  "around",
  "behind",
  "above",
  "below",
  "beneath",
  "near"
]);

const SITE_LIST_CONNECTOR_WORDS = new Set(["and", "or", "&", "+", ","]);

const SITE_SURFACE_MODIFIER_WORDS = new Set([
  "left",
  "right",
  "both",
  "bilateral",
  "upper",
  "lower",
  "middle",
  "mid",
  "front",
  "back",
  "behind",
  "around",
  "under",
  "above",
  "below",
  "beneath",
  "near",
  "side",
  "top",
  "external",
  "internal",
  "big",
  "great",
  "affected",
  "intact",
  "of"
]);

const WORKFLOW_INSTRUCTION_WORDS = new Set([
  "wash",
  "washing",
  "shower",
  "showering",
  "bath",
  "bathing",
  "shampoo",
  "shampooing",
  "rinse",
  "rinsing",
  "cover",
  "dressing",
  "leave",
  "clean",
  "dry",
  "off",
  "then"
]);

const COUNT_KEYWORDS = new Set([
  "time",
  "times",
  "dose",
  "doses",
  "application",
  "applications",
  "use",
  "uses"
]);

const MEAL_CONTEXT_CONNECTOR_WORDS = new Set(["and", "or", "&", "+", "plus", ","]);

const TOKEN_SITE_CANDIDATES: Record<string, SiteMeaningCandidate[]> = {
  od: [{ text: "right eye", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  re: [{ text: "right eye", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  os: [{ text: "left eye", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  le: [{ text: "left eye", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  ou: [{ text: "both eyes", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  be: [{ text: "both eyes", route: RouteCode["Ophthalmic route"], source: "abbreviation" }],
  au: [{ text: "both ears", route: RouteCode["Otic route"], source: "abbreviation" }],
  vod: [
    {
      text: "right eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  vos: [
    {
      text: "left eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtod: [
    {
      text: "right eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtre: [
    {
      text: "right eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtos: [
    {
      text: "left eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtle: [
    {
      text: "left eye",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtou: [
    {
      text: "both eyes",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ],
  ivtbe: [
    {
      text: "both eyes",
      route: RouteCode["Intravitreal route (qualifier value)"],
      source: "abbreviation"
    }
  ]
};

const DAY_GROUP_TOKENS: Record<string, FhirDayOfWeek[]> = {};
for (const key of Object.keys(meaningTerminologySource.dayGroups)) {
  DAY_GROUP_TOKENS[key] = meaningTerminologySource.dayGroups[
    key as keyof typeof meaningTerminologySource.dayGroups
  ].map((value) => value as FhirDayOfWeek);
}


const DAY_SEQUENCE: readonly FhirDayOfWeek[] = [
  FhirDayOfWeek.Monday,
  FhirDayOfWeek.Tuesday,
  FhirDayOfWeek.Wednesday,
  FhirDayOfWeek.Thursday,
  FhirDayOfWeek.Friday,
  FhirDayOfWeek.Saturday,
  FhirDayOfWeek.Sunday
];

const DAY_RANGE_CONNECTOR_WORDS = new Set(meaningTerminologySource.dayRangeConnectors);
const DAY_RANGE_CONNECTOR_PATTERN = new RegExp(
  `^(.+?)(${[...DAY_RANGE_CONNECTOR_WORDS]
    .filter((value) => value !== "-")
    .sort((left, right) => right.length - left.length)
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})(.+)$`,
  "u"
);

export enum ConnectorRole {
  General = "GENERAL",
  SiteAnchor = "SITE_ANCHOR",
  SiteList = "SITE_LIST",
  MealContext = "MEAL_CONTEXT",
  DayRange = "DAY_RANGE"
}

export enum TokenWordClass {
  AdministrationVerb = "ADMINISTRATION_VERB",
  SiteSurfaceModifier = "SITE_SURFACE_MODIFIER",
  WorkflowInstruction = "WORKFLOW_INSTRUCTION",
  ApplicationVerb = "APPLICATION_VERB",
  CountKeyword = "COUNT_KEYWORD"
}

/** Registered senses, including a specific route when the original abbreviation
 * actually names it. Full phrase grammar never guesses a target from spelling. */
export function* registeredSiteAbbreviations():Iterable<{surface:string;candidate:SiteMeaningCandidate}>{
 for(const surface of Object.keys(TOKEN_SITE_CANDIDATES))
  for(const candidate of TOKEN_SITE_CANDIDATES[surface])yield {surface,candidate};
}
export interface SiteMeaningCandidate {
  text: string;
  route?: RouteCode;
  source: string;
}

export interface RouteMeaningCandidate extends RouteSynonym {
  source: string;
}

interface PeriodWord {readonly n:number;readonly high?:number;readonly unit:FhirPeriodUnit;readonly precision:"point"|"range"}
interface CardinalWord {readonly integer:boolean;readonly n:number;readonly high?:number;readonly precision:"point"|"range"}
export interface TokenAnnotations {
  clockValue?: string;
  wholeHourOperand?:string;
  twelveHour?: true;
  periodWord?: PeriodWord;
  positiveCardinal?: CardinalWord;
  standingAbbreviation?: {readonly kind:"cadence"|"anchored-cadence";readonly descriptor:FrequencyDescriptor};
  eventTiming?: EventTiming;
  timingAbbreviation?: FrequencyDescriptor;
  dayOfWeek?: FhirDayOfWeek[];
  ordinalPosition?: {value:number;withinMonth:boolean;interval:boolean};
  /** Configured reference for a selected relative calendar, never a date of the weekday word itself. */
  calendarReference?:string;
  routeCandidates?: RouteMeaningCandidate[];
  /** Explicit route word, distinct from the default route of an Action head. */
  explicitRoute?: RouteSynonym;
  siteCandidates?: SiteMeaningCandidate[];
  prn?: true;
  connectorRoles?: ConnectorRole[];
  wordClasses?: TokenWordClass[];
}

export interface AnnotatedLexToken extends LexToken {
  grammarText?:string;
  annotations?: TokenAnnotations;
}

interface Lowerable {
  lower: string;
  annotations?: TokenAnnotations;
}

function normalizeMeaningKey(value: string): string {
  return value.toLowerCase().replace(/[.{}]/g, "");
}

function pushEnum<T extends string>(values: T[] | undefined, value: T): T[] {
  if (!values) {
    return [value];
  }
  if (!arrayIncludes(values, value)) {
    values.push(value);
  }
  return values;
}

function pushRouteCandidate(
  candidates: RouteMeaningCandidate[] | undefined,
  candidate: RouteMeaningCandidate
): RouteMeaningCandidate[] {
  if (!candidates) {
    return [candidate];
  }
  for (const existing of candidates) {
    if (existing.code === candidate.code && existing.text === candidate.text) {
      return candidates;
    }
  }
  candidates.push(candidate);
  return candidates;
}

export function expandDayMeaningRange(
  start: FhirDayOfWeek,
  end: FhirDayOfWeek
): FhirDayOfWeek[] {
  const startIndex = DAY_SEQUENCE.indexOf(start);
  const endIndex = DAY_SEQUENCE.indexOf(end);
  if (startIndex < 0 || endIndex < 0) {
    return [start, end];
  }
  if (startIndex <= endIndex) {
    return DAY_SEQUENCE.slice(startIndex, endIndex + 1);
  }
  return [...DAY_SEQUENCE.slice(startIndex), ...DAY_SEQUENCE.slice(0, endIndex + 1)];
}

export function resolveDayMeaning(tokenLower: string): FhirDayOfWeek[] | undefined {
  const normalized = normalizeMeaningKey(tokenLower);
  const direct = DAY_OF_WEEK_TOKENS[normalized];
  if (direct) {
    return [direct];
  }
  const grouped = DAY_GROUP_TOKENS[normalized];
  if (grouped) {
    return grouped.slice();
  }
  const rangeMatch = normalized.match(/^([^-–—~/]+)[-–—~/]([^-–—~/]+)$/);
  if (rangeMatch) {
    const startKey = rangeMatch[1].trim();
    const endKey = rangeMatch[2].trim();
    const start = DAY_OF_WEEK_TOKENS[startKey];
    const end = DAY_OF_WEEK_TOKENS[endKey];
    if (start && end) {
      return expandDayMeaningRange(start, end);
    }
  }
  const compactConnectorRange = normalized.match(DAY_RANGE_CONNECTOR_PATTERN);
  if (compactConnectorRange) {
    const startKey = compactConnectorRange[1].trim();
    const endKey = compactConnectorRange[3].trim();
    const start = DAY_OF_WEEK_TOKENS[startKey];
    const end = DAY_OF_WEEK_TOKENS[endKey];
    if (start && end) {
      return expandDayMeaningRange(start, end);
    }
  }
  return undefined;
}

export function annotateLexToken(token: LexToken, options?:Pick<ParseOptions,"routeMap"|"datePolicy">): AnnotatedLexToken {
  const normalized = normalizeMeaningKey(token.canonical ?? token.lower);
  let annotations: TokenAnnotations | undefined;

  const eventTiming = EVENT_TIMING_TOKENS[normalized];
  if (eventTiming) {
    annotations = annotations || {};
    annotations.eventTiming = eventTiming;
  }

  const timingAbbreviation = TIMING_ABBREVIATIONS[normalized];
  if (timingAbbreviation) {
    annotations = annotations || {};
    annotations.timingAbbreviation = timingAbbreviation;
  }

  const dayOfWeek = resolveDayMeaning(normalized);
  if (dayOfWeek) {
    annotations = annotations || {};
    annotations.dayOfWeek = dayOfWeek;
    if(options?.datePolicy?.referenceDate)annotations.calendarReference=options.datePolicy.referenceDate;
  }

  // Read each original temporal morphology once at the ordinary lexical
  // boundary. No neighbor, pending Action, schedule or grammar is consulted.
  const word=normalizeTokenLower(token);
  if(token.kind===LexKind.Ordinal){
    const value=parseInt(token.original,10);
    if(Number.isSafeInteger(value)&&value>0)(annotations??={}).ordinalPosition={value,withinMonth:value<=5,interval:value>1};
  }
  const wholeHour=wholeHourOperand(token);if(wholeHour)(annotations??={}).wholeHourOperand=wholeHour;
  const clock=parseClockToken(token);
  const hour=clock?Number(clock.value.slice(0,2)):token.value;
  if(clock)(annotations??={}).clockValue=clock.value;
  if(hour!==undefined&&hour>=1&&hour<=12&&(clock?!clock.explicitMeridiem:/^[0-9]{1,2}$/.test(word)&&!token.derived))
    (annotations??={}).twelveHour=true;
  const count=originalPositiveCardinal(token,word);
  if(count!==undefined)
    (annotations??={}).positiveCardinal={integer:true,n:count,precision:"point"};
  else if(token.low!==undefined&&token.low>0&&token.high!==undefined&&token.high>=token.low)
    (annotations??={}).positiveCardinal={integer:Number.isInteger(token.low)&&Number.isInteger(token.high),n:token.low,high:token.high,precision:"range"};
  const adverb=mapFrequencyAdverb(word),compact=adverb?undefined:compactIntervalParts(word);
  const periodUnit=adverb??(compact&&mapIntervalUnit(compact.unitSurface));
  if(periodUnit)(annotations??={}).periodWord={n:adverb?1:compact!.period,high:compact?.periodMax,unit:periodUnit,
    precision:compact?.periodMax===undefined?"point":"range"};
  const abbr=timingAbbreviation??TIMING_ABBREVIATIONS[word];
  if(abbr&&!adverb&&!compact&&!(EVENT_TIMING_TOKENS[word]&&abbr.frequency===undefined&&abbr.period===undefined))
    (annotations??={}).standingAbbreviation={kind:abbr.when?.length?"anchored-cadence":"cadence",descriptor:abbr};
  const routeSynonym = DEFAULT_ROUTE_SYNONYMS[normalized];
  if (routeSynonym) {
    annotations = annotations || {};
    annotations.routeCandidates = pushRouteCandidate(
      annotations.routeCandidates,
      {
        ...routeSynonym,
        source: "synonym"
      }
    );
  }

  // A caller's explicit token mapping overrides the registered route word.
  // A verb's route hint remains intrinsic to that verb, never a route adjunct.
  const bareRoute=routeSynonym??DEFAULT_ROUTE_SYNONYMS[normalizeMeaningKey(token.lower)];
  const explicit=options?.routeMap?.[token.original]??(options?.routeMap&&options.routeMap[normalizeTokenLower(token)])??bareRoute?.code;
  if(explicit){
    annotations??={};annotations.explicitRoute=bareRoute?.code===explicit?bareRoute:{code:explicit,text:ROUTE_TEXT[explicit]};
  }

  const administrationAction = resolveMedicationInstructionAction(normalized);
  const administrationRoute = administrationAction?.verbRouteHint;
  if (administrationAction?.administrationMethod?.code) {
    annotations = annotations || {};
    annotations.wordClasses = pushEnum(
      annotations.wordClasses,
      TokenWordClass.AdministrationVerb
    );
  }

  if (administrationRoute) {
    annotations = annotations || {};
    annotations.routeCandidates = pushRouteCandidate(
      annotations.routeCandidates,
      {
        code: administrationRoute,
        text: ROUTE_TEXT[administrationRoute],
        source: "verb"
      }
    );
  }

  const siteCandidates = TOKEN_SITE_CANDIDATES[normalized];
  if (siteCandidates) {
    annotations = annotations || {};
    annotations.siteCandidates = siteCandidates.slice();
  }

  if (normalized === "prn" || normalized === "needed") {
    annotations = annotations || {};
    annotations.prn = true;
  }

  if (CONNECTOR_WORDS.has(normalized) || normalized === "," || normalized === ";") {
    annotations = annotations || {};
    annotations.connectorRoles = pushEnum(
      annotations.connectorRoles,
      ConnectorRole.General
    );
  }

  if (SITE_ANCHOR_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.connectorRoles = pushEnum(
      annotations.connectorRoles,
      ConnectorRole.SiteAnchor
    );
  }

  if (SITE_LIST_CONNECTOR_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.connectorRoles = pushEnum(
      annotations.connectorRoles,
      ConnectorRole.SiteList
    );
  }

  if (MEAL_CONTEXT_CONNECTOR_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.connectorRoles = pushEnum(
      annotations.connectorRoles,
      ConnectorRole.MealContext
    );
  }

  if (DAY_RANGE_CONNECTOR_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.connectorRoles = pushEnum(
      annotations.connectorRoles,
      ConnectorRole.DayRange
    );
  }

  if (SITE_SURFACE_MODIFIER_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.wordClasses = pushEnum(
      annotations.wordClasses,
      TokenWordClass.SiteSurfaceModifier
    );
  }

  if (WORKFLOW_INSTRUCTION_WORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.wordClasses = pushEnum(
      annotations.wordClasses,
      TokenWordClass.WorkflowInstruction
    );
  }

  if (administrationAction?.applicationVerb) {
    annotations = annotations || {};
    annotations.wordClasses = pushEnum(
      annotations.wordClasses,
      TokenWordClass.ApplicationVerb
    );
  }

  if (COUNT_KEYWORDS.has(normalized)) {
    annotations = annotations || {};
    annotations.wordClasses = pushEnum(
      annotations.wordClasses,
      TokenWordClass.CountKeyword
    );
  }

  // Other certified source ports consume the same genuine normalized token
  // key directly, including at original connector runs of arbitrary length.
  return annotations?{...token,grammarText:word,annotations}:{...token,grammarText:word};
}

export function annotateLexTokens(tokens: LexToken[], options?:Pick<ParseOptions,"routeMap"|"datePolicy">): AnnotatedLexToken[] {
  return tokens.map((token) => annotateLexToken(token, options));
}

export function hasConnectorRole(
  token: AnnotatedLexToken | undefined,
  role: ConnectorRole
): boolean {
  return Boolean(token?.annotations?.connectorRoles && arrayIncludes(token.annotations.connectorRoles, role));
}

export function hasTokenWordClass(
  token: AnnotatedLexToken | undefined,
  wordClass: TokenWordClass
): boolean {
  return Boolean(token?.annotations?.wordClasses && arrayIncludes(token.annotations.wordClasses, wordClass));
}

export function hasDayOfWeekMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.dayOfWeek) {
    return true;
  }
  return Boolean(token && resolveDayMeaning(token.lower));
}

export function getDayOfWeekMeaning(
  token: Lowerable | undefined
): FhirDayOfWeek[] | undefined {
  if (token?.annotations?.dayOfWeek) {
    return token.annotations.dayOfWeek.slice();
  }
  if (!token) {
    return undefined;
  }
  return resolveDayMeaning(token.lower);
}

export function hasEventTimingMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.eventTiming) {
    return true;
  }
  return Boolean(token && EVENT_TIMING_TOKENS[normalizeMeaningKey(token.lower)]);
}

export function getEventTimingMeaning(
  token: Lowerable | undefined
): EventTiming | undefined {
  if (token?.annotations?.eventTiming) {
    return token.annotations.eventTiming;
  }
  if (!token) {
    return undefined;
  }
  return EVENT_TIMING_TOKENS[normalizeMeaningKey(token.lower)];
}

export function hasTimingAbbreviationMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.timingAbbreviation) {
    return true;
  }
  return Boolean(token && TIMING_ABBREVIATIONS[normalizeMeaningKey(token.lower)]);
}

export function getTimingAbbreviationMeaning(
  token: Lowerable | undefined
): FrequencyDescriptor | undefined {
  if (token?.annotations?.timingAbbreviation) {
    return token.annotations.timingAbbreviation;
  }
  if (!token) {
    return undefined;
  }
  return TIMING_ABBREVIATIONS[normalizeMeaningKey(token.lower)];
}

export function hasRouteMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.routeCandidates?.length) {
    return true;
  }
  return Boolean(token && DEFAULT_ROUTE_SYNONYMS[normalizeMeaningKey(token.lower)]);
}

export function getRouteMeaning(
  token: Lowerable | undefined
): RouteMeaningCandidate | undefined {
  if (token?.annotations?.routeCandidates?.length) {
    return token.annotations.routeCandidates[0];
  }
  if (!token) {
    return undefined;
  }
  const synonym = DEFAULT_ROUTE_SYNONYMS[normalizeMeaningKey(token.lower)];
  return synonym
    ? {
        ...synonym,
        source: "synonym"
      }
    : undefined;
}

export function hasSiteMeaningCandidate(token: Lowerable | undefined): boolean {
  if (token?.annotations?.siteCandidates?.length) {
    return true;
  }
  return Boolean(token && TOKEN_SITE_CANDIDATES[normalizeMeaningKey(token.lower)]);
}

export function getSiteMeaningCandidates(
  token: Lowerable | undefined
): SiteMeaningCandidate[] | undefined {
  if (token?.annotations?.siteCandidates?.length) {
    return token.annotations.siteCandidates.slice();
  }
  if (!token) {
    return undefined;
  }
  const candidates = TOKEN_SITE_CANDIDATES[normalizeMeaningKey(token.lower)];
  return candidates ? candidates.slice() : undefined;
}

export function getPrimarySiteMeaningCandidate(
  token: Lowerable | undefined
): SiteMeaningCandidate | undefined {
  const candidates = getSiteMeaningCandidates(token);
  return candidates && candidates.length > 0 ? candidates[0] : undefined;
}

export function hasPrnMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.prn) {
    return true;
  }
  if (!token) {
    return false;
  }
  const normalized = normalizeMeaningKey(token.lower);
  return normalized === "prn" || normalized === "needed";
}

export function hasConnectorMeaning(token: Lowerable | undefined): boolean {
  if (token?.annotations?.connectorRoles?.length) {
    return true;
  }
  if (!token) {
    return false;
  }
  const normalized = normalizeMeaningKey(token.lower);
  return CONNECTOR_WORDS.has(normalized) || normalized === "," || normalized === ";";
}

export function isSiteAnchorWord(word: string): boolean {
  return SITE_ANCHOR_WORDS.has(normalizeMeaningKey(word));
}

export function isSiteListConnectorWord(word: string): boolean {
  return SITE_LIST_CONNECTOR_WORDS.has(normalizeMeaningKey(word));
}

export function isSiteSurfaceModifierWord(word: string): boolean {
  return SITE_SURFACE_MODIFIER_WORDS.has(normalizeMeaningKey(word));
}

export function isWorkflowInstructionWord(word: string): boolean {
  return WORKFLOW_INSTRUCTION_WORDS.has(normalizeMeaningKey(word));
}

export function isApplicationVerbWord(word: string): boolean {
  return resolveMedicationInstructionAction(normalizeMeaningKey(word))?.applicationVerb === true;
}

export function isAdministrationVerbWord(word: string): boolean {
  return Boolean(resolveMedicationInstructionAction(normalizeMeaningKey(word))?.administrationMethod?.code);
}

export function isCountKeywordWord(word: string): boolean {
  return COUNT_KEYWORDS.has(normalizeMeaningKey(word));
}

export function isMealContextConnectorWord(word: string): boolean {
  return MEAL_CONTEXT_CONNECTOR_WORDS.has(normalizeMeaningKey(word));
}

export function isDayRangeConnectorWord(word: string): boolean {
  return DAY_RANGE_CONNECTOR_WORDS.has(normalizeMeaningKey(word));
}
