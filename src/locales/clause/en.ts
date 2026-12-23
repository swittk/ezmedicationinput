import type { NativePrimaryDirections } from "../../format";
import { sameBodySiteSpatialRelation } from "../../body-site-spatial";


import { DEFAULT_UNIT_BY_ROUTE, ROUTE_TEXT, findPrnReasonDefinitionByCoding } from "../../maps";
import { resolveSymptomDefinition } from "../../symptom-terminology";
import { inferMedicationLocale } from "../../locale-detection";
import { getBodySiteText } from "../../body-site-lookup";
import { parseSnomedFindingSitePostcoordinationCode } from "../../snomed-postcoordination";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "../../snomed";
import { joinLocalizedList, normalizeLoosePhraseKey } from "../../utils/text";
import { ENGLISH_COURSE, ENGLISH_DAY_NAMES, ENGLISH_CLAUSE_TIMING, matchRouteDisplay, type RetainedRouteDisplay } from "../../locales/course/en";
import type { CourseLanguage } from "../../localization";
import { canonicalClauseHasAdministrationSemantics } from "../../ir";
import { addLocalizedClock, separateClockAdvice, collectLocalizedWhenPhrases, combineLocalizedFrequencyAndEvents, type LocalizedTimingGrammar } from "../../localized-timing";

import { appendClinicalConditionText, type SigLongContext, type SigDoseScope } from "../../i18n";
import { hasCurrentNominalPrnWording, prnPredicateWording, getLocalizedCanonicalPrnReasonText, getPrnReasonTextFallbackI18n, resolveLocatedPrnWording } from "../../prn";

import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording, realizeAdviceFramesText } from "../../advice";
import { getPrimitiveTranslation } from "../../fhir-translations";
import { EN_POSITIVE_MODALITY_PREFIX, selectedInstructionTranslation, retainedInstructionWording, localizedTemporalInstruction } from "../../instruction-action-locale-adapter";
import { getInstructionActionLocaleAdapter } from "../../instruction-locale-providers";
import { medicationInstructionActionLocaleRealizerConfig, resolveMedicationInstructionAction, resolveMedicationInstructionActionForMethod } from "../../instruction-action-terminology";
import { baseLanguageTag, localizedValue, quantityComparatorText } from "../../localization";
import { getMedicationInstructionConcept, localizedInstructionConceptText } from "../../instruction-concept-terminology";
import { applicationAdviceWording, SPREAD_THINLY_INSTRUCTION_CODE, realizeSelectedInstructionAction, instructionGraphPrimaryAdministrationModality, instructionGraphPrimarySiteRelation, instructionGraphRichPrimaryAction, realizeRichPrimaryWithCanonicalDose, instructionGraphSourceConflictsWithDose, instructionGraphPreparationOwnsDose, instructionGraphRoundTripPrimaryAction, instructionGraphRoundTripSource, realizeClauseInstructions, attachInstructionGraphPrimaryConditions, type ActionRealizationCoverage, type InstructionGraphPrimaryCondition, instructionGraphPostAdministrationDiscourseConnector } from "../../instruction-graph";
import { resolveBodySitePhrase, realizeBodySiteRestriction, withoutBodySiteNominalArticles, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { bodySiteTextWithInheritedLaterality, bodySiteTargetScope, bodySiteWordingIncludesTarget, pairedSiteDoseScope, resolveBodySiteSpatialTargetText, usesExplicitPairedSiteWording } from "../../body-site-target";
import { getUniqueAdviceRelationByGrammarFeature, getBodySiteRelationRealization, getAdviceRelationDefinition, resolveActionRelationSurface, localizeAdviceRelation, relationHasSemanticClass } from "../../relation-terminology";
import { type CanonicalAdditionalInstructionExpr, BodySiteSpatialRelation, CanonicalDoseExpr, CanonicalPrnReasonExpr, CanonicalScheduleExpr, CanonicalSigClause, FhirCoding, EventTiming, FhirPeriodUnit, RouteCode, AdviceRelation } from "../../types";
import { matchesCadenceArgument } from "../../locale-realization";
import { dailyEventCountConflict, signedTimingEventOffset, timingEventHasDirectionalRelation, TIMING_CODE_HOURLY_PERIODS, isCompactIntervalTimingCode, inferDailyOccurrenceCount, type MealTimingGroup, type TimingSummaryOptions } from "../../timing-summary";
import { scheduleOf, calendarExclusionOwnsWeekdayDisplay, companionMethodWording, registeredMethodManner, alternateDayEvent, hasDailyRecurrenceAcrossClocks, timingPreviewCadenceCode, remainingEventCadence, frequencyDisplay, standaloneOccurrenceCount, doseUnitUsesTargetScope, dayOfMonthUsesSingleMonth, singleWeeklyAllowance, singleWeeklyDayChoice, sharesWeeklyPositions, formatDurationShort, DurationWording, describeDuration, describeAdministrationDuration, frequencyBesideTimingLabel, independentTimingText, timingCodeMatchesRecurrence, timingEventPreviewSchedule, displayedTimingQualifier, LongAdministrationTimingParts, bareMedicationClockWindow, describeClockWindow, appendLongAdministrationTiming, richGraphAdministrationTail, instructionGraphMatchesDose, instructionGraphActionHasSequenceSuccessor, hasExplicitAdministrationMethod, instructionGraphCanStandAlone, composeNativePrimaryDirections, isEmptyStomachInstruction, stripTrailingZero } from "../../format";
import { actionMatchesCanonicalMethod, argumentEventTiming, injectionSiteConveysRoute, primaryDoseAmountOwner, siteArgumentCoveredByClause } from "../../instruction-graph-ownership";

const ROUTE_SHORT: Partial<Record<RouteCode, string>> = {
  [RouteCode["Oral route"]]: "PO",
  [RouteCode["Sublingual route"]]: "SL",
  [RouteCode["Buccal route"]]: "BUC",
  [RouteCode["Respiratory tract route (qualifier value)"]]: "INH",
  [RouteCode["Nasal route"]]: "IN",
  [RouteCode["Topical route"]]: "TOP",
  [RouteCode["Transdermal route"]]: "TD",
  [RouteCode["Subcutaneous route"]]: "SC",
  [RouteCode["Intramuscular route"]]: "IM",
  [RouteCode["Intravenous route"]]: "IV",
  [RouteCode["Per rectum"]]: "PR",
  [RouteCode["Per vagina"]]: "PV",
  [RouteCode["Ophthalmic route"]]: "OPH",
  [RouteCode["Intravitreal route (qualifier value)"]]: "IVT"
};

export const WHEN_TEXT: Partial<Record<EventTiming, string>> = {
  [EventTiming["Before Sleep"]]: "at bedtime",
  [EventTiming["Before Meal"]]: "before meals",
  [EventTiming["Before Breakfast"]]: "before breakfast",
  [EventTiming["Before Lunch"]]: "before lunch",
  [EventTiming["Before Dinner"]]: "before dinner",
  [EventTiming["After Meal"]]: "after meals",
  [EventTiming["After Breakfast"]]: "after breakfast",
  [EventTiming["After Lunch"]]: "after lunch",
  [EventTiming["After Dinner"]]: "after dinner",
  [EventTiming.Meal]: "with meals",
  [EventTiming.Breakfast]: "with breakfast",
  [EventTiming.Lunch]: "with lunch",
  [EventTiming.Dinner]: "with dinner",
  [EventTiming.Morning]: "in the morning",
  [EventTiming["Early Morning"]]: "in the early morning",
  [EventTiming["Late Morning"]]: "in the late morning",
  [EventTiming.Noon]: "at noon",
  [EventTiming.Afternoon]: "in the afternoon",
  [EventTiming["Early Afternoon"]]: "in the early afternoon",
  [EventTiming["Late Afternoon"]]: "in the late afternoon",
  [EventTiming.Evening]: "in the evening",
  [EventTiming["Early Evening"]]: "in the early evening",
  [EventTiming["Late Evening"]]: "in the late evening",
  [EventTiming.Night]: "at night",
  [EventTiming.Wake]: "after waking",
  [EventTiming["After Sleep"]]: "after sleep",
  [EventTiming.Immediate]: "immediately"
};

const EVENT_OFFSET_TARGET_TEXT: Partial<Record<EventTiming, string>> = {
  [EventTiming["Before Sleep"]]: "bedtime",
  [EventTiming["Wake"]]: "waking",
  [EventTiming["Meal"]]: "meals",
  [EventTiming["Before Meal"]]: "meals",
  [EventTiming["After Meal"]]: "meals",
  [EventTiming["Breakfast"]]: "breakfast",
  [EventTiming["Before Breakfast"]]: "breakfast",
  [EventTiming["After Breakfast"]]: "breakfast",
  [EventTiming["Lunch"]]: "lunch",
  [EventTiming["Before Lunch"]]: "lunch",
  [EventTiming["After Lunch"]]: "lunch",
  [EventTiming["Dinner"]]: "dinner",
  [EventTiming["Before Dinner"]]: "dinner",
  [EventTiming["After Dinner"]]: "dinner",
  [EventTiming["Morning"]]: "the scheduled morning time",
  [EventTiming["Early Morning"]]: "the scheduled early morning time",
  [EventTiming["Late Morning"]]: "the scheduled late morning time",
  [EventTiming["Noon"]]: "noon",
  [EventTiming["Afternoon"]]: "the scheduled afternoon time",
  [EventTiming["Early Afternoon"]]: "the scheduled early afternoon time",
  [EventTiming["Late Afternoon"]]: "the scheduled late afternoon time",
  [EventTiming["Evening"]]: "the scheduled evening time",
  [EventTiming["Early Evening"]]: "the scheduled early evening time",
  [EventTiming["Late Evening"]]: "the scheduled late evening time",
  [EventTiming["Night"]]: "the scheduled night time",
  [EventTiming["After Sleep"]]: "sleep",
  [EventTiming["Immediate"]]: "the immediate dose time",
};

export const DAY_NAMES: Record<string, string> = ENGLISH_DAY_NAMES;

const EN_TIMES_PER_DAY: Record<number, string> = {
  1: "once daily",
  2: "twice daily",
  3: "three times daily",
  4: "four times daily"
};

const SLOWLY_QUALIFIER_CODE = "419443000";

interface RouteGrammar {
  verb: string;
  routePhrase?: string | ((context: { hasSite: boolean; clause: CanonicalSigClause }) => string | undefined);
  sitePreposition?: string;
}

const DEFAULT_ROUTE_GRAMMAR: RouteGrammar = { verb: "Use" };


const ROUTE_GRAMMAR: Partial<Record<RouteCode, RouteGrammar>> = {
  [RouteCode["Oral route"]]: { verb: "Take", routePhrase: "orally" },
  [RouteCode["Sublingual route"]]: { verb: "Use", routePhrase: "sublingually" },
  [RouteCode["Buccal route"]]: { verb: "Use", routePhrase: "buccally" },
  [RouteCode["Ophthalmic route"]]: {
    verb: "Instill",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "in the eye"),
    sitePreposition: "in"
  },
  [RouteCode["Intravitreal route (qualifier value)"]]: {
    verb: "Inject",
    routePhrase: "intravitreally",
    sitePreposition: "into"
  },
  [RouteCode["Per rectum"]]: {
    verb: "Use",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "rectally"),
    sitePreposition: "into"
  },
  [RouteCode["Per vagina"]]: {
    verb: "Insert",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "vaginally"),
    sitePreposition: "into"
  },
  [RouteCode["Topical route"]]: {
    verb: "Apply",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "topically"),
    sitePreposition: "to"
  },
  [RouteCode["Transdermal route"]]: {
    verb: "Apply",
    routePhrase: "transdermally",
    sitePreposition: "to"
  },
  [RouteCode["Subcutaneous route"]]: {
    verb: "Inject",
    routePhrase: "subcutaneously",
    sitePreposition: "into"
  },
  [RouteCode["Intramuscular route"]]: {
    verb: "Inject",
    routePhrase: ({ hasSite, clause }) => hasSite && injectionSiteConveysRoute(clause, "362876008")
      ? undefined : "intramuscularly",
    sitePreposition: "into"
  },
  [RouteCode["Intravenous route"]]: {
    verb: "Inject",
    routePhrase: ({ hasSite, clause }) => hasSite && injectionSiteConveysRoute(clause, "181367001")
      ? undefined : "intravenously",
    sitePreposition: "into"
  },
  [RouteCode["Otic route"]]: {
    verb: "Instill",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "in the ear"),
    sitePreposition: "in"
  },
  [RouteCode["Nasal route"]]: {
    verb: "Use",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "via nasal route"),
    sitePreposition: "into"
  },
  [RouteCode["Respiratory tract route (qualifier value)"]]: {
    verb: "Use",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "via inhalation"),
    sitePreposition: "into"
  }
};

