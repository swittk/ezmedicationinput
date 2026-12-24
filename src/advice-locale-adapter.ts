import {measurementOperatorMeanings,measurementOperatorPattern,measurementUnitPattern} from "./comparison-vocabulary";
import {stockStateMorphology,stockAbsenceForms,stockNegativePrefix,stockAbsentStateName} from "./condition-state-vocabulary";
import {finiteGuardCompatibility,explicitGuardExpression,unlessExpression,bareGuardGroups,registeredGuardSurfaces,type ConditionMarkerSurface} from "./condition-guard-vocabulary";
import { hasRegisteredInstructionActionWording } from "./instruction-locale-providers";
import { changeProvider } from "./native-callbacks";
import { stockLetterClass } from "./unicode-patterns";
import { thaiNegatedModalityPrefix } from "./instruction-action-locale-adapter";
import meaningVocabulary from "./lexer/meaning-terminology.json";
import lexicalSource, {
  medicationConditionLexicon as fixedLexicalMedicationConditionLexicon,
  circumstantialConditionLeads as fixedLexicalCircumstantialConditionLeads,
  cycleDayCue as fixedLexicalCycleDayCue,
  calendarExclusionCue as fixedLexicalCalendarExclusionCue,
  calendarWeekdayLexemes as fixedLexicalCalendarWeekdayLexemes,
  calendarDayListConnectors as fixedLexicalCalendarDayListConnectors,
  calendarUniversalDayQuantifiers as fixedLexicalCalendarUniversalDayQuantifiers,
  calendarExclusionDayHeads as fixedLexicalCalendarExclusionDayHeads
} from "./hpsg/lexical-classes.json";
import type { MedicationConditionLexicalFeatures } from "./medication-condition";
import { baseLanguageTag } from "./localization";
import {
  type FhirDayOfWeek,
  AdviceFrame,
  AdviceModality,
  AdvicePolarity
} from "./types";

/** Compile the stock single-character left boundary on engines predating
 * lookbehind. The fallback scans the same alternatives and returns the exact
 * authored match and offset. Provider expressions keep their native behavior. */
function weekdayPattern(pattern: { source: string; flags: string; excludedLeftClass?: string }): RegExp {
  if (!pattern.excludedLeftClass) return new RegExp(pattern.source, pattern.flags);
  try { return new RegExp(pattern.source, pattern.flags); } catch {
    const boundary = "(?<!" + pattern.excludedLeftClass + ")";
    const regex = new RegExp(pattern.source.replace(boundary, "()"), pattern.flags);
    const excluded = new RegExp(pattern.excludedLeftClass + "$", "u");
    regex.exec = function(source: string) {
      let match: RegExpExecArray | null;
      while ((match = RegExp.prototype.exec.call(this, source))) {
        if (match[1] !== undefined && match.index && excluded.test(source.charAt(match.index - 1))) {
          this.lastIndex = match.index + 1;
          continue;
        }
        match.length = 1;
        return match;
      }
      return null;
    };
    return regex;
  }
}
// The existing unit grammar captures neutral symbols separately from authored words.
// Whole-field matching preserves added qualifications as translation obligations.
const MEASUREMENT_UNIT_WORDING = new RegExp(
  "^" + measurementUnitPattern + "$", "iu"
);
export function isRegisteredMeasurementUnitSymbol(unit: string): boolean {
  return unit === "mm[Hg]" || Boolean(MEASUREMENT_UNIT_WORDING.exec(unit)?.[1]);
}

export interface AdviceLocaleRealizationInput {
  frame: AdviceFrame;
  predicate: string;
  realizerProfile: string;
  argText?: string;
  modalityText?: string;
  relationText?: string;
  /** Complete wording from the selected typed action. Stock realization keeps
   * its argument roles and relations; registered providers may replace it. */
  typedText?: string;
}

export interface AdviceLocaleAdapter {
  locale: string;
  medicationConditions?: MedicationConditionLexicalFeatures;
  referentIdentity?(text: string): string;
  siteCoordination?(text: string): { left: string; right: string; connector: string } | undefined;
  realizeModality(modality: AdviceModality | undefined): string | undefined;
  siteArgument(text: string): string;
  joinArguments(texts: string[]): string | undefined;
  realize(input: AdviceLocaleRealizationInput): string;
  finalize(text: string): string;
}

/** One lexical match owns no shared cursor. Sticky providers keep their
 * selected-origin anchoring without making later calls depend on lastIndex. */