function explicitRoundTripRoutePhrase(route: RouteCode | undefined): string | undefined {
  if (!route) return undefined;
  switch (route) {
    case RouteCode["Oral route"]: return "orally";
    case RouteCode["Ophthalmic route"]: return "via ophthalmic route";
    case RouteCode["Intravitreal route (qualifier value)"]: return "via intravitreal route";
    case RouteCode["Otic route"]: return "via otic route";
    case RouteCode["Nasal route"]: return "via nasal route";
    case RouteCode["Respiratory tract route (qualifier value)"]: return "via inhalation";
    case RouteCode["Topical route"]: return "topically";
    case RouteCode["Transdermal route"]: return "transdermally";
    case RouteCode["Subcutaneous route"]: return "subcutaneously";
    case RouteCode["Intramuscular route"]: return "intramuscularly";
    case RouteCode["Intravenous route"]: return "intravenously";
    case RouteCode["Per rectum"]: return "rectally";
    case RouteCode["Per vagina"]: return "vaginally";
    default: return undefined;
  }
}

function resolveRouteGrammar(clause: CanonicalSigClause, textRoute?: RouteCode): RouteGrammar {
  const routeCode = clause.route?.code;
  if (routeCode && ROUTE_GRAMMAR[routeCode]) {
    return ROUTE_GRAMMAR[routeCode] ?? DEFAULT_ROUTE_GRAMMAR;
  }
  return (textRoute ? ROUTE_GRAMMAR[textRoute] : undefined) ?? DEFAULT_ROUTE_GRAMMAR;
}

function administrationTechniqueWording(kind: CanonicalSigClause["administrationTechnique"]) {
  switch (kind) {
    case "swish-spit": return { short: "swish and spit", verb: "Swish", continuation: "and spit out" };
    case "swish-swallow": return { short: "swish and swallow", verb: "Swish", continuation: "and swallow" };
    case "occlusive-dressing": return { short: "occlusive dressing", verb: "Apply", continuation: "and cover with an occlusive dressing" };
    default: return undefined;
  }
}

function resolveMethodVerb(clause: CanonicalSigClause, grammar: RouteGrammar,
  resolvedMethod?: SigLongContext["resolvedMethod"]): string {
  const manner = registeredMethodManner(clause.method, resolvedMethod);
  if (manner?.text) return getPrimitiveTranslation(clause.method?._text, "en") ??
    clause.method?.coding?.i18n?.en ?? getPrimitiveTranslation(clause.method?.coding?._display, "en") ?? manner.text;
  const methodText = clause.method?.text?.trim();
  if (methodText) {
    return methodText;
  }
  return administrationTechniqueWording(clause.administrationTechnique)?.verb ?? grammar.verb;
}

function pluralize(unit: string, value: number): string {
  if (Math.abs(value) === 1) {
    switch (unit) {
      case "tab":
        return "tablet";
      case "cap":
        return "capsule";
      case "FTU":
        return "FTU";
      default:
        return unit;
    }
  }
  return englishDoseUnitPlural(unit) ?? unit;
}

/** Existing English inflections; undefined keeps unrecognized supplied wording explicit. */
export function englishDoseUnitPlural(unit: string): string | undefined {
  if (unit.endsWith(" ribbon")) {
    return unit;
  }
  if (unit.endsWith(" line")) {
    return unit;
  }
  switch (unit) {
    case "tab":
    case "tablet":
    case "tablets":
      return "tablets";
    case "cap":
    case "capsule":
    case "capsules":
      return "capsules";
    case "mL":
    case "mg":
      return unit;
    case "puff":
    case "puffs":
      return "puffs";
    case "actuation":
    case "actuations":
      return "actuations";
    case "spray":
    case "sprays":
      return "sprays";
    case "patch":
    case "patches":
      return "patches";
    case "ring":
    case "rings":
      return "rings";
    case "drop":
    case "drops":
      return "drops";
    case "suppository":
    case "suppositories":
      return "suppositories";
    case "pump":
    case "pumps":
      return "pumps";
    case "squeeze":
    case "squeezes":
      return "squeezes";
    case "applicatorful":
    case "applicatorfuls":
      return "applicatorfuls";
    case "capful":
    case "capfuls":
      return "capfuls";
    case "scoop":
    case "scoops":
      return "scoops";
    case "palm":
    case "palms":
      return "palms";
    case "handprint":
    case "handprints":
      return "handprints";
    case "shot glass":
    case "shot glasses":
      return "shot glasses";
    case "click":
    case "clicks":
      return "clicks";
    case "vial":
    case "vials":
      return "vials";
    case "ampule":
    case "ampules":
      return "ampules";
    case "ampoule":
    case "ampoules":
      return "ampoules";
    case "packet":
    case "packets":
      return "packets";
    case "sachet":
    case "sachets":
      return "sachets";
    case "stick-pack":
    case "stick-packs":
      return "stick-packs";
    case "application":
    case "applications":
      return "applications";
    case "FTU":
      return "FTU";
    case "fingertip unit":
    case "fingertip units":
      return "fingertip units";
    case "finger length":
    case "finger lengths":
      return "finger lengths";
    default:
      return undefined;
  }
}

function formatPatientInstructionSentence(text: string | undefined, allowImplicitUse = true): string | undefined {
  const trimmed = text?.trim();
  if (!trimmed) {
    return undefined;
  }
  const normalized = trimmed.toLowerCase();
  // A graph already owns each selected action or complete opaque fragment.
  // Only the legacy unstructured patient-text path may supply an implicit verb.
  const instruction = allowImplicitUse && /^(after|before|with)\b/.test(normalized) && !/[,;]/.test(trimmed)
    ? `Use ${trimmed}`
    : trimmed;
  const sentence = /^[.!?]$/.test(instruction.slice(-1)) ? instruction : `${instruction}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

function describeAlternateEventCadenceEnglish(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const event = alternateDayEvent(schedule);
  if (event === EventTiming.Night) return "every other night";
  if (event === EventTiming.Morning) return "every other morning";
  return undefined;
}

export const EN_FREQUENCY_CODE_TEXT: Readonly<Record<string, string>> = {
  BID: "twice daily", TID: "three times daily", QID: "four times daily", QD: "once daily",
  QOD: "every other day", WK: "once weekly", MO: "once monthly"
};

function describeFrequency(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  const display = frequencyDisplay(schedule, true);
  if (!display) return undefined;
  const { frequency, frequencyMax, period, periodMax, periodUnit, rangeEnd } = display;
  const countPrefix = display.countPrefix === "range"
    ? `${stripTrailingZero(frequency!)} to ${stripTrailingZero(frequencyMax!)} times `
    : display.countPrefix === "count"
      ? frequency === 1 ? "once " : frequency === 2 ? "twice " : `${stripTrailingZero(frequency!)} times `
      : display.countPrefix === "maximum" ? `up to ${stripTrailingZero(frequencyMax!)} times ` : "";
  switch (display.mode) {
    case "daily": return "daily";
    case "daily-count": return EN_TIMES_PER_DAY[frequency!] ?? `${stripTrailingZero(frequency!)} times daily`;
    case "daily-range": return frequency === 1 && frequencyMax === 2 ? "one to two times daily"
      : `${stripTrailingZero(frequency!)} to ${stripTrailingZero(frequencyMax!)} times daily`;
    case "daily-maximum": return `up to ${stripTrailingZero(frequencyMax!)} times daily`;
    case "period-maximum":
      return `${countPrefix}every up to ${stripTrailingZero(periodMax!)} ${words.timeUnit(periodUnit!, periodMax) ?? periodUnit}`;
    case "treatment-day-count": return `${countPrefix.trim()} on each treatment day, every ${stripTrailingZero(period!)} ${words.timeUnit(periodUnit!, period) ?? periodUnit}`;
    case "alternate-days": return "every other day";
    case "period": {
      const interval = rangeEnd !== undefined
        ? `${stripTrailingZero(period!)} to ${stripTrailingZero(rangeEnd)}` : stripTrailingZero(period!);
      const unitValue = rangeEnd === undefined ? period : undefined;
      const unit = words.timeUnit(periodUnit!, unitValue) ??
        ENGLISH_COURSE.timeUnit(periodUnit!, unitValue) ?? periodUnit;
      if (sharesWeeklyPositions(schedule)) return `${countPrefix}in total every ${interval} ${unit}`;
      return `${countPrefix}every ${interval} ${unit}`;
    }
    case "calendar-count":
    case "calendar-range":
    case "calendar-maximum": {
      const unit = periodUnit === FhirPeriodUnit.Week ? "weekly" : periodUnit === FhirPeriodUnit.Month ? "monthly" : "yearly";
      if (sharesWeeklyPositions(schedule)) return `${countPrefix}in total each week`;
      if (display.mode === "calendar-maximum") return `up to ${stripTrailingZero(frequencyMax!)} times ${unit}`;
      if (display.mode === "calendar-range") return `${stripTrailingZero(frequency!)} to ${stripTrailingZero(frequencyMax!)} times ${unit}`;
      if (frequency === 2) return `twice ${unit}`;
      return frequency !== undefined && frequency !== 1 ? `${stripTrailingZero(frequency)} times ${unit}` : `once ${unit}`;
    }
    case "code": return EN_FREQUENCY_CODE_TEXT[display.timingCode!];
    case "code-period": {
      const interval = display.codePeriod!;
      return `${countPrefix}every ${stripTrailingZero(interval.period)} ${words.timeUnit(interval.periodUnit, interval.period) ?? interval.periodUnit}`;
    }
    case "count-bounds": return countPrefix.trim();
    case "count": return frequency === 1 ? "once" : `${stripTrailingZero(frequency!)} times`;
  }
}

function describeFrequencyCount(count: number | undefined): string | undefined {
  if (!count || count <= 0) {
    return undefined;
  }
  const dailyText = EN_TIMES_PER_DAY[count];
  if (dailyText) {
    return dailyText;
  }
  return `${stripTrailingZero(count)} times daily`;
}

function describeStandaloneOccurrenceCount(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const count = standaloneOccurrenceCount(schedule);
  if (count === undefined) return undefined;
  switch (count) {
    case 1:
      return "once";
    case 2:
      return "twice";
    default:
      return `${stripTrailingZero(count)} times`;
  }
}

function formatDoseShort(dose: CanonicalDoseExpr | undefined): string | undefined {
  if (!dose) {
    return undefined;
  }
  if (dose.range) {
    if (dose.range.low !== undefined && dose.range.high !== undefined) {
      const base = `${stripTrailingZero(dose.range.low)}-${stripTrailingZero(dose.range.high)}`;
      if (dose.unit) {
        return `${base} ${dose.unit}`;
      }
      return base;
    }
    if (dose.range.low !== undefined) {
      const base = `>=${stripTrailingZero(dose.range.low)}`;
      if (dose.unit) {
        return `${base} ${dose.unit}`;
      }
      return base;
    }
    if (dose.range.high !== undefined) {
      const base = `<=${stripTrailingZero(dose.range.high)}`;
      if (dose.unit) {
        return `${base} ${dose.unit}`;
      }
      return base;
    }
  }
  if (dose.value !== undefined) {
    const amount = `${dose.comparator ?? ""}${stripTrailingZero(dose.value)}`;
    if (dose.unit) {
      return `${amount} ${dose.unit}`;
    }
    return amount;
  }
  return undefined;
}

function formatDoseLong(dose: CanonicalDoseExpr | undefined): string | undefined {
  if (!dose) {
    return undefined;
  }
  if (dose.range) {
    if (dose.range.low !== undefined && dose.range.high !== undefined) {
      if (dose.unit) {
        return `${stripTrailingZero(dose.range.low)} to ${stripTrailingZero(dose.range.high)} ${pluralize(
          dose.unit,
          dose.range.high
        )}`;
      }
      return `${stripTrailingZero(dose.range.low)} to ${stripTrailingZero(dose.range.high)}`;
    }
    if (dose.range.low !== undefined) {
      if (dose.unit) {
        return `at least ${stripTrailingZero(dose.range.low)} ${pluralize(dose.unit, dose.range.low)}`;
      }
      return `at least ${stripTrailingZero(dose.range.low)}`;
    }
    if (dose.range.high !== undefined) {
      if (dose.unit) {
        return `up to ${stripTrailingZero(dose.range.high)} ${pluralize(dose.unit, dose.range.high)}`;
      }
      return `up to ${stripTrailingZero(dose.range.high)}`;
    }
  }
  if (dose.value !== undefined) {
    const english = quantityComparatorText(dose.comparator, "en");
    const amount = `${english}${stripTrailingZero(dose.value)}`;
    if (dose.unit) {
      return `${amount} ${pluralize(dose.unit, dose.value)}`;
    }
    return amount;
  }
  return undefined;
}

/** A typed scalar/range, or an already complete native rich amount, can be
 * labelled without selecting it as the administration's prescribed dose. */
export function formatDoseEnglish(
  dose: CanonicalDoseExpr | string, style: "short" | "long", scope?: SigDoseScope
): string | undefined {
  const amount = typeof dose === "string" ? dose : style === "short" ? formatDoseShort(dose) : formatDoseLong(dose);
  return amount && scope ? amount + " (" + (scope.site?.perTargetText ?? "per administration target") + ")" : amount;
}

function summarizeMealTimingGroup(group: MealTimingGroup): string {
  let relationText = "with";
  if (group.relation === "before") {
    relationText = "before";
  } else if (group.relation === "after") {
    relationText = "after";
  }
  return `${relationText} ${joinWithAnd(group.meals)}`;
}

function describeEventWindowEnglish(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  const window = schedule?.eventWindow;
  return window ? words.eventWindow(WHEN_TEXT[window.start] ?? window.start, WHEN_TEXT[window.end] ?? window.end) : undefined;
}

function formatEventOffsetQuantityEnglish(minutes: number, maximum?: number): string {
  if (maximum !== undefined && maximum !== minutes)
    return `${stripTrailingZero(minutes)}–${stripTrailingZero(maximum)} minutes`;
  const seconds = Number((minutes * 60).toFixed(9));
  if (minutes < 1 && Number.isInteger(seconds)) {
    return `${stripTrailingZero(seconds)} second${seconds === 1 ? "" : "s"}`;
  }
  if (minutes >= 24 * 60 && minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return `${stripTrailingZero(days)} day${days === 1 ? "" : "s"}`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${stripTrailingZero(hours)} hour${hours === 1 ? "" : "s"}`;
  }
  return `${stripTrailingZero(minutes)} minute${minutes === 1 ? "" : "s"}`;
}

function formatActivityTimingEnglish(
  schedule: CanonicalScheduleExpr | undefined, locale = "en",
  covered?: NonNullable<CanonicalScheduleExpr["activityTiming"]>
): string[] {
  const result: string[] = [];
  for (const timing of schedule?.activityTiming ?? []) {
    if (covered && covered.indexOf(timing) >= 0) continue;
    const activity = localizedInstructionConceptText(timing.activity, locale);
    const relation = timing.relation;
    if (timing.offsetMin !== undefined && timing.offsetMax !== undefined) {
      result.push(`${formatEventOffsetQuantityEnglish(timing.offsetMin, timing.offsetMax)} ${relation} ${activity}`);
      continue;
    }
    const value = timing.offsetMin ?? timing.offsetMax ?? timing.offset;
    if (value === undefined) {
      result.push(`${relation} ${activity}`);
      continue;
    }
    if (value === 0 && timing.offset !== undefined) {
      result.push(`immediately ${relation} ${activity}`);
      continue;
    }
    const quantity = formatEventOffsetQuantityEnglish(value);
    const qualifier = timing.offsetMin !== undefined ? "at least "
      : timing.offsetMax !== undefined ? "at most " : "";
    result.push(`${qualifier}${quantity} ${relation} ${activity}`);
  }
  return result;
}

function formatEventOffsetEnglish(
  eventText: string,
  schedule: CanonicalScheduleExpr,
  event?: EventTiming,
  mealGroup?: MealTimingGroup
): string {
  // Neutral zero stays at the event; directional zero retains authored immediacy.
  if (schedule.offset === 0 && schedule.offsetMin === undefined && schedule.offsetMax === undefined &&
      !timingEventHasDirectionalRelation(event ?? "")) return eventText;
  let value = schedule.offsetMin ?? schedule.offsetMax ?? schedule.offset;
  const anchor = event ? EVENT_OFFSET_TARGET_TEXT[event] : undefined;
  if (event && anchor) {
    const exact = schedule.offsetMin === undefined && schedule.offsetMax === undefined && schedule.offset !== undefined;
    const signed = signedTimingEventOffset(event, exact ? schedule.offset! : 1);
    const before = signed < 0 || signed === 0 && signedTimingEventOffset(event, 1) < 0;
    if (mealGroup) {
      const relation = before ? "before" : "after";
      if (relation !== mealGroup.relation)
        eventText = summarizeMealTimingGroup({ ...mealGroup, relation });
    } else eventText = `${before ? "before" : "after"} ${anchor}`;
    if (exact) value = Math.abs(schedule.offset!);
  }
  if (schedule.offsetMin !== undefined && schedule.offsetMax !== undefined)
    return `${formatEventOffsetQuantityEnglish(schedule.offsetMin, schedule.offsetMax)} ${eventText}`;
  if (value === undefined) return eventText;
  if (value === 0 && schedule.offset !== undefined) return `immediately ${eventText}`;
  const quantity = formatEventOffsetQuantityEnglish(value);
  if (schedule.offsetMin !== undefined) return `at least ${quantity} ${eventText}`;
  if (schedule.offsetMax !== undefined) return `at most ${quantity} ${eventText}`;
  return `${quantity} ${eventText}`;
}

const EN_TIMING_GRAMMAR: LocalizedTimingGrammar = {
  whenText: WHEN_TEXT,
  joinList: joinWithAnd,
  summarizeMealTimingGroup,
  formatEventOffset: formatEventOffsetEnglish,
  bedtimeJoinStyle: (dailyCount) => {
    if (dailyCount === 1) {
      return "adjacent";
    }
    if (dailyCount === 2 || dailyCount === 3 || dailyCount === 4) {
      return "conjunction";
    }
    return "separate";
  }
};

function collectWhenPhrases(
  schedule: CanonicalScheduleExpr | undefined,
  options?: TimingSummaryOptions
): string[] {
  return collectLocalizedWhenPhrases(timingEventPreviewSchedule(schedule), EN_TIMING_GRAMMAR, options);
}

export function joinWithAnd(parts: string[]): string {
  return joinLocalizedList(parts, "and");
}

function combineFrequencyAndEvents(
  schedule: CanonicalScheduleExpr | undefined,
  frequency: string | undefined,
  events: string[],
  options?: TimingSummaryOptions
): { frequency?: string; event?: string } {
  return combineLocalizedFrequencyAndEvents(
    schedule,
    frequency,
    events,
    EN_TIMING_GRAMMAR,
    options
  );
}

function buildRoutePhrase(
  clause: CanonicalSigClause,
  grammar: RouteGrammar,
  hasSite: boolean,
  retained: RetainedRouteDisplay | undefined
): string | undefined {
  if (!retained || retained.kind === "qualified") {
    const phrase = typeof grammar.routePhrase === "function"
      ? grammar.routePhrase({ hasSite, clause }) : grammar.routePhrase;
    if (retained) {
      const route = phrase ?? (clause.route?.codingDisplay && clause.route.code && ROUTE_TEXT[clause.route.code]);
      if (route) return `${route} (${retained.text})`;
    }
    if (!retained && grammar.routePhrase !== undefined) return phrase;
  }
  const text = retained?.text ?? (clause.route?.text?.trim() || (clause.route?.code && ROUTE_TEXT[clause.route.code]));
  if (!text) {
    return undefined;
  }
  const normalized = text.toLowerCase();
  if (normalized.startsWith("by ") || normalized.startsWith("per ") || normalized.startsWith("via ")) {
    return text;
  }
  if (retained) return `via ${text}`;
  if (normalized === "oral") {
    return "orally";
  }
  if (normalized === "intravenous") {
    return "intravenously";
  }
  if (normalized === "intramuscular") {
    return "intramuscularly";
  }
  if (normalized === "subcutaneous") {
    return "subcutaneously";
  }
  if (normalized === "topical") {
    return "topically";
  }
  if (normalized === "transdermal") {
    return "transdermally";
  }
  if (normalized === "intranasal" || normalized === "nasal") {
    return "via nasal route";
  }
  if (normalized.includes("inhal")) {
    return "via inhalation";
  }
  return `via ${text}`;
}

interface RenderedBodySite {
  text: string;
  /** A spatial post-modifier does not repeat the administration's preposition. */
  modifierText?: string;
  /** Registered anatomy expressed by these words, not the supplied site code. */
  wordingCoding?: FhirCoding;
  /** The complete realized location, not an independent spatial modifier. */
  spatialRelation?: BodySiteSpatialRelation;
}

interface RenderedSpatialSite extends RenderedBodySite {
  targetText?: string;
  /** Complete target wording resolved once by the spatial renderer. */
  targetObjectText?: string;
  resolvedTarget?: ResolvedBodySitePhrase;
}

function renderSpatialSiteEnglish(
  relation: BodySiteSpatialRelation | undefined,
  grammar: RouteGrammar, locale = "en"
): RenderedSpatialSite | undefined {
  if (!relation) return undefined;
  const rawTarget = resolveBodySiteSpatialTargetText(relation, locale);
  if (!rawTarget) {
    return relation.sourceText ? { text: relation.sourceText } : undefined;
  }
  const resolvedTarget = resolveBodySitePhrase(rawTarget);
  const targetObjectText = resolvedTarget?.englishObjectText ?? resolvedTarget?.displayText ?? rawTarget;
  const target = resolvedTarget?.englishObjectText ??
    `the ${rawTarget.charAt(0).toLowerCase()}${rawTarget.slice(1)}`;
  const realization = relation.relationText && getBodySiteRelationRealization(relation.relationText, "en");
  if (!realization) {
    const text = relation.sourceText ?? (relation.relationText ? `${relation.relationText} ${rawTarget}` : undefined);
    return text ? { text, targetText: rawTarget, targetObjectText, resolvedTarget } : undefined;
  }
  const wordingCoding = resolvedTarget?.coding;
  if (realization.strategy === "prefix") {
    return { text: `${realization.surface} ${target}`, wordingCoding, targetText: rawTarget, targetObjectText, resolvedTarget };
  }
  if (realization.strategy === "partitive") {
    const head = realization.article === "none"
      ? realization.surface
      : `the ${realization.surface}`;
    const nominal = `${head} of ${target}`;
    return { text: `${grammar.sitePreposition ?? "at"} ${nominal}`.trim(),
      modifierText: `at ${nominal}`, wordingCoding, targetText: rawTarget, targetObjectText, resolvedTarget };
  }
  return { text: `${target} ${realization.surface}`, wordingCoding, targetText: rawTarget, targetObjectText, resolvedTarget };
}

/** Complete authored wording stays intact; an omitted coded site remains visible. */
/** A reason that already opens with its own preposition keeps that
 * relation: "in pain" is a state ("when in pain"), not a nominal "for" object. */
function prnReasonLead(reason: string): string {
  if (/^(in|it|short of|having|feeling|unable)\s/i.test(reason)) return "as needed when ";
  if (/^(with|during|after|before|on|at)\s/i.test(reason)) return "as needed ";
  return "as needed for ";
}