function singleConditionMatch(pattern: RegExp): RegExp {
  if (!pattern.global && !pattern.sticky) return pattern;
  const single = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  if (single.sticky) {
    // Keep the provider's multiline semantics and selected origin. The owned
    // matcher uses the native operation with a fresh cursor for each single use.
    single.exec = source => {
      single.lastIndex = 0;
      const match = RegExp.prototype.exec.call(single, source);
      single.lastIndex = 0;
      return match;
    };
  }
  return single;
}

const ADAPTERS = new Map<string, AdviceLocaleAdapter>();
const STOCK_WORDING_ADAPTERS = new Map<string, AdviceLocaleAdapter>();
let adapterRevision = 0;
/** Revision of the registered lexical capabilities used by derived caches. */
export function adviceLocaleAdapterRevision(): number {
  return adapterRevision;
}

export function registerAdviceLocaleAdapter(adapter: AdviceLocaleAdapter): void {
  changeProvider();
  const locale = baseLanguageTag(adapter.locale) ?? adapter.locale.toLowerCase();
  // Recognition capabilities survive an adapter that only replaces wording.
  const previous = ADAPTERS.get(locale);
  let medicationConditions = adapter.medicationConditions ?? previous?.medicationConditions;
  if (adapter.medicationConditions) {
    const features = adapter.medicationConditions;
    const calendar = features.calendar;
    medicationConditions = {
      ...features,
      operators: features.operators.map(entry => ({ ...entry, pattern: singleConditionMatch(entry.pattern) })),
      stateLeads: features.stateLeads.map(singleConditionMatch),
      registeredStateLeads: features.registeredStateLeads?.map(singleConditionMatch),
      activityConcernLead: features.activityConcernLead && singleConditionMatch(features.activityConcernLead),
      activityConcernTail: features.activityConcernTail && singleConditionMatch(features.activityConcernTail),
      boundaries: {
        frontedLead: singleConditionMatch(features.boundaries.frontedLead),
        alternative: singleConditionMatch(features.boundaries.alternative),
        noDoseConsequent: singleConditionMatch(features.boundaries.noDoseConsequent)
      },
      measurementCopula: singleConditionMatch(features.measurementCopula),
      stateNoise: singleConditionMatch(features.stateNoise),
      approvalPredicate: singleConditionMatch(features.approvalPredicate),
      negationPrefix: singleConditionMatch(features.negationPrefix),
      unlessLead: singleConditionMatch(features.unlessLead),
      disjunction: singleConditionMatch(features.disjunction),
      tokenCue: singleConditionMatch(features.tokenCue),
      sourceCue: singleConditionMatch(features.sourceCue),
      guardLead: singleConditionMatch(features.guardLead),
      intervalEligibilityLead: features.intervalEligibilityLead && singleConditionMatch(features.intervalEligibilityLead),
      numericGuard: singleConditionMatch(features.numericGuard),
      contextDayGuard: singleConditionMatch(features.contextDayGuard),
      contextDayNominal: singleConditionMatch(features.contextDayNominal),
      measurement: singleConditionMatch(features.measurement),
      headlessMeasurement: singleConditionMatch(features.headlessMeasurement),
      measurementOperandPrefix: features.measurementOperandPrefix &&
        singleConditionMatch(features.measurementOperandPrefix),
      measurementChange: singleConditionMatch(features.measurementChange),
      observationWindow: singleConditionMatch(features.observationWindow),
      circumstantialGuard: singleConditionMatch(features.circumstantialGuard),
      circumstantialCue: features.circumstantialCue && singleConditionMatch(features.circumstantialCue),
      bareLead: singleConditionMatch(features.bareLead),
      // Calendar payload matching preserves its selected-origin sticky contract.
      // Admission uses separate views of that same provider expression; connector
      // and comparison enumerators retain their existing global scan semantics.
      calendar: {
        ...calendar,
        cue: calendar.cue.global || calendar.cue.sticky
          ? new RegExp(calendar.cue.source, calendar.cue.flags.replace("g", "")) : calendar.cue,
        sourceCue: new RegExp(calendar.cue.source, calendar.cue.flags.replace(/[gy]/g, "")),
        startCue: new RegExp("^(?:" + calendar.cue.source + ")", calendar.cue.flags.replace(/[gy]/g, "")),
        cycle: calendar.cycle && {
          ...calendar.cycle,
          cue: calendar.cycle.cue.global || calendar.cycle.cue.sticky
            ? new RegExp(calendar.cycle.cue.source, calendar.cycle.cue.flags.replace(/[gy]/g, ""))
            : calendar.cycle.cue,
          startLead: singleConditionMatch(calendar.cycle.startLead),
          repeatCount: singleConditionMatch(calendar.cycle.repeatCount),
          treatmentMaximum: calendar.cycle.treatmentMaximum && {
            ...calendar.cycle.treatmentMaximum,
            cue: singleConditionMatch(calendar.cycle.treatmentMaximum.cue)
          }
        }
      }
    };
    if(features.finiteGuardSurfaces){
      const rows=Object.freeze(features.finiteGuardSurfaces.map(r=>Object.freeze({...r})));
      Object.assign(medicationConditions,finiteGuardCompatibility(rows),{finiteGuardSurfaces:rows});
    }
    if (stockAspectLexicons.has(features)) stockAspectLexicons.add(medicationConditions);
  }
  ADAPTERS.set(locale, { ...adapter, locale,
    medicationConditions,
    referentIdentity: adapter.referentIdentity ?? previous?.referentIdentity,
    siteCoordination: adapter.siteCoordination ?? previous?.siteCoordination
  });
  adapterRevision++;
}

export function getAdviceLocaleAdapter(locale: string): AdviceLocaleAdapter {
  const key = baseLanguageTag(locale) ?? locale.toLowerCase();
  return ADAPTERS.get(key) ?? ADAPTERS.get("en")!;
}

/** Canonical instruction labels use the reference locale. The caller may
 * supply different wording for the selected Action and its complement. */
export function hasRegisteredReferenceWording(negated: boolean): boolean {
  return hasRegisteredInstructionActionWording("en", negated) || hasRegisteredAdviceWording("en");
}

/** A registered wording provider keeps its complete advice realization even
 * when typed graph facts can supply the stock default. Recognition-only
 * registration does not replace that default; no callback runs for this test. */
export function hasRegisteredAdviceWording(locale: string,
  hook?: "realize" | "realizeModality" | "siteArgument" | "joinArguments" | "finalize"): boolean {
  const adapter = getAdviceLocaleAdapter(locale);
  const stock = STOCK_WORDING_ADAPTERS.get(adapter.locale) ?? STOCK_WORDING_ADAPTERS.get("en")!;
  return (hook ? adapter[hook] !== stock[hook] :
    adapter.realize !== stock.realize || adapter.realizeModality !== stock.realizeModality ||
    adapter.siteArgument !== stock.siteArgument || adapter.joinArguments !== stock.joinArguments ||
    adapter.finalize !== stock.finalize);
}

/** Stock wording is used only to recognize an unchanged materialized label. */
export function getDefaultAdviceLocaleAdapter(locale: string): AdviceLocaleAdapter {
  const adapter = getAdviceLocaleAdapter(locale);
  return STOCK_WORDING_ADAPTERS.get(adapter.locale) ?? STOCK_WORDING_ADAPTERS.get("en")!;
}

/** Recognize a connector independently of the languages of its two nouns. */
export function matchAdviceSiteCoordination(text: string, locale: string): ReturnType<NonNullable<AdviceLocaleAdapter["siteCoordination"]>> {
  const preferred = getAdviceLocaleAdapter(locale);
  const direct = preferred.siteCoordination?.(text);
  if (direct) return direct;
  for (const adapter of ADAPTERS.values()) {
    if (adapter === preferred) continue;
    const match = adapter.siteCoordination?.(text);
    if (match) return match;
  }
  return undefined;
}

/** Clause admission consumes registered lexical cues independently of the
 * language selected for rendering; registration owns matcher cursor semantics. */
export function isAdviceConditionCue(text: string): boolean {
  for (const adapter of ADAPTERS.values()) {
    const features = adapter.medicationConditions;
    if (features?.tokenCue.test(text) || features?.calendar.startCue?.test(text)) return true;
  }
  return false;
}