function realizeGeneratedPrnReasonEnglish(
  reason: CanonicalPrnReasonExpr, localizedText: string | undefined,
  locale = "en", continuingSite?: RenderedBodySite
): string | undefined {
  const coding = reason.coding;
  const system = codingSystemWithSnomedDefault(coding);
  const findingSite = system === SNOMED_SYSTEM ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  if (!reason.spatialRelation && !findingSite && localizedText) return localizedText;
  const definition = (coding?.code && system !== undefined ? findPrnReasonDefinitionByCoding(system, findingSite?.focusCode ?? coding.code) : undefined) ??
    (reason.text ? resolveSymptomDefinition(reason.text) : undefined);
  const display = definition?.text ?? definition?.coding?.display;
  const wording = resolveLocatedPrnWording(reason, localizedText);
  let composed = localizedText;
  if (wording?.symptom && localizedText && inferMedicationLocale(localizedText, "en") !== "en" &&
      !localizedValue(reason.i18n, locale) && !localizedValue(getPrnReasonTextFallbackI18n(reason, locale), locale)) {
    const head = wording.symptom.i18n?.en ?? wording.symptom.text ?? wording.symptom.coding?.display;
    const site = wording.spatialRelation
      ? renderSpatialSiteEnglish(wording.spatialRelation, DEFAULT_ROUTE_GRAMMAR, locale)?.text
      : "at " + withoutBodySiteNominalArticles(wording.site.englishObjectText);
    if (head && site) composed = head.charAt(0).toLowerCase() + head.slice(1) + " " + site;
  }
  if (wording?.coversSpatialRelation) return composed;
  // Selected wording may add severity without naming its coded anatomy.
  // Registered site identity, including laterality, establishes coverage.
  if (findingSite && !reason.spatialRelation && localizedText &&
      bodySiteWordingIncludesTarget(localizedText, { system: SNOMED_SYSTEM, code: findingSite.siteCode }))
    return localizedText;
  const text = composed ?? (display ? display.charAt(0).toLowerCase() + display.slice(1) : undefined);
  if (!text) return undefined;
  const spatial = reason.spatialRelation;
  if (spatial && continuingSite?.spatialRelation &&
      sameBodySiteSpatialRelation(spatial, continuingSite.spatialRelation, resolveBodySiteSpatialTargetText)) return text;
  let site = spatial?.sourceText ?? renderSpatialSiteEnglish(spatial, DEFAULT_ROUTE_GRAMMAR, locale)?.text;
  if (!site && spatial) {
    const relation = resolveActionRelationSurface(spatial.relationText);
    if (relation && relationHasSemanticClass(relation, "locative")) {
      const target = resolveBodySiteSpatialTargetText(spatial, locale);
      const surface = spatial.relationText.toLowerCase();
      const lead = (getAdviceRelationDefinition(relation)?.actionSurfaces.indexOf(surface) ?? -1) !== -1
        ? surface : localizeAdviceRelation(relation, "en");
      if (target && lead) site = `${lead} ${target}`;
    }
  }
  // A normalized long clause can complete the reason with its immediately
  // following site phrase. Share only the same recognized anatomy, never an
  // independently authored reason relation or a broader/finer coded location.
  const continuedAtFindingSite = !spatial && continuingSite?.wordingCoding?.code === findingSite?.siteCode &&
    (continuingSite?.wordingCoding?.system ?? SNOMED_SYSTEM) === SNOMED_SYSTEM;
  if (!site && findingSite && !continuedAtFindingSite) {
    const target = getBodySiteText({ system: SNOMED_SYSTEM, code: findingSite.siteCode });
    if (target) site = `at ${target}`;
  }
  if (!site) return text;
  // Preserve a complete supplied relation phrase wherever its qualifier occurs.
  // Exact phrase coverage never equates independently authored relations/sites.
  const textKey = normalizeLoosePhraseKey(text), siteKey = normalizeLoosePhraseKey(site);
  if (siteKey && (" " + textKey + " ").includes(" " + siteKey + " ")) return text;
  return siteKey.startsWith(textKey + " ") ? site : `${text} ${site}`;
}

function appendSiteRestrictionsEnglish(
  clause: CanonicalSigClause,
  sitePhrase: string
): string {
  const restrictions = clause.site?.restrictions;
  if (!restrictions?.length) return sitePhrase;
  const parts = [sitePhrase];
  for (const restriction of restrictions) {
    // The selected predicate may cover only part of the authored restriction.
    const relative = realizeBodySiteRestriction(restriction, "en") ?? restriction.sourceText;
    if (relative && !parts.some((part) => part.toLowerCase().includes(relative.toLowerCase()))) {
      parts.push(relative);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** Dose scope qualifies the complete administration site once, whether its
 * realization is nominal or spatial. Spatial rendering also serves PRN reasons,
 * which do not own administration counts. */
function bodySiteTargetScopeSuffix(
  clause: CanonicalSigClause,
  resolvedSite: ResolvedBodySitePhrase | undefined,
  perTargetNoun: boolean,
  words: CourseLanguage
): string {
  const count = clause.site?.administrationTargetCount;
  const scope = bodySiteTargetScope(count, resolvedSite,
    clause.dose?.unitIdentity ?? clause.dose?.unit, perTargetNoun, clause.dose?.allocation);
  if (scope?.count !== undefined)
    return " (" + (scope.perTarget ? "per administration target; " : "") + words.applicationSites(scope.count) + ")";
  return scope?.perTarget ? " (per administration target)" : "";
}

function formatSite(
  clause: CanonicalSigClause,
  grammar: RouteGrammar,
  directObject = false,
  words: CourseLanguage = ENGLISH_COURSE, locale = "en", explicitPair = false
): RenderedBodySite | undefined {
  let text = clause.site?.text?.trim();
  let resolvedSite = text ? resolveBodySitePhrase(text) : undefined;
  const codingTranslation = localizedValue(clause.site?.coding?.i18n, locale);
  const authoredTranslation = localizedValue(clause.site?.i18n, locale) ??
    (codingTranslation && clause.site?.coding &&
      (!text || text === clause.site.coding.display?.trim() ||
        text === getBodySiteText(clause.site.coding, { postcoordination: false })) ? codingTranslation : undefined);
  const spatial = clause.site?.spatialRelation;
  const renderedSpatialSite = renderSpatialSiteEnglish(spatial, grammar, locale);
  const targetText = renderedSpatialSite?.targetText;
  const spatialSite = renderedSpatialSite?.text;
  const visibleSite = (resolvedSite?.englishObjectText ?? resolvedSite?.displayText ?? text)?.toLowerCase();
  // Compare the same complete wording form on both sides, never supplied codes.
  const sameTarget = renderedSpatialSite?.targetObjectText &&
    visibleSite === renderedSpatialSite.targetObjectText.toLowerCase();
  // A complete localized Site can emit its exact registered relation
  // and target in this locale without borrowing text from a finding.
  const sameLocalizedSource = spatial && text === spatial.sourceText && text && inferMedicationLocale(text) !== "en" &&
    spatial.targetCoding?.code && renderedSpatialSite?.resolvedTarget?.coding?.code === spatial.targetCoding.code &&
    codingSystemWithSnomedDefault(renderedSpatialSite.resolvedTarget.coding) === codingSystemWithSnomedDefault(spatial.targetCoding);
  if (!text || sameTarget || sameLocalizedSource || spatialSite && text.toLowerCase() === spatialSite.toLowerCase()) {
    if (spatialSite) {
      // A spatial target is not the whole administration location. Its code
      // cannot discharge an independently coded finding at that anatomy.
      const scopedSite = spatialSite + bodySiteTargetScopeSuffix(
        clause, renderedSpatialSite.resolvedTarget, false, words);
      return { text: appendSiteRestrictionsEnglish(clause, scopedSite), spatialRelation: spatial };
    }
  }
  if (!text) {
    const display = clause.site?.coding?.display?.trim();
    if (display) {
      text = display.charAt(0).toLowerCase() + display.slice(1);
    } else {
      text = clause.site?.coding?.code?.trim();
    }
    resolvedSite = text ? resolveBodySitePhrase(text) : undefined;
  }
  if (!text) {
    return undefined;
  }
  const normalizedText = resolvedSite?.displayText ?? text;
  const lower = normalizedText.toLowerCase();
  const routeText = clause.route?.text?.trim().toLowerCase();
  const isRectalRoute =
    clause.route?.code === RouteCode["Per rectum"] ||
    routeText === "rectum" ||
    routeText === "rectal";
  const isVaginalRoute =
    clause.route?.code === RouteCode["Per vagina"] ||
    routeText === "vagina" ||
    routeText === "vaginal";
  if (isRectalRoute && (lower === "rectum" || lower === "rectal")) {
    return undefined;
  }
  if (isVaginalRoute && (lower === "vagina" || lower === "vaginal")) {
    return undefined;
  }
  const perTargetDose = doseUnitUsesTargetScope(clause.dose?.unitIdentity ?? clause.dose?.unit, clause.dose?.allocation);
  const perTargetNoun = perTargetDose ? resolvedSite?.definition?.perTargetText : undefined;
  const pairedScope = explicitPair && perTargetNoun
    ? pairedSiteDoseScope(clause.site?.administrationTargetCount, resolvedSite, "en") : undefined;
  const compactNoun = pairedScope ? undefined : perTargetNoun;
  // A stock label must not replace an already authored English synonym.
  const stockTranslation = authoredTranslation && clause.site?.coding &&
    baseLanguageTag(locale) === "en" && inferMedicationLocale(normalizedText) === "en" &&
    // Several nominal forms may share a code. The unchanged localized
    // noun on the selected form still takes its ordinary English article.
    (authoredTranslation === getBodySiteText(clause.site.coding) ||
      (authoredTranslation === text && authoredTranslation === resolvedSite?.definition?.i18n?.en)) &&
    bodySiteWordingIncludesTarget(normalizedText, clause.site.coding, resolvedSite?.coding);
  let selectedTranslation = stockTranslation ? undefined : authoredTranslation;
  if (selectedTranslation && selectedTranslation !== text && clause.site?.text && resolvedSite) {
    selectedTranslation = bodySiteTextWithInheritedLaterality(selectedTranslation, undefined,
      resolvedSite.resolutionCanonical, getInstructionActionLocaleAdapter(locale)) || selectedTranslation;
  }
  if (selectedTranslation && selectedTranslation !== text && resolvedSite?.nominalModifiers?.length) {
    const translatedSite = resolveBodySitePhrase(selectedTranslation, undefined, { allowTerminalModifierInheritance: true });
    // Only a translation of this same nominal head inherits its selected modifiers.
    // Complete provider wording retains its own scope and selected locale.
    if (translatedSite?.resolutionCanonical === resolvedSite.resolutionCanonical) {
      const remaining: string[] = [];
      for (const modifier of resolvedSite.nominalModifiers) {
        if ((translatedSite.nominalModifiers?.indexOf(modifier) ?? -1) < 0) remaining.push(modifier);
      }
      if (remaining.length) selectedTranslation = getInstructionActionLocaleAdapter(locale)
        .bodySiteNominalModifiers?.(selectedTranslation, remaining) || text;
    }
  }
  let noun = compactNoun ?? selectedTranslation ?? resolvedSite?.englishObjectText ?? `the ${normalizedText}`;
  // Coding-only wording is supplemental when the complete authored nominal
  // has no translation of its own; keep every authored qualifier.
  if (!authoredTranslation && clause.site?.coding && inferMedicationLocale(noun) !== "en" &&
      !bodySiteWordingIncludesTarget(noun, clause.site.coding, resolvedSite?.coding)) {
    const label = codingTranslation ?? clause.site.coding.display?.trim() ?? getBodySiteText(clause.site.coding);
    if (label && inferMedicationLocale(label) === "en") noun += ` (${label})`;
  }
  if (compactNoun && resolvedSite?.nominalModifiers?.length) noun += " " + resolvedSite.nominalModifiers.join(" ");
  noun += bodySiteTargetScopeSuffix(clause, resolvedSite, Boolean(perTargetNoun), words);
  // A broader authored site and an independent spatial target both contribute
  // to the phrase. Already complete source wording owns the same target once.
  const renderedResolvedSpatialSite = renderSpatialSiteEnglish(
    resolvedSite?.spatialRelation, grammar, locale);
  const resolvedSpatialSite = renderedResolvedSpatialSite?.text;
  const spatialIncluded = spatialSite && (resolvedSpatialSite?.toLowerCase() === spatialSite.toLowerCase() ||
    lower.includes(spatialSite.toLowerCase()) ||
    renderedSpatialSite?.modifierText && lower.includes(renderedSpatialSite.modifierText.toLowerCase()) ||
    spatial?.relationText && targetText && lower.includes(`${spatial.relationText} ${targetText}`.toLowerCase()));
  if (spatialSite && !spatialIncluded) noun += ` ${renderedSpatialSite?.modifierText ?? spatialSite}`;
  if (pairedScope) noun += ` (dose ${pairedScope})`;
  const wordingCoding = resolvedSite?.features.kind === "locative" ? undefined : resolvedSite?.coding;
  const spatialRelation = !spatialSite || spatialIncluded ? resolvedSite?.spatialRelation : undefined;
  if (resolvedSite?.features.kind === "locative" || directObject)
    return { text: appendSiteRestrictionsEnglish(clause, noun), wordingCoding, spatialRelation };
  const preferredPreposition = resolvedSite?.preferredPreposition;
  const primarySiteRelation = instructionGraphPrimarySiteRelation(clause);
  const sourcePreposition = relationHasSemanticClass(primarySiteRelation, "locative")
    ? localizeAdviceRelation(primarySiteRelation, "en")
    : undefined;
  let preposition = sourcePreposition ?? grammar.sitePreposition;
  if (!preposition || (preposition === "to" && preferredPreposition && preferredPreposition !== "to")) {
    preposition = preferredPreposition;
  }
  if (!preposition) {
    preposition = "at";
  }
  return { text: appendSiteRestrictionsEnglish(clause, `${preposition} ${noun}`.trim()), wordingCoding, spatialRelation };
}

function formatIsoCalendarDateEnglish(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/u);
  if (!match) return value;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!months[month - 1] || !day) return value;
  return `${day} ${months[month - 1]} ${match[1]}`;
}

function describeCalendarBoundsEnglish(
  schedule: CanonicalScheduleExpr | undefined
): string | undefined {
  const start = formatIsoCalendarDateEnglish(schedule?.boundsStart);
  const end = formatIsoCalendarDateEnglish(schedule?.boundsEnd);
  if (start && end) return `from ${start} through ${end}`;
  if (start) return `starting ${start}`;
  if (end) return `through ${end}`;
  return undefined;
}

function describeCalendarEventsEnglish(
  schedule: CanonicalScheduleExpr | undefined
): string | undefined {
  const events = schedule?.calendarEvents;
  if (!events?.length) return undefined;
  const parts: string[] = [];
  for (const event of events) {
    const formatted = event.fhirDateTime ?? formatIsoCalendarDateEnglish(event.isoDate);
    if (formatted) parts.push(formatted);
  }
  return parts.length ? `on ${joinWithAnd(parts)}` : undefined;
}

/** Describe typed month-day selection independently of medication amount.
 * @param schedule Calendar-day membership from grammar or a structured import.
 * @returns An English monthly day phrase when a selection is present.
 */
function describeDayOfMonth(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const days = schedule?.dayOfMonth ?? [];
  if (!days.length) return undefined;
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => !index || day === sorted[index - 1] + 1);
  const period = dayOfMonthUsesSingleMonth(schedule) ? " of each month" : "";
  if (sorted.length === 1) return `on day ${sorted[0]}${period}`;
  return contiguous ? `on days ${sorted[0]}–${sorted[sorted.length - 1]}${period}`
    : `on days ${sorted.join(" and ")}${period}`;
}