function capitalizeSentence(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

const CYCLE_WORDS = lexicalSource.cycleWords;
const CYCLE_DAY_LIST = `${CYCLE_WORDS.dayPart}(?:${CYCLE_WORDS.listSeparator}${CYCLE_WORDS.dayPart})*`;
const CYCLE_NAMED_DAY_LEAD = `(?:${CYCLE_WORDS.startLead}\\s+)?(?:\\bon\\s+)?${CYCLE_WORDS.name}\\s+days?\\s+`;
const MENSTRUAL_CYCLE_NAME = String.raw`(?:\bmenstrual\s+cycle\b|รอบ(?:ประจำ)?เดือน)`;
const MENSTRUAL_CYCLE_CUE = new RegExp(MENSTRUAL_CYCLE_NAME, "iu");
const CYCLE_ORDINAL_START = /^(?:starting\b|from\b|เริ่ม|ตั้งแต่)/iu;
const CYCLE_DAY_FRAME = `(?:(${CYCLE_NAMED_DAY_LEAD})|${CYCLE_WORDS.dayLead})(${CYCLE_DAY_LIST})(?:\\s+(?:of\\s+)?${CYCLE_WORDS.periodLead}(\\d{1,3})\\s*[-–]?\\s*${CYCLE_WORDS.periodUnit}(?:\\s+cycles?\\b)?)?(\\s+of\\s+(?:the\\s+)?${CYCLE_WORDS.name}|\\s*ของ\\s*รอบ(?:ประจำ)?เดือน)?`;
const CYCLE_TREATMENT_MAXIMUM_FRAME = String.raw`(?:\b(?:do\s+not\s+(?:take|use)\s+(?:for\s+)?(?:more\s+than|longer\s+than)|(?:for\s+)?(?:no\s+more\s+than|at\s+most|maximum(?:\s+of)?))\s+|(?:ห้าม(?:รับประทาน|กิน|ใช้)(?:ยา)?\s*เกิน|ไม่\s*เกิน|สูงสุด)\s*)(\d{1,3})\s*(?:days?\s+(?:per|in\s+each)\s+(?:(?:the|a)\s+)?|วัน\s*(?:ต่อ|ในแต่ละ)\s*)(${MENSTRUAL_CYCLE_NAME})`;

// Track the lexical capability separately from the exposed advice
// receiver. Only a lexicon with the stock predicate morphology inherits it.
const stockAspectLexicons = new WeakSet<MedicationConditionLexicalFeatures>();
export function sharedStateName(
  lexicon: MedicationConditionLexicalFeatures, subject: string, suffix: string
): string {
  if (!stockAspectLexicons.has(lexicon)) return subject + suffix;
  const plural = /\b[a-z]+s$/iu.test(subject) &&
    !/(?:ss|us|is)$/iu.test(subject) &&
    !/\b(?:gas|diabetes|herpes|measles|mumps|rabies|news)$/iu.test(subject);
  return subject + suffix.replace(/^ (persist|continue|remain|worsen|get)s?\b/iu,
    (_, verb) => " " + verb + (plural ? "" : "s"));
}

// A constrained predicate can only match where its lexical head matches.
// Record the actual compiled expressions so a provider replacing either
// predicate or the head always retains its own recognition semantics.
const requiredGuardHeads = new WeakMap<RegExp, RegExp>();
export function guardPredicatesShareBareHead(features: MedicationConditionLexicalFeatures): boolean {
  return requiredGuardHeads.get(features.numericGuard) === features.bareLead &&
    requiredGuardHeads.get(features.contextDayGuard) === features.bareLead;
}

const STOCK_MEDICATION_CONDITIONS: MedicationConditionLexicalFeatures = (() => {
const conditionLexicon = fixedLexicalMedicationConditionLexicon;
const OPERATOR_MEANINGS=measurementOperatorMeanings;
const STATE_LEADS=stockStateMorphology.stateLeads;
const REGISTERED_STATE_LEADS=stockStateMorphology.registeredStateLeads;
const MEASUREMENT_COPULA = new RegExp(conditionLexicon.measurementCopula, "iu");
const STATE_NOISE = new RegExp(conditionLexicon.stateNoise, "iu");
const APPROVAL_PREDICATE = new RegExp(conditionLexicon.approvalPredicate, "u");
const NEGATION_PREFIX = stockNegativePrefix;
const UNLESS_LEAD = new RegExp(unlessExpression, "iu");
const CONDITION_DISJUNCTION = new RegExp(conditionLexicon.disjunction, "iu");
const MEDICATION_GUARD_TOKEN_CUE = new RegExp(conditionLexicon.tokenCue, "iu");

// Bare "if" is a guard when its clause contains an explicit numeric
// measurement comparison. Bare "if pain" retains the existing PRN grammar.
const GUARD_LEAD = new RegExp(explicitGuardExpression, "iu");
// A no-dose consequent may be followed by another coordinated instruction.
// Only the hold/skip constituent belongs to the guard's source ownership;
// later advice remains available to the shared procedural grammar.
const OTHERWISE_HOLD = new RegExp(conditionLexicon.otherwiseHold, "iu");
const NUMBER = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`;
const OPERATOR = measurementOperatorPattern;
// The guard lead and its measurement daughter share one comparison grammar.
// Otherwise a valid operator (e.g. "under") can be consumed as mere advice.
// A PRN lead cannot borrow a comparison from a later registered guard.
const bareLead = bareGuardGroups.map(entry => entry.lead).join("|");
const BARE_CONDITIONAL_LEAD = new RegExp(bareLead, "iu");
const GUARD_BOUNDARY = `(?:${explicitGuardExpression}|${bareLead})`;
const NUMERIC_IF_GUARD = new RegExp(
  String.raw`(?:${bareLead})(?=(?:(?!${GUARD_BOUNDARY})[^,;])*?(?:${OPERATOR}|${conditionLexicon.changeLead})\s*${NUMBER})`, "iu"
);
// Qualified day membership (e.g. a named treatment/work day) is a
// context-dependent condition, not a recurrence or a symptom PRN phrase.
// The caller supplies membership; this lexical constituent invents no dates.
// Daily recurrence is not a named calendar-day condition. This applies
// regardless of whether a PRN reason precedes the cadence ("if pain each day").
const contextDay = bareGuardGroups.map(entry => entry.lead + "(?=" + entry.contextDayAhead + ")").join("|");
const CONTEXT_DAY_IF_GUARD = new RegExp(stockLetterClass(contextDay), "iu");
requiredGuardHeads.set(NUMERIC_IF_GUARD, BARE_CONDITIONAL_LEAD);
requiredGuardHeads.set(CONTEXT_DAY_IF_GUARD, BARE_CONDITIONAL_LEAD);
const CONTEXT_DAY_NOMINAL = new RegExp(stockLetterClass(conditionLexicon.contextDayNominal), "iu");
const MEASUREMENT_UNIT = measurementUnitPattern;
const MEASUREMENT = new RegExp(`^(.+?)\\s*(${OPERATOR})\\s*(${NUMBER})\\s*(${MEASUREMENT_UNIT})?$`, "iu");
const MEASUREMENT_OPERAND = `^(${OPERATOR})\\s*(${NUMBER})\\s*(${MEASUREMENT_UNIT})?`;
const HEADLESS_MEASUREMENT = new RegExp(MEASUREMENT_OPERAND + "$", "iu");
const MEASUREMENT_OPERAND_PREFIX = new RegExp(MEASUREMENT_OPERAND, "iu");
// A change observation and its lookback duration are one conditional
// constituent, not an administration amount followed by a treatment course.
const MEASUREMENT_CHANGE = new RegExp(
  String.raw`^(.+?)\s+${conditionLexicon.changeLead}\s*${NUMBER}\s*${MEASUREMENT_UNIT}$`, "iu"
);
const OBSERVATION_WINDOW = new RegExp(
  String.raw`^(.+?)\s+(?:${conditionLexicon.observationLeadWords.join("|")})\s+${NUMBER}\s*${conditionLexicon.observationUnits}$`, "iu"
);
const ALTERNATE_CUE = new RegExp(conditionLexicon.alternative, "iu");

const CIRCUMSTANTIAL_GUARD_LEAD = new RegExp(
  "\\b(?:" + fixedLexicalCircumstantialConditionLeads.map(parts => parts.join("\\s+")).join("|") + ")\\s+", "iu"
);

  return {
    countedAdviceSituation(source) {
      const en = source.match(/^\s*(?:you\s+)?(?:miss(?:ed)?|forget)\s+(?:(at least)\s+)?(\d+|one|two|three)(\s+or\s+more)?\s+(?:(consecutive)\s+)?(contraceptive pills?|hormone tablets?|hormonal pills?|doses?)\b/iu);
      if (en) {
        const value = ({one:1,two:2,three:3} as Record<string,number>)[en[2].toLowerCase()] ?? Number(en[2]);
        if (!Number.isSafeInteger(value) || value<1) return undefined;
        const target = en[5].toLowerCase();
        return {end:en[0].length,conceptId:target.startsWith("contraceptive") ? "missed-contraceptive-pill" :
          target.startsWith("hormon") ? "missed-hormone-tablet" : "missed-medication-dose",
          count:value,unit:target.startsWith("dose")?"dose":"tab",...(en[1]||en[3]?{comparator:">=" as const}:{}),...(en[4]?{consecutive:true as const}:{})};
      }
      const th = source.match(/^\s*ลืม(?:กิน|รับประทาน|ใช้)?\s*(ยาเม็ดฮอร์โมน|ยาเม็ดคุมกำเนิด|ยาคุมกำเนิด|ยาคุม|ยา)\s*(ตั้งแต่|อย่างน้อย)?\s*(\d+)\s*(เม็ด|ครั้ง)(ขึ้นไป)?\s*(ติดต่อกัน)?/u);
      if (!th) return undefined;
      const value=Number(th[3]);
      if (!Number.isSafeInteger(value)||value<1 || (th[1]==="ยา")!==(th[4]==="ครั้ง")) return undefined;
      return {end:th[0].length,conceptId:th[1]==="ยาเม็ดฮอร์โมน" ? "missed-hormone-tablet" :
        th[1]==="ยา" ? "missed-medication-dose" : "missed-contraceptive-pill",
        count:value,unit:th[4]==="ครั้ง"?"dose":"tab",...(th[2]||th[5]?{comparator:">=" as const}:{}),...(th[6]?{consecutive:true as const}:{})};
    },
    operators: OPERATOR_MEANINGS,
    comparisonOperator: new RegExp(OPERATOR, "giu"),
    stateLeads: STATE_LEADS,
    stateAbsence:stockAbsenceForms,
    absentStateName:stockAbsentStateName,
    registeredStateLeads: REGISTERED_STATE_LEADS,
    measurementCopula: MEASUREMENT_COPULA,
    stateNoise: STATE_NOISE,
    approvalPredicate: APPROVAL_PREDICATE,
    negationPrefix: NEGATION_PREFIX,
    unlessLead: UNLESS_LEAD,
    disjunction: CONDITION_DISJUNCTION,
    tokenCue: MEDICATION_GUARD_TOKEN_CUE,
    sourceCue: new RegExp(conditionLexicon.sourceCue, "iu"),
    calendar: {
      cycle: { cue: new RegExp(fixedLexicalCycleDayCue + "|" + MENSTRUAL_CYCLE_NAME, "iu"), frame: CYCLE_DAY_FRAME,
        startLead: new RegExp(`^\\s+${CYCLE_WORDS.startLead}\\s*`, "iu"),
        repeatCount: new RegExp(`^${CYCLE_WORDS.repeatCount}`, "iu"),
        dayPart: CYCLE_WORDS.dayPart,
        identifyNamedCycle(surface) {
          if (MENSTRUAL_CYCLE_CUE.test(surface))
            return { conceptId: "menstrual-cycle", startsOnDay: CYCLE_ORDINAL_START.test(surface) };
        },
        treatmentMaximum: { cue: MENSTRUAL_CYCLE_CUE, frame: CYCLE_TREATMENT_MAXIMUM_FRAME, governor: String.raw`ใช้\s*` },
        dayOneDefinitions: [{
          frame: String.raw`(?:\bcount\s+(?:the\s+)?first\s+day\s+of\s+(?:menstruation|menstrual\s+bleeding|(?:your|the)\s+period)\s+as\s+day\s*1\b|\bday\s*1\s+(?:is|means)\s+(?:the\s+)?first\s+day\s+of\s+(?:menstruation|menstrual\s+bleeding|(?:your|the)\s+period)\b|นับ\s*วันแรกที่\s*(?:มี\s*)?ประจำเดือน(?:เริ่มมา|มา)?\s*เป็น\s*วันที่\s*1(?!\d))`,
          cycleConceptId: "menstrual-cycle",
          eventConceptId: "menstrual-cycle-onset-anchor"
        }]
      },
      cue: new RegExp(fixedLexicalCalendarExclusionCue, "iu"),
      weekdays: fixedLexicalCalendarWeekdayLexemes.map(entry => ({
        day: entry.day as FhirDayOfWeek,
        patterns: entry.exclusionPatterns.map(weekdayPattern)
      })),
      groups: (Object.keys(meaningVocabulary.dayGroups) as Array<keyof typeof meaningVocabulary.dayGroups>).map(form => ({
        pattern: new RegExp((/^[a-z]/iu.test(form) ? "\\b" : "") +
          form.replace(/[.*+?^$(){}|[\]\\]/gu, "\\$&") + (/[a-z]$/iu.test(form) ? "\\b" : ""), "giu"),
        days: meaningVocabulary.dayGroups[form] as FhirDayOfWeek[]
      })),
      connectors: new RegExp(fixedLexicalCalendarDayListConnectors, "giu"),
      universalQuantifiers: new Set(fixedLexicalCalendarUniversalDayQuantifiers),
      dayHeads: new Set(fixedLexicalCalendarExclusionDayHeads)
    },
    guardLead: GUARD_LEAD,
    intervalEligibilityLead: /^(?:only\s+(?:during|when)\b|เฉพาะ(?:ช่วงที่|ในช่วงที่|วันที่))/iu,
    numericGuard: NUMERIC_IF_GUARD,
    contextDayGuard: CONTEXT_DAY_IF_GUARD,
    contextDayNominal: CONTEXT_DAY_NOMINAL,
    measurement: MEASUREMENT,
    headlessMeasurement: HEADLESS_MEASUREMENT,
    measurementOperandPrefix: MEASUREMENT_OPERAND_PREFIX,
    measurementChange: MEASUREMENT_CHANGE,
    observationWindow: OBSERVATION_WINDOW,
    circumstantialGuard: CIRCUMSTANTIAL_GUARD_LEAD,
    circumstantialCue: new RegExp(
      "^(?:" + [...new Set(fixedLexicalCircumstantialConditionLeads.map(parts => parts[0]))].join("|") + ")$", "iu"
    ),
    bareLead: BARE_CONDITIONAL_LEAD,
    connectors: new RegExp(conditionLexicon.connectors, "giu"),
    boundaries: { frontedLead: new RegExp("^\\s*(?:" + GUARD_LEAD.source + ")", GUARD_LEAD.flags),
      alternative: ALTERNATE_CUE, noDoseConsequent: OTHERWISE_HOLD }
  };
})();

/** A caller replacing raw expression semantics cannot implicitly inherit a
 * certificate for the stock terms. An explicitly registered finite spelling
 * inventory may instead be supplied by that locale. */
export function finiteConditionGuardSurfaces(features:MedicationConditionLexicalFeatures):readonly ConditionMarkerSurface[]|undefined{
 if(features.finiteGuardSurfaces)return features.finiteGuardSurfaces;
 const stock=STOCK_MEDICATION_CONDITIONS;
 return features.guardLead===stock.guardLead && features.unlessLead===stock.unlessLead &&
  features.bareLead===stock.bareLead && features.circumstantialGuard===stock.circumstantialGuard &&
  features.numericGuard===stock.numericGuard && features.contextDayGuard===stock.contextDayGuard?registeredGuardSurfaces:undefined;
}

/** A finite observation registration is never inferred from one successful
 * sample of an arbitrary caller-supplied expression. */
export function hasStockObservationSyntax(f:MedicationConditionLexicalFeatures):boolean{
 const s=STOCK_MEDICATION_CONDITIONS;
 return f.measurement===s.measurement&&f.headlessMeasurement===s.headlessMeasurement&&
   f.measurementCopula===s.measurementCopula&&f.measurementChange===s.measurementChange&&
   f.observationWindow===s.observationWindow&&f.operators.length===s.operators.length&&
   f.operators.every((v,i)=>v.operation===s.operators[i].operation&&v.pattern===s.operators[i].pattern);
}
// Stock clinical terminology is bilingual even when the output language is
// explicit. An untranslatable source pronoun must not become an unknown drug
// name merely because its original wording appears on the other locale's label.
const stockMedicationTargetReferences=new Map([
 ["it",{en:"it",th:"ยานี้"}],["ยานี้",{en:"this medication",th:"ยานี้"}]
]);
const EN_MODALITY: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "May",
  [AdviceModality.Can]: "Can",
  [AdviceModality.Might]: "Might",
  [AdviceModality.Could]: "Could",
  [AdviceModality.Should]: "Should",
  [AdviceModality.Must]: "Must",
  [AdviceModality.Need]: "Need to"
};

const EN_ADAPTER: AdviceLocaleAdapter = {
  locale: "en",
  medicationConditions: {
    ...STOCK_MEDICATION_CONDITIONS,
    absentStateName:text=>stockAbsentStateName(text.replace(/^(?:only\s+if|if)\s+/iu,"")),
    qualifiesFindingWording(text, finding) {
      const phrase = text.trim().toLowerCase(), nominal = finding.trim().toLowerCase();
      const start = nominal ? phrase.indexOf(nominal) : -1, end = start + nominal.length;
      return start >= 0 && (start > 0 || end < phrase.length) &&
        (start === 0 || !/[\p{L}\p{N}_]/u.test(phrase[start - 1])) &&
        (end === phrase.length || !/[\p{L}\p{N}_]/u.test(phrase[end]));
    },
    medicationTargetReferences: stockMedicationTargetReferences,
    activityConcernLead: /^(?:(?:you\s+)?have\s+|having\s+)?(?:trouble|difficulty)\s+(?:with\s+)?/iu
  },
  referentIdentity: text => text.replace(/^(?:the|an?|some)\s+/u, ""),
  siteCoordination(text) {
    const match = text.match(/^(.+?)\s+(and|or)\s+(.+)$/iu);
    return match ? { left: match[1], right: match[3], connector: match[2].toLowerCase() } : undefined;
  },
  realizeModality(modality) { return modality ? EN_MODALITY[modality] ?? capitalizeSentence(modality) : undefined; },
  siteArgument(text) { return text; },
  joinArguments(texts) {
    if (!texts.length) return undefined;
    if (texts.length === 1) return texts[0];
    if (texts.length === 2) return `${texts[0]} and ${texts[1]}`;
    return `${texts.slice(0, -1).join(", ")} and ${texts[texts.length - 1]}`;
  },
  realize({ frame, predicate, realizerProfile, argText, modalityText, relationText, typedText }) {
    if (typedText !== undefined) return typedText;
    if (frame.polarity === AdvicePolarity.Negate) {
      const prefix = frame.modality === AdviceModality.Need ? "Need not"
        : frame.modality === AdviceModality.Must ? "Must not" : "Do not";
      let text = `${prefix} ${predicate}`;
      if (relationText) text += ` ${relationText}`;
      if (argText) text += ` ${argText}`;
      return text;
    }
    if (realizerProfile === "effect") {
      const effectiveModality = modalityText ?? "May";
      return `${effectiveModality} ${predicate}${argText ? ` ${argText}` : ""}`;
    }
    let text = modalityText ? `${modalityText} ${predicate}` : capitalizeSentence(predicate);
    if (realizerProfile !== "avoidance" && relationText) text += ` ${relationText}`;
    if (argText) text += ` ${argText}`;
    return text;
  },
  finalize(text) { return capitalizeSentence(text); }
};

const TH_MODALITY: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "อาจ",
  [AdviceModality.Can]: "สามารถ",
  [AdviceModality.Might]: "อาจ",
  [AdviceModality.Could]: "อาจ",
  [AdviceModality.Should]: "ควร",
  [AdviceModality.Must]: "ต้อง",
  [AdviceModality.Need]: "จำเป็นต้อง"
};

const TH_ADAPTER: AdviceLocaleAdapter = {
  locale: "th",
  medicationConditions: {
    ...STOCK_MEDICATION_CONDITIONS,
    medicationTargetReferences: stockMedicationTargetReferences,
    qualifiesFindingWording(text, finding) {
      const phrase = text.trim(), nominal = finding.trim();
      return Boolean(nominal && phrase !== nominal && phrase.includes(nominal));
    },
    activityConcernTail: /(?:ลำบาก|ไม่ได้)$/u
  },
  realizeModality(modality) { return modality ? TH_MODALITY[modality] ?? modality : undefined; },
  siteArgument(text) { return /^บริเวณ/u.test(text) ? text : `บริเวณ${text}`; },
  joinArguments(texts) {
    if (!texts.length) return undefined;
    let joined = texts[0];
    for (let i = 1; i < texts.length; i++) {
      // A direct clock can already carry the space that joins it to a head.
      joined += i === texts.length - 1 ? " และ" : ",";
      if (!texts[i].startsWith(" ")) joined += " ";
      joined += texts[i];
    }
    return joined;
  },
  realize({ frame, predicate, realizerProfile, argText, modalityText, relationText, typedText }) {
    if (typedText !== undefined) return typedText;
    if (frame.polarity === AdvicePolarity.Negate) {
      let text = `${thaiNegatedModalityPrefix(frame)}${predicate}`;
      if (relationText) text += ` ${relationText}`;
      if (argText) text += ` ${argText}`;
      return text;
    }
    if (realizerProfile === "effect") {
      const effectiveModality = modalityText ?? "อาจ";
      return `${effectiveModality}${predicate}${argText ? argText : ""}`;
    }
    if (realizerProfile === "avoidance") {
      const head = modalityText ? `${modalityText}${predicate}` : predicate;
      return argText ? `${head}${argText}` : head;
    }
    let text = modalityText ? `${modalityText} ${predicate}` : predicate;
    if (relationText) text += ` ${relationText}`;
    if (argText) text += ` ${argText}`;
    return text;
  },
  finalize(text) { return text; }
};

for (const adapter of [EN_ADAPTER, TH_ADAPTER]) {
  stockAspectLexicons.add(adapter.medicationConditions!);
  STOCK_WORDING_ADAPTERS.set(adapter.locale, adapter);
  registerAdviceLocaleAdapter(adapter);
}