function describeDayOfWeek(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const dayOfWeek = schedule?.dayOfWeek ?? [];
  if (!dayOfWeek.length) {
    return undefined;
  }
  const days: string[] = [];
  for (const day of dayOfWeek) {
    days.push(DAY_NAMES[day] ?? day);
  }
  if (days.length && schedule?.weekdayOrdinal !== undefined) {
    const names: Record<number, string> = { [-1]: "last", 1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth" };
    const period = dayOfMonthUsesSingleMonth(schedule) ? " of each month" : "";
    return `on the ${names[schedule.weekdayOrdinal]} ${joinWithAnd(days)}${period}`;
  }
  if (days.length && sharesWeeklyPositions(schedule)) return "on eligible days (" + joinWithAnd(days) + ")";
  if (schedule && singleWeeklyDayChoice(schedule)) return "on " + joinLocalizedList(days, "or");
  return days.length ? `on ${joinWithAnd(days)}` : undefined;
}

function describeOccurrenceCapEnglish(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const cap = schedule?.occurrenceCap;
  if (!cap) return undefined;
  const unit = cap.periodUnit === FhirPeriodUnit.Day ? "day"
    : cap.periodUnit === FhirPeriodUnit.Week ? "week"
      : cap.periodUnit === FhirPeriodUnit.Hour ? "hour"
        : cap.periodUnit === FhirPeriodUnit.Month ? "month"
          : cap.periodUnit === FhirPeriodUnit.Year ? "year"
            : cap.periodUnit === FhirPeriodUnit.Minute ? "minute" : cap.periodUnit;
  const period = cap.period === 1 ? unit : `${stripTrailingZero(cap.period)} ${unit}s`;
  return `maximum ${stripTrailingZero(cap.max)} doses per ${period}`;
}

const ENGLISH_DURATION_WORDING: DurationWording = {
  locale: "en", coursePrefix: "for", administrationPrefix: "over",
  administrationShortPrefix: "over", range: " to ", upper: "up to ", lower: "at least ",
  administrationUnit: (unit, value, maximum, short, words) => short ? unit : words.timeUnit(unit, maximum ?? value) ?? unit
};

function shouldUseGenericMedicationObject(clause: CanonicalSigClause): boolean {
  const graph = clause.instructionGraph;
  const index = graph?.primaryOwnership?.administrationActionIndex;
  if (index !== undefined && clause.schedule?.when?.length &&
      graph?.actions[index]?.predicate.semanticClass === "cleanse") return false;
  const methodText = clause.method?.text?.trim();
  switch (methodText) {
    case "Apply sunscreen":
    case "Reapply sunscreen":
    case "Use shampoo":
      return false;
    default:
      return true;
  }
}

function shouldSuppressRoutePhrase(
  clause: CanonicalSigClause,
  grammar: RouteGrammar,
  verb: string
): boolean {
  if (
    clause.route?.code === RouteCode["Topical route"] &&
    resolveMedicationInstructionAction(verb)?.code === "shampoo"
  ) {
    return true;
  }
  if (clause.route?.code !== RouteCode["Oral route"]) {
    return false;
  }
  if (grammar.routePhrase !== "orally") {
    return false;
  }
  switch (verb) {
    case "Drink":
    case "Swallow":
      return true;
    default:
      return false;
  }
}

function realizeTriggeredPrnReasonEnglish(
  reason: CanonicalPrnReasonExpr, localizedText: string | undefined,
  locale = "en", continuingSite?: RenderedBodySite
): string | undefined {
  const text = realizeGeneratedPrnReasonEnglish(reason, localizedText, locale, continuingSite);
  if (reason.triggerPhase === "onset")
    return text ? "at onset of " + text : "as needed (onset reason needs review)";
  return text ? "as needed for " + text : undefined;
}

/** A reviewed qualifier is still available to the graph's ownership
 * check, but the cadence need not display that same wording again. */
function timingTextForCadence(schedule: CanonicalScheduleExpr, reviewNote: string | undefined): string | undefined {
  const text = schedule.timingText;
  return text && reviewNote && dailyEventCountConflict(schedule, schedule.timingCode, schedule.when, schedule.timeOfDay)
    ? undefined : text;
}

export function formatShort(clause: CanonicalSigClause, words: CourseLanguage, resolvedMethod?: SigLongContext["resolvedMethod"], locale = "en", administrationTimingNote?: string): string {
  const schedule = scheduleOf(clause);
  const previewCode = schedule.timingCode && timingPreviewCadenceCode(schedule.timingCode, schedule);
  const codeText = independentTimingText(schedule.timingCode, schedule);
  const timingLabel = timingTextForCadence(schedule, administrationTimingNote);
  const timingText = schedule.timingTextIsLiteral ? timingLabel
    : timingLabel === undefined ? codeText : independentTimingText(timingLabel, schedule);
  const parts: string[] = [];
  const method = companionMethodWording(clause.method, locale, resolvedMethod);
  if (method) parts.push(method);
  let codeEmitted = false;
  const dosePart = formatDoseShort(clause.dose);
  if (dosePart) {
    parts.push(dosePart);
  }
  const technique = administrationTechniqueWording(clause.administrationTechnique);
  if (technique) parts.push(technique.short);
  const routeCode = clause.route?.code;
  const routeText = clause.route?.text || (routeCode && ROUTE_TEXT[routeCode]);
  const routeDisplay = matchRouteDisplay(clause.route?.text, routeCode, true, clause.route?.codingDisplay,
    routeCode && ROUTE_SHORT[routeCode]);
  if (routeDisplay?.kind) {
    if (routeDisplay.kind === "qualified" && clause.route?.codingDisplay !== undefined && routeCode)
      parts.push(ROUTE_SHORT[routeCode] ?? ROUTE_TEXT[routeCode]);
    parts.push(routeDisplay.text);
  } else if (routeCode) {
    const short = ROUTE_SHORT[routeCode];
    if (short) {
      parts.push(short);
    } else if (routeText) {
      parts.push(routeText);
    }
  } else if (routeText) {
    parts.push(routeText);
  }
  const renderedSite = clause.site ? formatSite(clause, resolveRouteGrammar(clause, routeDisplay?.code), false, words, locale) : undefined;
  const sitePart = renderedSite?.text;
  if (sitePart) parts.push(sitePart);
  if (schedule.frequencyWithinDay && frequencyDisplay(schedule, true)?.mode === "treatment-day-count") {
    parts.push(describeFrequency(schedule, words)!);
  } else if (schedule.period === undefined && schedule.periodMax !== undefined && schedule.periodUnit) {
    parts.push(describeFrequency(schedule, words)!);
  } else if (hasDailyRecurrenceAcrossClocks(schedule)) {
    parts.push("daily");
  } else if (schedule.timingCode && previewCode && (!codeText || isCompactIntervalTimingCode(schedule.timingCode)) &&
      (schedule.frequencyMax === undefined || schedule.frequencyMax === schedule.frequency) &&
      (schedule.periodMax === undefined || schedule.periodMax === schedule.period) &&
      timingCodeMatchesRecurrence(schedule)) {
    if (timingText === previewCode || frequencyBesideTimingLabel(schedule, previewCode, timingText))
      parts.push(previewCode);
    // A composed descriptor still owns its independently selected event anchor.
    codeEmitted = previewCode === schedule.timingCode;
  } else if (
    schedule.frequency === undefined && schedule.frequencyMax !== undefined &&
    schedule.periodUnit === FhirPeriodUnit.Day &&
    schedule.period === undefined &&
    (schedule.periodMax === undefined || schedule.periodMax === 1)
  ) {
    parts.push(`<=${stripTrailingZero(schedule.frequencyMax)}x/d`);
  } else if (
    schedule.frequency !== undefined &&
    schedule.frequencyMax !== undefined &&
    schedule.periodUnit === FhirPeriodUnit.Day &&
    (schedule.period === undefined || schedule.period === 1) &&
    (schedule.periodMax === undefined || schedule.periodMax === 1)
  ) {
    parts.push(`${stripTrailingZero(schedule.frequency)}-${stripTrailingZero(schedule.frequencyMax)}x/d`);
  } else if (
    schedule.frequency &&
    schedule.periodUnit === FhirPeriodUnit.Day &&
    (schedule.period === undefined || schedule.period === 1) &&
    (schedule.periodMax === undefined || schedule.periodMax === 1)
  ) {
    parts.push(`${stripTrailingZero(schedule.frequency)}x/d`);
  } else if (schedule.period !== undefined && schedule.periodUnit &&
      !(schedule.periodUnit === FhirPeriodUnit.Month && schedule.period === 1 &&
        (schedule.periodMax === undefined || schedule.periodMax === 1) &&
        schedule.frequency === undefined && schedule.frequencyMax === undefined &&
        (schedule.dayOfMonth?.length ?? 0) > 1)) {
    const base = stripTrailingZero(schedule.period);
    const qualifier =
      schedule.periodMax !== undefined && schedule.periodMax !== schedule.period
        ? `${base}-${stripTrailingZero(schedule.periodMax)}`
        : base;
    const frequency = schedule.frequency;
    const maximum = schedule.frequencyMax;
    if (frequency !== undefined && frequency !== 1 || maximum !== undefined && maximum !== frequency) {
      const count = maximum !== undefined && maximum !== frequency
        ? frequency === undefined ? `<=${stripTrailingZero(maximum)}`
          : `${stripTrailingZero(frequency)}-${stripTrailingZero(maximum)}`
        : stripTrailingZero(frequency!);
      parts.push(`${count}x/${qualifier}${schedule.periodUnit}`);
    } else {
      const interval = `Q${qualifier}${schedule.periodUnit.toUpperCase()}`;
      if (interval !== timingText) parts.push(interval);
    }
  } else if (schedule.frequency !== undefined || schedule.frequencyMax !== undefined) {
    const frequency = schedule.frequency, maximum = schedule.frequencyMax;
    const count = maximum !== undefined && maximum !== frequency
      ? frequency === undefined ? `<=${stripTrailingZero(maximum)}`
        : `${stripTrailingZero(frequency)}-${stripTrailingZero(maximum)}`
      : stripTrailingZero(frequency!);
    parts.push(`${count}x`);
  }
  if (timingText && !(codeEmitted && timingText === schedule.timingCode)) parts.push(timingText);
  const hasEventOffset = schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined;
  const eventSchedule = codeEmitted && !hasEventOffset ? schedule : timingEventPreviewSchedule(schedule)!;
  if (eventSchedule.when?.length) {
    parts.push(eventSchedule.offset !== undefined || eventSchedule.offsetMin !== undefined || eventSchedule.offsetMax !== undefined
      ? collectWhenPhrases(eventSchedule).join(" ") : eventSchedule.when.join(" "));
  }
  if (schedule.activityTiming?.length) parts.push(...formatActivityTimingEnglish(schedule, locale));
  const eventWindow = describeEventWindowEnglish(schedule, words);
  if (eventWindow) parts.push(eventWindow);
  if (schedule.dayOfMonth?.length) {
    parts.push(describeDayOfMonth(schedule)!);
  }
  if (schedule.dayOfWeek?.length && !calendarExclusionOwnsWeekdayDisplay(clause)) {
    const days: string[] = [];
    for (const day of schedule.dayOfWeek) {
      days.push(day.charAt(0).toUpperCase() + day.slice(1, 3));
    }
    const ordinal = schedule.weekdayOrdinal;
    parts.push(days.join(",") + (ordinal === undefined ? "" : `(${ordinal === -1 ? "last" : ordinal})`));
  }
  if (schedule.timeOfDay?.length) {
    const times: string[] = [];
    for (const time of schedule.timeOfDay) {
      times.push(time.length > 5 && Number(time.slice(6)) !== 0 ? time : time.slice(0, 5));
    }
    parts.push(times.join(","));
  }
  if (schedule.calendarEvents?.length) {
    parts.push(`@${schedule.calendarEvents.map((event) => event.fhirDateTime ?? event.isoDate).join(",")}`);
  }
  if (schedule.boundsStart) {
    parts.push(`from${schedule.boundsStart}`);
  }
  if (schedule.boundsEnd) {
    parts.push(`thru${schedule.boundsEnd}`);
  }
  if (schedule.countMax !== undefined) {
    parts.push(schedule.count === undefined ? `x<=${stripTrailingZero(schedule.countMax)}`
      : `x${stripTrailingZero(schedule.count)}-${stripTrailingZero(schedule.countMax)}`);
  } else if (schedule.count !== undefined) {
    parts.push(`x${stripTrailingZero(schedule.count)}`);
  }
  const administrationDuration = describeAdministrationDuration(schedule, true, words, ENGLISH_DURATION_WORDING, undefined, locale);
  if (administrationDuration) parts.push(administrationDuration);
  const durationShort = formatDurationShort(schedule);
  if (durationShort) {
    parts.push(durationShort);
  }
  const occurrenceCap = describeOccurrenceCapEnglish(schedule);
  if (occurrenceCap) parts.push(occurrenceCap);
  const clockWindow = describeClockWindow(schedule, ENGLISH_CLAUSE_TIMING);
  if (clockWindow) parts.push(clockWindow);
  if (administrationTimingNote) parts.push("(" + administrationTimingNote + ")");
  if (clause.prn?.enabled) {
    const hasOnset = clause.prn.reasons?.length
      ? clause.prn.reasons.some(reason => reason.triggerPhase === "onset")
      : clause.prn.reason?.triggerPhase === "onset";
    const reason = getLocalizedCanonicalPrnReasonText(clause.prn.reason, clause.prn.reasons, locale, undefined,
      (item, text) => (hasOnset ? realizeTriggeredPrnReasonEnglish : realizeGeneratedPrnReasonEnglish)(
        item, text, locale));
    if (reason) {
      parts.push(hasOnset ? reason : `PRN ${reason}`);
    } else {
      parts.push("PRN");
    }
  }
  if (!parts.length && clause.method) parts.push(resolveMethodVerb(clause, resolveRouteGrammar(clause, routeDisplay?.code), resolvedMethod));
  return parts.filter(Boolean).join(" ") + (administrationTimingNote ? "." : "");
}


function applyEnglishAdministrationModality(verb: string, clause: CanonicalSigClause): string {
  const modality = instructionGraphPrimaryAdministrationModality(clause);
  const prefix = modality ? EN_POSITIVE_MODALITY_PREFIX[modality] : undefined;
  if (!prefix) return verb;
  return `${prefix}${verb.charAt(0).toLowerCase()}${verb.slice(1)}`;
}

export function formatLong(clause: CanonicalSigClause, options: TimingSummaryOptions | undefined, words: CourseLanguage,
  resolvedMethod?: SigLongContext["resolvedMethod"], authoredPrimary?: string,
  deferredDirections?: NativePrimaryDirections, requestedLocale = "en",
  administrationTimingNote?: string, displayedWarnings?: Set<string>): string {
  const adapterLocale = getInstructionActionLocaleAdapter(requestedLocale).locale;
  const locale = baseLanguageTag(requestedLocale) === baseLanguageTag(adapterLocale) ? requestedLocale : adapterLocale;
  const adviceLocale = clause.additionalInstructions?.length || clause.patientInstructionI18n
    ? options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale : locale;
  let condition = clause.clinicalAdjuncts?.condition;
  const hasCanonicalAdministration = Boolean(administrationTimingNote) || canonicalClauseHasAdministrationSemantics(clause);
  const hasCalendarQualifiers = Boolean(clause.clinicalAdjuncts?.excludedDates?.length || clause.clinicalAdjuncts?.excludedWeekdays?.length);
  const schedule = scheduleOf(clause);
  const routeDisplay = matchRouteDisplay(clause.route?.text, clause.route?.code, true, clause.route?.codingDisplay);
  const grammar = resolveRouteGrammar(clause, routeDisplay?.code);
  const baseVerb = resolveMethodVerb(clause, grammar, resolvedMethod);
  const companionVerb = companionMethodWording(clause.method, requestedLocale, resolvedMethod, options);
  const preparationSuppliesDose = instructionGraphPreparationOwnsDose(clause, options);
  const explicitDosePart = preparationSuppliesDose ? undefined : formatDoseLong(clause.dose);
  let integratedThinLayer: CanonicalAdditionalInstructionExpr | undefined;
  let instructionEvent: EventTiming | undefined;
  let temporalQualifiers: Map<CanonicalAdditionalInstructionExpr, string> | undefined;
  let independentTemporalInstructions: Map<CanonicalAdditionalInstructionExpr, string> | undefined;
  const roundTrip = options?.realizationMode === "roundtrip";
  const methodDefinition = resolvedMethod ?? resolveMedicationInstructionAction(clause.method?.text ?? baseVerb);
  const bareWindow = bareMedicationClockWindow(clause, methodDefinition);
  for (const instruction of clause.additionalInstructions ?? []) {
    const temporal = roundTrip ? undefined : localizedTemporalInstruction(instruction, adviceLocale);
    const event = temporal?.argument && argumentEventTiming(temporal.argument);
    if (temporal && (temporal.placement === "independent" || separateClockAdvice(schedule, event))) {
      (independentTemporalInstructions ??= new Map()).set(instruction, temporal.text);
      continue;
    }
    if (temporal && hasCanonicalAdministration) {
      const qualifier = displayedTimingQualifier(schedule);
      instructionEvent = event;
      const covered = qualifier && instructionEvent === qualifier &&
        temporal.text === EN_TIMING_GRAMMAR.whenText[qualifier];
      (temporalQualifiers ??= new Map()).set(instruction, covered ? "" : temporal.text);
      continue;
    }
    if (!hasCanonicalAdministration || explicitDosePart || integratedThinLayer) continue;
    const coding = applicationAdviceWording(instruction, adviceLocale);
    if (!coding || "predicate" in coding || coding.code !== SPREAD_THINLY_INSTRUCTION_CODE) continue;
    if (coding !== instruction.coding && (methodDefinition?.code !== "apply" || preparationSuppliesDose || clause.dose))
      continue;
    // The wire attachment retains the selected administration's own Manner.
    // Emitting a second Apply command instead creates another occurrence.
    if (roundTrip) {
      const frame = instruction.frames?.length === 1 ? instruction.frames[0] : undefined;
      const manner = frame?.args.length === 1 ? frame.args[0] : undefined;
      if (preparationSuppliesDose || clause.dose || instruction.attachment !== "administration" ||
          methodDefinition?.code !== "apply" || frame?.predicate.lemma !== methodDefinition.code ||
          frame.modality || frame.polarity === "negate" || frame.relation ||
          manner?.role !== "manner" || manner.relation || manner.coding?.code !== coding.code) continue;
    }
    const system = codingSystemWithSnomedDefault(coding);
    const definition = system !== undefined
      ? findAdditionalInstructionDefinitionByCoding(system, coding.code) : undefined;
    const authored = selectedInstructionTranslation(instruction, adviceLocale) ?? instruction.text ?? coding.display;
    if (definition && isStockAdditionalInstructionWording(authored, definition)) integratedThinLayer = instruction;
  }
  const wording = medicationInstructionActionLocaleRealizerConfig(methodDefinition?.realizerConfig, locale);
  // The explicit count already names the product incorporated into the
  // Method. Preserve a separately authored, translated or custom verb.
  const counted = !resolvedMethod && explicitDosePart && wording?.implicitMedicationObject &&
    methodDefinition?.methodRouteOverride && methodDefinition.methodRouteOverride === clause.route?.code &&
    baseVerb === methodDefinition.display && clause.dose?.unit &&
    DEFAULT_UNIT_BY_ROUTE[methodDefinition.methodRouteOverride] === clause.dose.unit;
  const verb = applyEnglishAdministrationModality(
    companionVerb ?? (counted ? methodDefinition.administrationMethod?.display : undefined) ?? baseVerb, clause);
  let directSiteObject = !explicitDosePart && Boolean(wording?.directSiteObject);
  // A cleansing action whose sole complement is the selected direct Site
  // takes that Site as its object. A preparation can also name the material
  // separately. Neither calls for inserting a generic medication.
  if (!directSiteObject && clause.site &&
      methodDefinition?.realizer === "site-relation" && !methodDefinition.applicationVerb) {
    const graph = clause.instructionGraph;
    const index = graph?.primaryOwnership?.administrationActionIndex;
    const action = index === undefined ? undefined : graph?.actions[index];
    const unmeasured = !clause.dose && !graph?.primaryOwnership?.dose && wording?.directSiteObject === undefined &&
      action?.predicate.semanticClass === "cleanse" && action.args.length === 1;
    if ((preparationSuppliesDose || unmeasured) && action && actionMatchesCanonicalMethod(action, clause))
      directSiteObject = action.args.some(arg => !arg.relation && siteArgumentCoveredByClause(arg, clause));
  }
  const dosePart = explicitDosePart ?? (
    integratedThinLayer ? "a thin layer" :
    !bareWindow && (roundTrip || !preparationSuppliesDose) && !directSiteObject &&
      !wording?.implicitMedicationObject && shouldUseGenericMedicationObject(clause) ? "the medication" : undefined
  );
  const renderedSite = formatSite(clause, grammar, directSiteObject, words, options?.i18n?.locale ?? options?.locale ?? locale,
    Boolean(explicitDosePart) && usesExplicitPairedSiteWording(options));
  const sitePart = renderedSite?.text;
  const retainedRoute = routeDisplay?.kind ? routeDisplay : undefined;
  let routePart = !retainedRoute && shouldSuppressRoutePhrase(clause, grammar, baseVerb)
    ? undefined
    : buildRoutePhrase(clause, grammar, Boolean(sitePart), retainedRoute);
  // A bare care verb already supplies its own default route. Adding the
  // display adverb inside an authored coordination can create a new Object
  // on a cold parse. A separately stated Route or measured Method is not
  // implicit and keeps its wording.
  const graph = clause.instructionGraph, endpoint = graph?.primaryOwnership?.administrationActionIndex;
  const bareCare = endpoint !== undefined && graph?.actions[endpoint];
  if (routePart && !retainedRoute && !clause.dose && !graph?.primaryOwnership?.dose &&
      bareCare && !bareCare.args.length && methodDefinition?.procedural &&
      methodDefinition.verbRouteHint === clause.route?.code && actionMatchesCanonicalMethod(bareCare, clause) &&
      !clause.evidence?.some(item => item.lexicalCategory === "route") &&
      graph?.connectorSpans?.some(link => link.actionEndpoints?.leftActionIndex === endpoint ||
        link.actionEndpoints?.rightActionIndex === endpoint)) routePart = undefined;
  if (bareWindow) routePart = undefined;
  else if (roundTrip && clause.route?.code && !retainedRoute) {
    routePart = explicitRoundTripRoutePhrase(clause.route.code) ?? routePart;
  }
  const graphSourceMatchesLocale = !clause.instructionGraph?.sourceLocale ||
    baseLanguageTag(clause.instructionGraph.sourceLocale) === baseLanguageTag(locale);
  const primaryGraphAction = roundTrip
    ? instructionGraphRoundTripPrimaryAction(clause)
    : undefined;
  // If whole-source replay is unavailable in this locale, an action's partial
  // source cannot stand in for its independently structured cadence.
  const needsCurrentPrimary = Boolean(primaryGraphAction && (
    !graphSourceMatchesLocale || !primaryGraphAction.sourceText.trim() || clause.sourceProjectionVerified === false ||
    schedule.clockWindow || administrationTimingNote ||
    !preparationSuppliesDose && !instructionGraphMatchesDose(clause) && instructionGraphSourceConflictsWithDose(clause, options)
  ));
  const richPrimaryGraphAction = !roundTrip || !primaryGraphAction
    ? instructionGraphRichPrimaryAction(clause, locale)
    : needsCurrentPrimary ? primaryGraphAction : undefined;
  const richPrimaryCoverage: ActionRealizationCoverage | undefined = richPrimaryGraphAction &&
    (clause.schedule?.when?.length === 1 || clause.schedule?.activityTiming?.length)
    ? { singleScheduledEvent: false, trackTime: clause.schedule?.when?.length === 1 } : undefined;
  const amountOwner = richPrimaryGraphAction && clause.instructionGraph
    ? primaryDoseAmountOwner(clause.instructionGraph, clause) ?? null : undefined;
  const richPrimaryPreparations: string[] | undefined = richPrimaryGraphAction && options?.realizationMode !== "roundtrip" ? [] : undefined;
  const stopPhrases: string[] | undefined = richPrimaryPreparations ? [] : undefined;
  const richPrimaryGraphText = richPrimaryGraphAction
    ? realizeRichPrimaryWithCanonicalDose(richPrimaryGraphAction, clause, locale, options,
        richPrimaryCoverage, amountOwner, richPrimaryPreparations, stopPhrases)
    : undefined;
  const richPrimaryCoversSingleEvent = richPrimaryCoverage?.singleScheduledEvent === true;
  const primaryConditions: InstructionGraphPrimaryCondition[] | undefined =
    clause.instructionGraph?.relations?.length ? [] : undefined;
  const positionedGraph = Boolean(clause.instructionGraph?.primaryAdministrationSpan);
  const positionedRoundTrip = Boolean(roundTrip && positionedGraph);
  const instructionPreview = realizeClauseInstructions(clause, adviceLocale, {
    includeWarnings: true,
    omitCanonicalAdministration: clause,
    amountOwner,
    instructionActionMap: options?.instructionActionMap,
    preferSourceText: roundTrip,
    roundtripSafe: roundTrip,
    omitRenderedAction: primaryGraphAction ?? richPrimaryGraphAction,
    primaryConditions,
    displayedWarnings
  }, instruction => {
    const independent = independentTemporalInstructions?.get(instruction);
    return independent === undefined ? formatAdditionalInstruction(instruction, baseVerb, adviceLocale)
      : formatPatientInstructionSentence(independent, false);
  },
    [...(integratedThinLayer ? [integratedThinLayer] : []), ...(temporalQualifiers?.keys() ?? [])]);
  if (condition && instructionPreview.renderedWithholdingCondition === condition) condition = undefined;
  let body = "";
  let timingText: string | undefined;
  let richGraphAdministrationSentence: string | undefined;
  if (hasCanonicalAdministration) {
    const remaining = remainingEventCadence(schedule, instructionPreview.renderedDoseClocks);
    const standaloneOccurrenceCount = describeStandaloneOccurrenceCount(schedule);
    const alternateEventCadence = options?.realizationMode !== "roundtrip"
      ? describeAlternateEventCadenceEnglish(schedule)
      : undefined;
    const cadence =
      alternateEventCadence ??
      describeFrequency(remaining, words) ??
      standaloneOccurrenceCount ??
      describeFrequencyCount(inferDailyOccurrenceCount(schedule, options));
    const eventParts = alternateEventCadence ? [] : collectWhenPhrases(schedule, options);
    if (temporalQualifiers) for (const phrase of temporalQualifiers.values()) if (phrase) eventParts.push(phrase);
    const timingLabel = timingTextForCadence(schedule, administrationTimingNote);
    timingText = schedule.timingTextIsLiteral ? timingLabel
      : independentTimingText(timingLabel ?? schedule.timingCode, schedule);
    let frequencyPart = frequencyBesideTimingLabel(schedule, cadence, timingText);
    // Use the short standard code beside its independent whole label only
    // when that code names the exact cadence already rendered from the repeat.
    if (frequencyPart && timingText && schedule.timingTextIsLiteral && schedule.timingCode) {
      const code = schedule.timingCode.toUpperCase();
      if (TIMING_CODE_HOURLY_PERIODS[code] && matchesCadenceArgument(code, frequencyPart.toLowerCase())) {
        frequencyPart = frequencyBesideTimingLabel(schedule, code, timingText);
        if (frequencyPart) timingText = "(" + timingText + ")";
      }
    }
    if (timingText) eventParts.push(timingText);
    // The registered "while awake" instruction already says the WAKE-to-bedtime
    // window in the patient's words; the coded window stays in the schedule.
    const windowStatedByInstruction = schedule.eventWindow?.start === EventTiming.Wake &&
      schedule.eventWindow.end === EventTiming["Before Sleep"] &&
      clause.additionalInstructions?.some(instruction =>
        /^(?:only )?while awake(?: only)?$/iu.test(instruction.text?.trim() ?? ""));
    const eventWindowPart = windowStatedByInstruction ? undefined : describeEventWindowEnglish(schedule, words);
    let clockPart: string | undefined;
    if (schedule.timeOfDay?.length) {
      const timeStrings: string[] = [];
      for (const time of schedule.timeOfDay) {
        if ((instructionPreview.renderedDoseClocks?.indexOf(time) ?? -1) >= 0) continue;
        const parts = time.split(":");
        const hours = Number(parts[0]);
        const minutes = Number(parts[1]);
        if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
          continue;
        }
        const isAm = hours < 12;
        const displayHours = hours % 12 || 12;
        const displayMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
        const seconds = parts[2] && Number(parts[2]) !== 0 ? `:${parts[2]}` : "";
        timeStrings.push(`${displayHours}:${displayMinutes}${seconds}${isAm ? " am" : " pm"}`);
      }
      if (timeStrings.length) {
        clockPart = `at ${singleWeeklyAllowance(schedule) ? joinLocalizedList(timeStrings, "or") : timeStrings.join(", ")}`;
        addLocalizedClock(schedule, eventParts, clockPart, EN_TIMING_GRAMMAR,
          temporalQualifiers?.size === 1 ? instructionEvent : undefined);
      }
    }
    const timing = combineFrequencyAndEvents(remaining, frequencyPart, eventParts, options);
    const dayPart = calendarExclusionOwnsWeekdayDisplay(clause) ? undefined : describeDayOfWeek(schedule);
    const monthDayPart = describeDayOfMonth(schedule);
    const calendarEventPart = describeCalendarEventsEnglish(schedule);
    const calendarBoundsPart = describeCalendarBoundsEnglish(schedule);
    const singleOccurrence = condition && condition.kind !== "not" ? "once" : "once only";
    const countPart = schedule.countMax !== undefined && !standaloneOccurrenceCount
      ? schedule.count === undefined
        ? `for up to ${stripTrailingZero(schedule.countMax)} doses`
        : schedule.count === schedule.countMax
          ? schedule.count === 1 ? singleOccurrence : `for ${stripTrailingZero(schedule.count)} doses`
          : `for ${stripTrailingZero(schedule.count)} to ${stripTrailingZero(schedule.countMax)} doses`
      : schedule.count !== undefined && !standaloneOccurrenceCount
        ? schedule.count === 1
          ? singleOccurrence
          : `for ${stripTrailingZero(schedule.count)} doses`
        : undefined;
    const wordingLocale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? locale;
    const administrationDurationPart = describeAdministrationDuration(schedule, false, words, ENGLISH_DURATION_WORDING,
      undefined, wordingLocale);
    const durationPart = describeDuration(schedule, words, ENGLISH_DURATION_WORDING);
    const occurrenceCapPart = describeOccurrenceCapEnglish(schedule);
    // Shared nominal and finite complements each need only one lead.
    // A mixed list keeps the appropriate complement form for each reason.
    const reasons = clause.prn?.reasons?.length ? clause.prn.reasons : clause.prn?.reason && [clause.prn.reason];
    let onset = false;
    let predicates: Map<CanonicalPrnReasonExpr, string> | undefined;
    if (reasons) for (const item of reasons) {
      if (item.triggerPhase === "onset") onset = true;
      else {
        // Keep the authored IF on a complete opaque state. Its source text
        // supplies the clause, without asserting a translation or a coding.
        const p = item.predicate ?? item.conjunction;
        const authored = p && ("operator" in p || !p.quantity && !p.measurement && !p.aspect) &&
          !hasCurrentNominalPrnWording(item) && !item.i18n && p.text === item.text ? p.text : undefined;
        const body = prnPredicateWording(item, wordingLocale, "if") ?? authored;
        if (body) (predicates ??= new Map()).set(item, body);
      }
    }
    const mixed = predicates && predicates.size !== reasons?.length ? predicates : undefined;
    const reason = getLocalizedCanonicalPrnReasonText(clause.prn?.reason, clause.prn?.reasons, wordingLocale, undefined,
      (item, text) => {
        const site = !roundTrip && !directSiteObject && !richPrimaryGraphText ? renderedSite : undefined;
        if (onset && !predicates?.has(item)) return realizeTriggeredPrnReasonEnglish(item, text, wordingLocale, site);
        const body = realizeGeneratedPrnReasonEnglish(item, predicates?.get(item) ?? text, wordingLocale, site);
        if (!body || !mixed) return body;
        if (mixed.has(item)) return (onset ? "as needed if " : "if ") + body;
        return "for " + body;
      });
    const asNeededPart = clause.prn?.enabled
      ? onset ? reason : !reason ? "as needed" : mixed ? "as needed " + reason
        : (predicates ? "as needed if " : prnReasonLead(reason)) + reason
      : undefined;

    const timingParts: LongAdministrationTimingParts = {
      frequency: timing.frequency, event: timing.event, eventWindow: eventWindowPart,
      clockWindow: describeClockWindow(schedule, ENGLISH_CLAUSE_TIMING, bareWindow),
      activities: formatActivityTimingEnglish(schedule, options?.i18n?.locale ?? options?.locale ?? locale,
        richPrimaryGraphText ? richPrimaryCoverage?.activityTimings : undefined), calendarEvents: calendarEventPart,
      dayOfWeek: dayPart, dayOfMonth: monthDayPart, calendarBounds: calendarBoundsPart,
      count: countPart, administrationDuration: administrationDurationPart,
      duration: durationPart, occurrenceCap: occurrenceCapPart,
      administrationNote: administrationTimingNote
    };

    const segments: string[] = [];
    if (dosePart) {
      segments.push(dosePart);
    }
    // An activity can take a locative of its own. Keep the selected
    // spatial complement with the administration it qualifies.
    const siteWithDose = directSiteObject || (
      options?.sitePlacement !== "trailing" && clause.site?.spatialRelation && timingParts.activities.length > 0
    );
    if (siteWithDose && sitePart) {
      segments.push(sitePart);
    }
    if (routePart) {
      segments.push(routePart);
    }
    appendLongAdministrationTiming(segments, timingParts);
    const technique = administrationTechniqueWording(clause.administrationTechnique);
    if (technique) segments.push(technique.continuation);
    // A trailing spatial phrase after a finding describes that finding;
    // print the independently selected application site before its PRN.
    const siteBeforeNeed = roundTrip || options?.sitePlacement !== "trailing" && clause.site?.spatialRelation &&
      getBodySiteRelationRealization(clause.site.spatialRelation.relationText, "en")?.strategy === "prefix";
    if (siteBeforeNeed && !siteWithDose && sitePart && asNeededPart) {
      segments.push(sitePart);
    }
    if (asNeededPart) {
      if (deferredDirections?.courseEvent) deferredDirections.frontedNeed = asNeededPart;
      else segments.push(asNeededPart);
    }
    if (sitePart && !siteWithDose && !(siteBeforeNeed && asNeededPart)) {
      segments.push(sitePart);
    }
    body = segments.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const graphRegimenTail = richPrimaryGraphText && richPrimaryGraphAction
      ? richGraphAdministrationTail(clause, richPrimaryGraphAction, timingParts, {
          route: routePart, frequencyWithoutEvent: frequencyPart,
          independentTiming: temporalQualifiers
            ? [...temporalQualifiers.values(), timingText].filter(Boolean).join(" ") : timingText,
          clock: clockPart, asNeeded: deferredDirections?.frontedNeed ? undefined : asNeededPart, site: sitePart,
          coversSingleEvent: richPrimaryCoversSingleEvent
        })
      : [];
    richGraphAdministrationSentence = richPrimaryGraphText
      ? formatPatientInstructionSentence(
          [richPrimaryGraphText, ...graphRegimenTail, ...(richPrimaryPreparations ?? []), ...(stopPhrases ?? [])]
            .filter(Boolean).join(" ")
        )
      : undefined;
  }
  const preGraphInstruction = instructionPreview.pre;
  const postGraphInstruction = instructionPreview.post;
  const graphInstruction = instructionPreview.whole ?? postGraphInstruction;
  const preFlowsIntoAdministration = instructionPreview.preFlowsIntoAdministration;
  // A source-backed contrast already joins the English post-action.
  const postFlowsFromAdministration = instructionPreview.postFlowsFromAdministration &&
    !instructionGraphPostAdministrationDiscourseConnector(clause.instructionGraph!);
  // Graph and additional-instruction previews already own complete wording.
  // Only the separate unstructured patient fallback may add an implicit verb.
  const patientInstruction = postFlowsFromAdministration
    ? undefined : formatPatientInstructionSentence(graphInstruction, false);
  const fallbackPatientInstruction = formatPatientInstructionSentence(instructionPreview.patient, !clause.instructionGraph);
  const trailingInstructionText = [patientInstruction, fallbackPatientInstruction]
    .filter(Boolean).join(" ").trim() || undefined;
  const hasExplicitMethod = hasExplicitAdministrationMethod(clause);
  if (
    !authoredPrimary && !deferredDirections?.courseEvent && !hasCalendarQualifiers && !schedule.clockWindow && roundTrip &&
    (!hasExplicitMethod || primaryGraphAction && (!needsCurrentPrimary ||
      !administrationTimingNote && clause.sourceProjectionVerified === undefined &&
      clause.instructionGraph?.sourceProjectionVerified === false)) && graphSourceMatchesLocale &&
    (!condition || clause.sourceProjectionVerified !== false)
  ) {
    const source = instructionGraphRoundTripSource(clause, options);
    if (source) return source;
  }
  if (!hasCanonicalAdministration) {
    const parts = [formatPatientInstructionSentence(preGraphInstruction, false),
      formatPatientInstructionSentence(graphInstruction, false), fallbackPatientInstruction]
      .filter((value): value is string => Boolean(value));
    if (deferredDirections?.current || authoredPrimary || hasCalendarQualifiers ||
        condition && instructionPreview.renderedWithholdingCondition !== condition) {
      const primary = composeNativePrimaryDirections(
        authoredPrimary ? "" : verb, authoredPrimary, condition, words, deferredDirections, clause, adviceLocale);
      parts.unshift(parts.length ? formatPatientInstructionSentence(primary)! : primary);
    }
    return parts.join(" ").trim() || `${verb}.`;
  }
  const leadingInstructionText = preFlowsIntoAdministration
    ? undefined
    : preGraphInstruction
      ? formatPatientInstructionSentence(preGraphInstruction, false)
      : undefined;
  const graphCanStandAlone = instructionGraphCanStandAlone(
    clause, timingText ?? administrationTimingNote, richPrimaryGraphAction,
    trailingInstructionText, primaryConditions, preparationSuppliesDose
  );
  if (graphCanStandAlone && !preGraphInstruction && !authoredPrimary && !deferredDirections?.courseEvent && !deferredDirections?.current) return condition
    ? appendClinicalConditionText(trailingInstructionText as string, condition, words, adviceLocale)
    : trailingInstructionText as string;
  const primarySourceSentence = primaryGraphAction && !needsCurrentPrimary
    ? formatPatientInstructionSentence(primaryGraphAction.sourceText)
    : undefined;
  const primaryActionIndex = primaryGraphAction
    ? clause.instructionGraph?.actions.indexOf(primaryGraphAction)
    : undefined;
  const entersPrimaryWithThen = primaryActionIndex !== undefined && primaryActionIndex >= 0
    ? clause.instructionGraph?.relations?.some((relation) =>
        relationHasSemanticClass(relation.kind, "sequence") && relation.toActionIndex === primaryActionIndex &&
        relation.fromActionIndex !== undefined
      )
    : false;
  const graphContinuesWithThen = instructionGraphActionHasSequenceSuccessor(clause, richPrimaryGraphAction);
  const sequenceRelation = getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation");
  if (!sequenceRelation) throw new Error("Missing declarative default sequence relation");
  const sequenceSurface = localizeAdviceRelation(sequenceRelation, locale) ?? sequenceRelation;
  const compose = (base: string): string => {
    let effectiveBase = richGraphAdministrationSentence ?? primarySourceSentence ?? base;
    effectiveBase = composeNativePrimaryDirections(effectiveBase, authoredPrimary, condition, words, deferredDirections, clause, adviceLocale);
    // Independent graph conditions remain attached to this administration
    // alongside its current structured clinical guard.
    if (primaryConditions?.length)
      effectiveBase = attachInstructionGraphPrimaryConditions(effectiveBase, primaryConditions, locale, Boolean(condition));
    if (preFlowsIntoAdministration && preGraphInstruction) {
      const rawPre = preGraphInstruction.replace(/[.!?]+$/, "");
      const pre = rawPre ? rawPre.charAt(0).toUpperCase() + rawPre.slice(1) : rawPre;
      const separator = instructionPreview.preAdministrationSeparator ?? `; ${sequenceSurface} `;
      effectiveBase = `${pre}${separator}${effectiveBase.charAt(0).toLowerCase()}${effectiveBase.slice(1)}`;
    }
    if (postFlowsFromAdministration && postGraphInstruction) {
      const post = postGraphInstruction.charAt(0).toLowerCase() + postGraphInstruction.slice(1);
      const separator = instructionPreview.postAdministrationSeparator ?? `; ${sequenceSurface} `;
      effectiveBase = `${effectiveBase.replace(/[.!?]+$/, "")}${separator}${post}`;
      if (!/[.!?]$/.test(effectiveBase)) effectiveBase += ".";
    }
    if (deferredDirections?.current && trailingInstructionText)
      effectiveBase = formatPatientInstructionSentence(effectiveBase)!;
    if (leadingInstructionText && effectiveBase && entersPrimaryWithThen) {
      const leading = leadingInstructionText.replace(/[.!?]+$/, "");
      return [
        `${leading}; ${sequenceSurface} ${effectiveBase.charAt(0).toLowerCase()}${effectiveBase.slice(1)}`,
        trailingInstructionText
      ].filter(Boolean).join(" ").trim();
    }
    if (leadingInstructionText && instructionPreview.preAdministrationSequence)
      effectiveBase = `${sequenceSurface.charAt(0).toUpperCase()}${sequenceSurface.slice(1)} ${effectiveBase.charAt(0).toLowerCase()}${effectiveBase.slice(1)}`;
    const effectiveTrailing = trailingInstructionText && graphContinuesWithThen
      ? `${sequenceSurface.charAt(0).toUpperCase()}${sequenceSurface.slice(1)} ${trailingInstructionText.charAt(0).toLowerCase()}${trailingInstructionText.slice(1)}`
      : trailingInstructionText;
    if (deferredDirections?.postInstructions && effectiveTrailing && postGraphInstruction &&
        !leadingInstructionText && !preFlowsIntoAdministration && !postFlowsFromAdministration &&
        !graphContinuesWithThen && !fallbackPatientInstruction) {
      deferredDirections.postInstructions.push(effectiveTrailing);
      return effectiveBase;
    }
    return [leadingInstructionText, effectiveBase, effectiveTrailing].filter(Boolean).join(" ").trim();
  };
  if (!body) {
    // A Method without a dose or timing phrase can still own a complete
    // primary Action or introduce a selected continuation. Compose both
    // through the same graph, including its connector and qualifiers.
    const needsVerb = hasExplicitMethod || preparationSuppliesDose ||
      !deferredDirections?.courseEvent && !deferredDirections?.current && !authoredPrimary && !hasCalendarQualifiers &&
      !trailingInstructionText && !leadingInstructionText && !preGraphInstruction && !primaryConditions?.length;
    return compose(needsVerb ? `${verb}.` : "");
  }
  return compose(`${verb} ${body}.`);
}

function formatAdditionalInstruction(instruction: CanonicalAdditionalInstructionExpr, verb: string, locale: string): string | undefined {
  const system = codingSystemWithSnomedDefault(instruction.coding);
  const translation = selectedInstructionTranslation(instruction, locale);
  let text: string | undefined;
  const selected = applicationAdviceWording(instruction, locale);
  if (selected && "predicate" in selected) text = realizeSelectedInstructionAction(selected, locale);
  else if (instruction.coding?.code === SLOWLY_QUALIFIER_CODE) {
    const definition = system !== undefined
      ? findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code) : undefined;
    const authored = translation ?? instruction.text ?? instruction.coding.display;
    text = !translation && definition && isStockAdditionalInstructionWording(authored, definition)
      ? verb ? `${verb} slowly` : "Slowly"
      : authored;
  } else if (!translation && isEmptyStomachInstruction(instruction)) text = "On an empty stomach";
  else text = translation ?? instruction.text ?? instruction.coding?.display ?? (
    instruction.coding?.code && system !== undefined
      ? findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code)?.text : undefined
  );
  text ??= instruction.frames?.length ? realizeAdviceFramesText(instruction.frames, "en") : undefined;
  text ??= retainedInstructionWording(instruction);
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  const sentence = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
