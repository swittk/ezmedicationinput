import { sameBodySiteSpatialRelation } from "../../body-site-spatial";


import { EVENT_TIMING_TOKENS, TIMING_ABBREVIATIONS, ROUTE_TEXT, splitBodySiteLaterality } from "../../maps";
import { defaultSymptomDefinitionByCoding, readDefaultSymptomDefinition } from "../../symptom-terminology";
import { inferMedicationLocale } from "../../locale-detection";
import { getBodySiteText } from "../../body-site-lookup";
import { normalizeUnit, registeredUnitSymbol } from "../../unit-lexicon";
import { parseSnomedFindingSitePostcoordinationCode } from "../../snomed-postcoordination";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "../../snomed";
import { joinLocalizedList, normalizeLoosePhraseKey } from "../../utils/text";
import { ENGLISH_COURSE, ENGLISH_DAY_NAMES, ENGLISH_CLAUSE_TIMING, matchRouteDisplay, type RetainedRouteDisplay } from "../../locales/course/en";
import type { CourseLanguage } from "../../localization";
import { canonicalClauseHasAdministrationSemantics } from "../../ir";
import { collectLocalizedWhenPhrases, combineLocalizedFrequencyAndEvents, appendLocalizedClockAndQualifiers, calendarCycleSummary, administrationAdvice, type LocalizedTimingGrammar } from "../../localized-timing";

import { appendClinicalConditionText, resolveSigWordingLocale, type SigLongContext, type SigDoseScope } from "../../i18n";
import { getLocalizedCanonicalPrnReasonText, getPrnReasonTextFallbackI18n, resolveLocatedPrnWording } from "../../prn";

import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording, realizeAdviceFramesText } from "../../advice";
import { getPrimitiveTranslations, getPrimitiveTranslation } from "../../fhir-translations";
import { EN_POSITIVE_MODALITY_PREFIX, getInstructionActionLocaleAdapter, selectedInstructionTranslation, retainedInstructionWording } from "../../instruction-action-locale-adapter";
import { medicationInstructionActionLocaleRealizerConfig, resolveMedicationInstructionAction, resolveMedicationInstructionActionForMethod } from "../../instruction-action-terminology";
import { baseLanguageTag, localizedValue, quantityComparatorText } from "../../localization";
import { localizedInstructionConceptText } from "../../instruction-concept-terminology";
import { describesPatientState } from "../../condition-predicate";
import { instructionGraphPrimaryAdministrationModality, instructionGraphPrimarySiteRelation, instructionGraphRichPrimaryAction, realizeRichPrimaryWithCanonicalDose, instructionGraphSourceConflictsWithDose, opaqueSpansKeepSourceWording, unstatedAdministrationGuard, unstatedRouteDisplay, statedRouteText, instructionGraphPreparationOwnsDose, instructionGraphRoundTripPrimaryAction, realizeClauseInstructions, attachInstructionGraphPrimaryConditions, type InstructionGraphPrimaryCondition, instructionGraphPostAdministrationDiscourseConnector } from "../../instruction-graph";
import { resolveBodySitePhrase, realizeBodySiteRestriction, withoutBodySiteNominalArticles, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { needsTotalQualifier, bodySiteTextWithInheritedLaterality, siteLabelKeepingSource, bodySiteTargetScope, bodySiteWordingIncludesTarget, pairedSiteDoseScope, resolveBodySiteSpatialTargetText, usesExplicitPairedSiteWording } from "../../body-site-target";
import { getUniqueAdviceRelationByGrammarFeature, getBodySiteRelationRealization, getAdviceRelationDefinition, resolveActionRelationSurface, localizeAdviceRelation, relationHasSemanticClass } from "../../relation-terminology";
import { type CanonicalAdditionalInstructionExpr, BodySiteSpatialRelation, CanonicalDoseExpr, CanonicalPrnReasonExpr, CanonicalScheduleExpr, CanonicalSigClause, FhirCoding, EventTiming, FhirPeriodUnit, RouteCode, AdviceRelation } from "../../types";
import { signedTimingEventOffset, timingEventHasDirectionalRelation, isCompactIntervalTimingCode, inferDailyOccurrenceCount, type MealTimingGroup, type TimingSummaryOptions } from "../../timing-summary";
import { scheduleOf, calendarExclusionOwnsWeekdayDisplay, registeredMethodManner, showMethodInDosePreview, methodDisplayWording, methodTextWording, alternateDayEvent, hasDailyRecurrenceAcrossClocks, timingPreviewCadenceCode, defaultWeeklyDayChoice, sharesWeeklyPositions, alternativeClockTimes, frequencyDisplay, standaloneOccurrenceCount, doseUnitUsesTargetScope, dayOfMonthUsesSingleMonth, formatDurationShort, DurationWording, describeDuration, describeAdministrationDuration, frequencyBesideTimingLabel, independentTimingText, timingCodeMatchesRecurrence, timingEventPreviewSchedule, LongAdministrationTimingParts, describeClockWindow, appendLongAdministrationTiming, richGraphAdministrationTail, instructionGraphMatchesDose, instructionGraphActionHasSequenceSuccessor, hasExplicitAdministrationMethod, instructionGraphCanStandAlone, composeNativePrimaryDirections, isEmptyStomachInstruction, stripTrailingZero } from "../../format";
import { activityTimingForDisplay, injectionSiteConveysRoute, primaryDoseAmountOwner } from "../../instruction-graph-ownership";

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

function resolveMethodVerb(clause: CanonicalSigClause, grammar: RouteGrammar,
  resolvedMethod?: SigLongContext["resolvedMethod"], locale = "en"): string {
  const translated = methodTextWording(clause.method, locale)?.text;
  if (translated) return translated;
  const manner = registeredMethodManner(clause.method, resolvedMethod);
  if (manner?.text) return localizedValue(clause.method?.coding?.i18n, locale) ??
    getPrimitiveTranslation(clause.method?.coding?._display, locale) ?? manner.text;
  const methodText = clause.method?.text?.trim();
  if (methodText) {
    // Import can derive the method text from this Coding's display.
    if (methodText === clause.method?.coding?.display?.trim()) {
      const label = methodDisplayWording(clause.method.coding, locale);
      if (label && !label.retained) return label.text;
    }
    return methodText;
  }
  return methodDisplayWording(clause.method?.coding, locale)?.text ?? grammar.verb;
}

function pluralize(unit: string, value: number): string {
  if (unit === "U") return Math.abs(value) === 1 ? "unit" : "units";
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
    default: {
      // The registry establishes the unit; English inflection establishes the
      // retained alias's language. Other registered-language aliases stay explicit.
      const singular = normalizeUnit(unit);
      return singular && (unit === singular + "s" || unit === singular + "es" ||
        singular.endsWith("y") && unit === singular.slice(0, -1) + "ies") ? unit : undefined;
    }
  }
}

function formatPatientInstructionSentence(text: string | undefined, allowImplicitUse = true): string | undefined {
  const trimmed = text?.trim();
  if (!trimmed) {
    return undefined;
  }
  // A graph already owns each selected action or complete opaque fragment.
  // Only the legacy unstructured patient-text path may supply an implicit verb.
  const instruction = allowImplicitUse && /^(after|before|with)\b/.test(trimmed.toLowerCase()) && !/[,;]/.test(trimmed)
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

/** A local vocabulary may name the clinic cadence itself. Match the
 * complete name only. A site phrase or any extra restriction is distinct. */
export function stockClinicFrequencyDisplay(code: string, text: string): boolean {
  const cadence = EN_FREQUENCY_CODE_TEXT[code];
  return !!cadence && text.trim().toLowerCase() === "clinic " + cadence;
}

export function describeFrequency(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  const display = frequencyDisplay(schedule, true);
  if (!display) return undefined;
  const { frequency, frequencyMax, period, periodMax, periodUnit, rangeEnd } = display;
  const countPrefix = display.countPrefix === "range"
    ? `${stripTrailingZero(frequency!)} to ${stripTrailingZero(frequencyMax!)} times `
    : display.countPrefix === "count"
      ? frequency === 1 ? "once " : frequency === 2 ? "twice " : `${stripTrailingZero(frequency!)} times `
      : display.countPrefix === "maximum" ? `up to ${stripTrailingZero(frequencyMax!)} times ` : "";
  switch (display.mode) {
    case "calendar-daily": return display.timingCode ? EN_TIMES_PER_DAY[1] + " (" + display.timingCode + ")" : "daily";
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

function withEnglishUnit(dose: CanonicalDoseExpr): CanonicalDoseExpr {
  const unit = registeredUnitSymbol(dose.unit);
  return unit ? { ...dose, unit } : dose;
}

function formatDoseShort(dose: CanonicalDoseExpr | undefined): string | undefined {
  if (!dose) {
    return undefined;
  }
  dose = withEnglishUnit(dose);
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
    const amount = `${dose.comparator ?? ""}${stripTrailingZero(dose.value)}${dose.supplemental ? " extra" : ""}`;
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
  dose = withEnglishUnit(dose);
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
    const amount = `${english}${stripTrailingZero(dose.value)}${dose.supplemental ? " extra" : ""}`;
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

function formatActivityTimingEnglish(activities: NonNullable<CanonicalScheduleExpr["activityTiming"]>, locale = "en"): string[] {
  const result: string[] = [];
  for (const timing of activities) {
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
      const route = phrase ?? (clause.route?.code && ROUTE_TEXT[clause.route.code]);
      if (route) return `${route} (${retained.text})`;
    }
    if (!retained && grammar.routePhrase !== undefined) return phrase;
  }
  const text = retained?.text ?? (statedRouteText(clause)?.trim() || (clause.route?.code && ROUTE_TEXT[clause.route.code]));
  if (!text) {
    return undefined;
  }
  const normalized = text.toLowerCase();
  if (normalized.startsWith("by ") || normalized.startsWith("per ") || normalized.startsWith("via ")) {
    return text;
  }
  // An authored phrase such as "Through the central line" already has its preposition.
  if (/^(?:through|into|onto|in|on|under|along)\s/u.test(normalized)) return text.charAt(0).toLowerCase() + text.slice(1);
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
  /** Keep the dose qualifier next to its amount, ahead of the site and timing. */
  pairedScope?: string;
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
function realizeGeneratedPrnReasonEnglish(
  reason: CanonicalPrnReasonExpr, localizedText: string | undefined,
  locale = "en", continuingSite?: RenderedBodySite
): string | undefined {
  const coding = reason.coding;
  const system = codingSystemWithSnomedDefault(coding);
  const findingSite = system === SNOMED_SYSTEM ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  if (!reason.spatialRelation && !findingSite && localizedText) {
    // PRN takes a noun phrase. Only a complete registered proposition can
    // be replaced by its matching noun. Keep qualified wording verbatim.
    if (coding?.code && system && localizedText === reason.text) {
      const selected = defaultSymptomDefinitionByCoding(system, coding.code);
      const clause = localizedValue(selected?.conditionI18n, locale);
      const noun = localizedValue(selected?.i18n, locale) ?? selected?.text;
      if (noun && clause && clause.toLowerCase() === localizedText.toLowerCase())
        return noun.charAt(0).toLowerCase() + noun.slice(1);
    }
    return localizedText;
  }
  const definition = (coding?.code && system !== undefined ? defaultSymptomDefinitionByCoding(system, findingSite?.focusCode ?? coding.code) : undefined) ??
    (reason.text ? readDefaultSymptomDefinition(reason.text) : undefined);
  const display = definition?.text ?? definition?.coding?.display;
  const wording = resolveLocatedPrnWording(reason, localizedText);
  let composed = localizedText;
  if (wording?.symptom && localizedText && inferMedicationLocale(localizedText, "en") !== "en" &&
      !localizedValue(reason.i18n, locale) && !localizedValue(getPrnReasonTextFallbackI18n(reason), locale)) {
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
  // The same target can be underspecified in the reason. Insert the
  // selected side once, without swallowing an independently named site.
  const unsided = site.replace(/\bthe (?:left|right) /iu, "");
  if (site !== unsided && textKey.endsWith(" " + normalizeLoosePhraseKey(unsided)) &&
      text.toLowerCase().endsWith(" " + unsided.toLowerCase()))
    return text.slice(0, -unsided.length) + site;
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
  words: CourseLanguage = ENGLISH_COURSE, locale = "en", explicitPair = false,
  wordingLocale = locale
): RenderedBodySite | undefined {
  const authored = clause.site?.text?.trim();
  let translated = localizedValue(clause.site?.i18n, wordingLocale);
  const coding = clause.site?.coding;
  if (!translated && coding?.i18n) {
    const display = localizedValue(coding.i18n, wordingLocale);
    // A missing Site.text may import as the stock nominal for the code.
    // Keep independent whole-site wording and avoid rendering a composed site again.
    if (display && (!authored || authored === coding.display?.trim() ||
        authored === getBodySiteText(coding, { postcoordination: false }))) translated = display;
  }
  let text = (translated ?? authored)?.trim();
  if (translated && authored && translated !== authored) {
    const sourceSite = resolveBodySitePhrase(authored, undefined, { allowTerminalModifierInheritance: true });
    text = bodySiteTextWithInheritedLaterality(text, undefined, sourceSite?.resolutionCanonical,
      getInstructionActionLocaleAdapter(locale)) ?? text;
    if (text && !sourceSite?.nominalModifiers?.length) text = siteLabelKeepingSource(authored, text, wordingLocale);
    if (sourceSite?.nominalModifiers?.length && text) {
      const translatedSite = resolveBodySitePhrase(text, undefined, { allowTerminalModifierInheritance: true });
      if (translatedSite?.resolutionCanonical === sourceSite.resolutionCanonical) {
        const remaining = sourceSite.nominalModifiers.filter(modifier => (translatedSite.nominalModifiers?.indexOf(modifier) ?? -1) < 0);
        // An optional modifier fragment cannot erase the complete authored site.
        if (remaining.length) text = getInstructionActionLocaleAdapter(locale).bodySiteNominalModifiers?.(text, remaining) || authored;
      } else if (!text.toLowerCase().includes(authored.toLowerCase())) {
        text += " (" + authored + ")";
      }
    }
  }
  let resolvedSite = text ? resolveBodySitePhrase(text) : undefined;
  const spatial = clause.site?.spatialRelation;
  // An exact base-language target label owns the preview. With only regional
  // variants, the requested region selects among them.
  const hasExactRegional = spatial && wordingLocale !== locale && [spatial.targetTextSource?._valueString, spatial.targetConcept?._text]
    .some(element => getPrimitiveTranslations(element)?.[wordingLocale]);
  const baseLabelled = !hasExactRegional && spatial && [spatial.targetTextSource?._valueString, spatial.targetConcept?._text]
    .some(element => getPrimitiveTranslations(element)?.[locale]);
  const renderedSpatialSite = renderSpatialSiteEnglish(spatial, grammar, baseLabelled ? locale : wordingLocale);
  const targetText = renderedSpatialSite?.targetText;
  const spatialSite = renderedSpatialSite?.text;
  const visibleSite = (resolvedSite?.englishObjectText ?? resolvedSite?.displayText ?? text)?.toLowerCase();
  // Compare the same complete wording form on both sides, never supplied codes.
  const sameTarget = renderedSpatialSite?.targetObjectText &&
    visibleSite === renderedSpatialSite.targetObjectText.toLowerCase();
  // "Lower back" is a place to treat, not a relation like "behind the ear".
  const attributivePart = resolvedSite?.features.kind === "partitive" && resolvedSite.features.attributive;
  if (!text || sameTarget || !attributivePart && spatialSite && text.toLowerCase() === spatialSite.toLowerCase()) {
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
  let noun = compactNoun ?? resolvedSite?.englishObjectText ?? `the ${normalizedText}`;
  // A translated placement can name a subsite outside the vocabulary.
  // Retain the coded anatomy separately instead of rewriting the placement.
  if (translated && !resolvedSite?.coding && coding?.code) {
    const anatomy = getBodySiteText(coding) ?? (authored && resolveBodySitePhrase(authored)?.resolutionCanonical);
    if (anatomy && splitBodySiteLaterality(anatomy) && !bodySiteWordingIncludesTarget(text, coding))
      noun += " (" + anatomy + ")";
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
  const wordingCoding = resolvedSite?.features.kind === "locative" ? undefined : resolvedSite?.coding;
  const spatialRelation = !spatialSite || spatialIncluded ? resolvedSite?.spatialRelation : undefined;
  if (resolvedSite?.features.kind === "locative" || directObject)
    return { text: appendSiteRestrictionsEnglish(clause, noun), pairedScope, wordingCoding, spatialRelation };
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
  return { text: appendSiteRestrictionsEnglish(clause, `${preposition} ${noun}`.trim()), pairedScope, wordingCoding, spatialRelation };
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
  boundsStart: string | undefined, boundsEnd: string | undefined
): string | undefined {
  const start = formatIsoCalendarDateEnglish(boundsStart);
  const end = formatIsoCalendarDateEnglish(boundsEnd);
  if (start && end) return `from ${start} through ${end}`;
  if (start) return `starting ${start}`;
  if (end) return `through ${end}`;
  return undefined;
}

function describeCalendarEventsEnglish(
  events: NonNullable<CanonicalScheduleExpr["calendarEvents"]>
): string | undefined {
  const cycle = calendarCycleSummary(events);
  if (cycle) return (cycle.range.indexOf("-") < 0 ? "on day " : "on days ") + cycle.range + " of each " + cycle.period + "-day cycle, starting " +
    cycle.anchor + " for " + cycle.count + (cycle.count === 1 ? " cycle" : " cycles");
  const parts: string[] = [];
  for (const event of events) {
    const formatted = event.fhirDateTime ?? formatIsoCalendarDateEnglish(event.isoDate);
    if (formatted) parts.push(formatted);
  }
  return parts.length ? `on ${joinWithAnd(parts)}` : undefined;
}

/** Describe typed month-day selection independently of medication amount.
 * @param schedule Calendar-day membership from grammar or a structured import.
 * @param days Selected month days from the same schedule.
 * @returns An English monthly day phrase when a selection is present.
 */
function describeDayOfMonth(
  schedule: CanonicalScheduleExpr, days: NonNullable<CanonicalScheduleExpr["dayOfMonth"]>
): string {
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => !index || day === sorted[index - 1] + 1);
  const period = dayOfMonthUsesSingleMonth(schedule) ? " of each month" : "";
  if (sorted.length === 1) return `on day ${sorted[0]}${period}`;
  return contiguous ? `on days ${sorted[0]}–${sorted[sorted.length - 1]}${period}`
    : `on days ${sorted.join(" and ")}${period}`;
}

function describeDayOfWeek(
  schedule: CanonicalScheduleExpr, dayOfWeek: NonNullable<CanonicalScheduleExpr["dayOfWeek"]>
): string | undefined {
  const days: string[] = [];
  for (const day of dayOfWeek) {
    days.push(DAY_NAMES[day] ?? day);
  }
  if (days.length && schedule.weekdayOrdinal !== undefined) {
    const names: Record<number, string> = { [-1]: "last", 1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth" };
    const period = dayOfMonthUsesSingleMonth(schedule) ? " of each month" : "";
    return `on the ${names[schedule.weekdayOrdinal]} ${joinWithAnd(days)}${period}`;
  }
  if (days.length && sharesWeeklyPositions(schedule)) return "on eligible days (" + joinWithAnd(days) + ")";
  if (defaultWeeklyDayChoice(schedule)) {
    // Keep a prescribed list of weekdays intact in the native directions.
    // One administration is due across the list, never one on each day.
    if (schedule.frequency === 1 && schedule.evidence?.some(entry => entry.scheduleFields?.some(field => field === "dayOfWeek")))
      return "on one of these days (" + joinWithAnd(days) + ")";
    return "on " + joinLocalizedList(days, "or");
  }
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
  // "Inhale … via inhalation" says the route twice.
  if (clause.route?.code === RouteCode["Respiratory tract route (qualifier value)"] &&
      resolveMedicationInstructionAction(verb)?.code === "inhale") return true;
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
  return text ? "as needed " + reasonLead(text) + text : undefined;
}

/** A reason is a symptom ("for pain") or a stated event ("if symptoms worsen"). */
function reasonLead(text: string): string {
  return /^(?!.*\b(?:that|which)\b).+\s(?:worsens?|persists?|recurs?|returns?|occurs?|continues?|develops?|gets? worse|(?:do|does) not improve)$/iu
    .test(text) || /^(?:no|not|you|(?:un)?able to) /iu.test(text) || describesPatientState(text) ? "if " : "for ";
}

export function formatShort(clause: CanonicalSigClause, words: CourseLanguage, resolvedMethod?: SigLongContext["resolvedMethod"], locale = "en", administrationTimingNote?: string): string {
  const schedule = scheduleOf(clause);
  const previewCode = schedule.timingCode && timingPreviewCadenceCode(schedule.timingCode, schedule);
  const codeText = independentTimingText(schedule.timingCode, schedule);
  const timingText = schedule.timingTextIsLiteral ? schedule.timingText
    : schedule.timingText === undefined ? codeText : independentTimingText(schedule.timingText, schedule);
  const parts: string[] = [];
  let codeEmitted = false;
  const dosePart = formatDoseShort(clause.dose);
  if (dosePart) {
    parts.push(dosePart);
  }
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
    const cadence = frequencyDisplay(schedule);
    parts.push(cadence?.mode === "daily-count" ? cadence.frequency + "x/d" : "daily");
  } else if (schedule.timingCode && previewCode && (!codeText || isCompactIntervalTimingCode(schedule.timingCode)) &&
      (schedule.frequencyMax === undefined || schedule.frequencyMax === schedule.frequency) &&
      (schedule.periodMax === undefined || schedule.periodMax === schedule.period) &&
      timingCodeMatchesRecurrence(schedule)) {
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
    } else parts.push(`Q${qualifier}${schedule.periodUnit.toUpperCase()}`);
  } else if (schedule.frequency !== undefined || schedule.frequencyMax !== undefined) {
    const frequency = schedule.frequency, maximum = schedule.frequencyMax;
    const count = maximum !== undefined && maximum !== frequency
      ? frequency === undefined ? `<=${stripTrailingZero(maximum)}`
        : `${stripTrailingZero(frequency)}-${stripTrailingZero(maximum)}`
      : stripTrailingZero(frequency!);
    parts.push(`${count}x`);
  }
  const hasEventOffset = schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined;
  const eventSchedule = codeEmitted && !hasEventOffset ? schedule : timingEventPreviewSchedule(schedule)!;
  // A day-part code and its own event say the same thing. One of them is enough.
  const dayPart = parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
  const sameDayPart = !hasEventOffset && eventSchedule.when?.length === 1 && /^(?:q?am|q?pm|bed|qhs)$/u.test(dayPart) &&
    (TIMING_ABBREVIATIONS[dayPart]?.when?.[0] ?? EVENT_TIMING_TOKENS[dayPart]) === eventSchedule.when[0];
  // The code already carries a stated daily cadence, so it stays in that case.
  const codeNamesEvent = sameDayPart && (dayPart === "bed" || schedule.period !== undefined);
  if (sameDayPart && !codeNamesEvent) parts.pop();
  // "AM" and "MORN" name the same single event.
  const namesEvent = timingText && !hasEventOffset && eventSchedule.when?.length === 1 &&
    (EVENT_TIMING_TOKENS[timingText.trim().toLowerCase()] ?? TIMING_ABBREVIATIONS[timingText.trim().toLowerCase()]?.when?.[0]) === eventSchedule.when[0];
  if (timingText && !namesEvent && !(codeEmitted && timingText === schedule.timingCode)) parts.push(timingText);
  if (eventSchedule.when?.length && !codeNamesEvent) {
    parts.push(eventSchedule.offset !== undefined || eventSchedule.offsetMin !== undefined || eventSchedule.offsetMax !== undefined
      ? collectWhenPhrases(eventSchedule).join(" ") : eventSchedule.when.join(" "));
  }
  if (schedule.activityTiming?.length) parts.push(...formatActivityTimingEnglish(activityTimingForDisplay(clause, locale), locale));
  const eventWindow = describeEventWindowEnglish(schedule, words);
  if (eventWindow) parts.push(eventWindow);
  if (schedule.dayOfMonth?.length) {
    parts.push(describeDayOfMonth(schedule, schedule.dayOfMonth));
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
  if (clause.method && (!parts.length || showMethodInDosePreview(clause.method, locale)))
    parts.unshift(resolveMethodVerb(clause, resolveRouteGrammar(clause, routeDisplay?.code), resolvedMethod, locale));
  return parts.filter(Boolean).join(" ") + (administrationTimingNote ? "." : "");
}

const SPREAD_THINLY_INSTRUCTION_CODE = "420162004";

function applyEnglishAdministrationModality(verb: string, clause: CanonicalSigClause): string {
  const modality = instructionGraphPrimaryAdministrationModality(clause);
  const prefix = modality ? EN_POSITIVE_MODALITY_PREFIX[modality] : undefined;
  if (!prefix) return verb;
  return `${prefix}${verb.charAt(0).toLowerCase()}${verb.slice(1)}`;
}

function describeLongClocksEnglish(schedule: CanonicalScheduleExpr, asNeeded?: boolean): string | undefined {
  const times = schedule.timeOfDay;
  if (!times?.length) return undefined;
  const timeStrings: string[] = [];
  for (const time of times) {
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
  if (!timeStrings.length) return undefined;
  return "at " + (timeStrings.length > 1 && alternativeClockTimes(schedule, asNeeded)
    ? joinLocalizedList(timeStrings, "or") : timeStrings.join(", "));
}

function describeBoundedDoseCountEnglish(count: number | undefined, maximum: number): string {
  return count === undefined
    ? `for up to ${stripTrailingZero(maximum)} doses`
    : count === maximum
      ? count === 1 ? "once only" : `for ${stripTrailingZero(count)} doses`
      : `for ${stripTrailingZero(count)} to ${stripTrailingZero(maximum)} doses`;
}

export function formatLong(clause: CanonicalSigClause, options: TimingSummaryOptions | undefined, words: CourseLanguage,
  resolvedMethod?: SigLongContext["resolvedMethod"], authoredPrimary?: string,
  deferredDirections?: { text?: string; current?: string; advice?: { additional?: string } }, requestedLocale = "en",
  administrationTimingNote?: string): string {
  const adapterLocale = getInstructionActionLocaleAdapter(requestedLocale).locale;
  const locale = baseLanguageTag(requestedLocale) === baseLanguageTag(adapterLocale) ? requestedLocale : adapterLocale;
  const adviceLocale = clause.additionalInstructions?.length || clause.patientInstructionI18n ||
      clause.instructionGraph?.opaqueSpans?.length
    ? options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale : locale;
  const condition = unstatedAdministrationGuard(clause);
  const conditionLocale = condition
    ? resolveSigWordingLocale(options?.locale ?? requestedLocale, options?.i18n) : adviceLocale;
  const hasCanonicalAdministration = Boolean(administrationTimingNote) || canonicalClauseHasAdministrationSemantics(clause);
  const hasCalendarQualifiers = Boolean(clause.clinicalAdjuncts?.excludedDates?.length || clause.clinicalAdjuncts?.excludedWeekdays?.length);
  const schedule = scheduleOf(clause);
  const routeDisplay = matchRouteDisplay(statedRouteText(clause), clause.route?.code, true, unstatedRouteDisplay(clause));
  const grammar = resolveRouteGrammar(clause, routeDisplay?.code);
  const baseVerb = resolveMethodVerb(clause, grammar, resolvedMethod,
    clause.method ? resolveSigWordingLocale(options?.locale ?? requestedLocale, options?.i18n) : locale);
  const verb = applyEnglishAdministrationModality(baseVerb, clause);
  const preparationSuppliesDose = !!clause.instructionGraph && instructionGraphPreparationOwnsDose(clause, options);
  const amount = preparationSuppliesDose ? undefined : formatDoseLong(clause.dose);
  const totalDosePart = amount && needsTotalQualifier(clause) ? "a total of " + amount : undefined;
  const explicitDosePart = totalDosePart ?? amount;
  let integratedThinLayer: CanonicalAdditionalInstructionExpr | undefined;
  const { inline: temporalQualifiers, independent: independentTemporalInstructions, materials } = options?.realizationMode === "roundtrip"
    ? {} as Partial<ReturnType<typeof administrationAdvice>> : administrationAdvice(clause, hasCanonicalAdministration, adviceLocale);
  if (options?.realizationMode !== "roundtrip") for (const instruction of clause.additionalInstructions ?? []) {
    if (materials?.has(instruction) || temporalQualifiers?.has(instruction) || independentTemporalInstructions?.has(instruction)) continue;
    if (!hasCanonicalAdministration || explicitDosePart || integratedThinLayer || instruction.coding?.code !== SPREAD_THINLY_INSTRUCTION_CODE) continue;
    const system = codingSystemWithSnomedDefault(instruction.coding);
    const definition = system !== undefined
      ? findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code) : undefined;
    const authored = selectedInstructionTranslation(instruction, adviceLocale) ?? instruction.text ?? instruction.coding.display;
    if (definition && isStockAdditionalInstructionWording(authored, definition)) integratedThinLayer = instruction;
  }
  const roundTrip = options?.realizationMode === "roundtrip";
  const graphSourceMatchesLocale = (!clause.instructionGraph?.sourceLocale ||
    baseLanguageTag(clause.instructionGraph.sourceLocale) === baseLanguageTag(locale)) &&
    (!roundTrip || !clause.instructionGraph || opaqueSpansKeepSourceWording(clause.instructionGraph, adviceLocale));
  const primaryGraphAction = roundTrip && clause.instructionGraph
    ? instructionGraphRoundTripPrimaryAction(clause)
    : undefined;
  // If whole-source replay is unavailable in this locale, an action's partial
  // source cannot stand in for its independently structured cadence.
  const needsCurrentPrimary = Boolean(primaryGraphAction && (
    !graphSourceMatchesLocale || !primaryGraphAction.sourceText.trim() || clause.sourceProjectionVerified === false ||
    schedule.clockWindow || administrationTimingNote ||
    !preparationSuppliesDose && !instructionGraphMatchesDose(clause) && instructionGraphSourceConflictsWithDose(clause, options)
  ));
  const richPrimaryGraphAction = !clause.instructionGraph ? undefined : !roundTrip || !primaryGraphAction
    ? instructionGraphRichPrimaryAction(clause)
    : needsCurrentPrimary ? primaryGraphAction : undefined;
  const richPrimaryCoverage = richPrimaryGraphAction && clause.schedule?.when?.length === 1
    ? { singleScheduledEvent: false } : undefined;
  const amountOwner = richPrimaryGraphAction && clause.instructionGraph
    ? primaryDoseAmountOwner(clause.instructionGraph, clause, options) ?? null : undefined;
  const richPrimaryPreparations: string[] | undefined = richPrimaryGraphAction && options?.realizationMode !== "roundtrip" ? [] : undefined;
  const stopPhrases: string[] | undefined = richPrimaryPreparations ? [] : undefined;
  let body = "";
  let timingText: string | undefined;
  let richGraphAdministrationSentence: string | undefined;
  if (hasCanonicalAdministration) {
    const directSiteObject = Boolean(
      !explicitDosePart && medicationInstructionActionLocaleRealizerConfig(
        (resolvedMethod ?? resolveMedicationInstructionAction(clause.method?.text ?? baseVerb))?.realizerConfig,
        locale
      )?.directSiteObject
    );
    const dosePart = explicitDosePart ?? (
      integratedThinLayer ? "a thin layer" :
      !directSiteObject && shouldUseGenericMedicationObject(clause) ? "the medication" : undefined
    );
    const renderedSite = clause.site ? formatSite(clause, grammar, directSiteObject, words, locale,
      Boolean(explicitDosePart) && usesExplicitPairedSiteWording(options),
      resolveSigWordingLocale(options?.locale ?? requestedLocale, options?.i18n)) : undefined;
    const sitePart = renderedSite?.text;
    const richPrimaryGraphText = richPrimaryGraphAction
      ? realizeRichPrimaryWithCanonicalDose(richPrimaryGraphAction, clause, locale, options,
          richPrimaryCoverage, amountOwner, richPrimaryPreparations, stopPhrases,
          totalDosePart ?? (renderedSite?.pairedScope && `${explicitDosePart} ${renderedSite.pairedScope}`) ??
          (clause.dose?.supplemental ? amount : undefined))
      : undefined;
    const richPrimaryCoversSingleEvent = richPrimaryCoverage?.singleScheduledEvent === true;
    const retainedRoute = routeDisplay?.kind ? routeDisplay : undefined;
    let routePart = !retainedRoute && shouldSuppressRoutePhrase(clause, grammar, baseVerb)
      ? undefined
      : buildRoutePhrase(clause, grammar, Boolean(sitePart), retainedRoute);
    if (roundTrip && clause.route?.code && !retainedRoute) {
      routePart = explicitRoundTripRoutePhrase(clause.route.code) ?? routePart;
    }
    const standaloneOccurrenceCount = schedule.count !== undefined ? describeStandaloneOccurrenceCount(schedule) : undefined;
    const alternateEventCadence = schedule.when?.length && options?.realizationMode !== "roundtrip"
      ? describeAlternateEventCadenceEnglish(schedule)
      : undefined;
    const cadence =
      alternateEventCadence ??
      describeFrequency(schedule, words) ??
      standaloneOccurrenceCount ??
      describeFrequencyCount(inferDailyOccurrenceCount(schedule, options));
    const events = alternateEventCadence ? undefined : schedule.timingCode ? timingEventPreviewSchedule(schedule) : schedule;
    const eventParts = events?.when?.length
      ? collectLocalizedWhenPhrases(events, EN_TIMING_GRAMMAR, options, temporalQualifiers) : [];
    timingText = schedule.timingTextIsLiteral ? schedule.timingText
      : independentTimingText(schedule.timingText ?? schedule.timingCode, schedule);
    const frequencyPart = timingText ? frequencyBesideTimingLabel(schedule, cadence, timingText) : cadence;
    const eventWindowPart = schedule.eventWindow ? describeEventWindowEnglish(schedule, words) : undefined;
    const clockPart = describeLongClocksEnglish(schedule, clause.prn?.enabled);
    if (clockPart || timingText || temporalQualifiers || independentTemporalInstructions)
      appendLocalizedClockAndQualifiers(eventParts, temporalQualifiers, timingText, clockPart, schedule, independentTemporalInstructions);
    const timing = eventParts.length ? combineFrequencyAndEvents(schedule, frequencyPart, eventParts, options)
      : { frequency: frequencyPart, event: undefined };
    const weekdays = schedule.dayOfWeek?.length && calendarExclusionOwnsWeekdayDisplay(clause) ? undefined : schedule.dayOfWeek;
    const dayPart = weekdays?.length ? describeDayOfWeek(schedule, weekdays) : undefined;
    const monthDays = schedule.dayOfMonth;
    const monthDayPart = monthDays?.length ? describeDayOfMonth(schedule, monthDays) : undefined;
    const calendarEvents = schedule.calendarEvents;
    const calendarEventPart = calendarEvents?.length ? describeCalendarEventsEnglish(calendarEvents) : undefined;
    const boundsStart = schedule.boundsStart, boundsEnd = schedule.boundsEnd;
    const calendarBoundsPart = boundsStart || boundsEnd ? describeCalendarBoundsEnglish(boundsStart, boundsEnd) : undefined;
    const countMax = schedule.countMax;
    const countPart = countMax !== undefined && !standaloneOccurrenceCount
      ? describeBoundedDoseCountEnglish(schedule.count, countMax)
      : schedule.count !== undefined && !standaloneOccurrenceCount
        ? schedule.count === 1
          ? "once only"
          : `for ${stripTrailingZero(schedule.count)} doses`
        : undefined;
    const wordingLocale = schedule.activityTiming?.length || clause.prn?.enabled || schedule.administrationDurationRange ||
      schedule.administrationDuration !== undefined || schedule.administrationDurationMax !== undefined
      ? resolveSigWordingLocale(options?.locale ?? requestedLocale, options?.i18n) : locale;
    const administrationDurationPart = schedule.administrationDurationRange ||
      schedule.administrationDuration !== undefined || schedule.administrationDurationMax !== undefined
      ? describeAdministrationDuration(schedule, false, words, ENGLISH_DURATION_WORDING, undefined, wordingLocale)
      : undefined;
    const durationPart = schedule.duration !== undefined || schedule.durationMax !== undefined
      ? describeDuration(schedule, words, ENGLISH_DURATION_WORDING) : undefined;
    const occurrenceCapPart = schedule.occurrenceCap ? describeOccurrenceCapEnglish(schedule) : undefined;
    let asNeededPart: string | undefined, siteCompletesReason = false;
    if (clause.prn?.enabled) {
      const hasOnset = clause.prn?.reasons?.length
        ? clause.prn.reasons.some(reason => reason.triggerPhase === "onset")
        : clause.prn?.reason?.triggerPhase === "onset";
      const reasonBeside = (site: typeof renderedSite) => getLocalizedCanonicalPrnReasonText(clause.prn?.reason,
        clause.prn?.reasons, wordingLocale, undefined, (item, text) =>
          (hasOnset ? realizeTriggeredPrnReasonEnglish : realizeGeneratedPrnReasonEnglish)(item, text, wordingLocale, site));
      const reason = reasonBeside(!roundTrip && !directSiteObject && !richPrimaryGraphText ? renderedSite : undefined);
      // Only a reason at this same place can run on into the site. "As needed for
      // chest pain under the tongue" would move the pain.
      siteCompletesReason = !roundTrip && reason !== reasonBeside(undefined);
      asNeededPart = hasOnset ? reason : reason ? `as needed ${reasonLead(reason)}${reason}` : "as needed";
    }

    const timingParts: LongAdministrationTimingParts = {
      frequency: timing.frequency,
      event: materials && timing.event?.startsWith("with ") && [...materials.values()].every(text => text.startsWith("with "))
        ? joinWithAnd([timing.event, ...Array.from(materials.values(), text => text.slice("with ".length))])
        : materials ? [timing.event, ...materials.values()].filter(Boolean).join(" ") : timing.event,
      material: materials && [...materials.values()].join(" "),
      eventWindow: eventWindowPart,
      clockWindow: schedule.clockWindow ? describeClockWindow(schedule, ENGLISH_CLAUSE_TIMING) : undefined,
      activities: schedule.activityTiming?.length ? formatActivityTimingEnglish(activityTimingForDisplay(clause, wordingLocale), wordingLocale) : [],
      calendarEvents: calendarEventPart,
      dayOfWeek: dayPart, dayOfMonth: monthDayPart, calendarBounds: calendarBoundsPart,
      count: countPart, administrationDuration: administrationDurationPart,
      duration: durationPart, occurrenceCap: occurrenceCapPart,
      administrationNote: administrationTimingNote
    };

    const segments: string[] = [];
    if (dosePart) {
      segments.push(dosePart);
    }
    if (renderedSite?.pairedScope) segments.push(renderedSite.pairedScope);
    if ((directSiteObject || renderedSite?.pairedScope) && sitePart) {
      segments.push(sitePart);
    }
    if (routePart) {
      segments.push(routePart);
    }
    // "After each bowel movement around the anus" would place the event, not the dose.
    const siteBeforeEvent = !asNeededPart && Boolean(sitePart && timingParts.activities?.length) && !directSiteObject && !renderedSite?.pairedScope;
    if (siteBeforeEvent && sitePart) segments.push(sitePart);
    appendLongAdministrationTiming(segments, timingParts);
    const trailingSite = Boolean(sitePart) && !siteBeforeEvent && !directSiteObject && !renderedSite?.pairedScope;
    const siteBeforeReason = Boolean(asNeededPart) && !siteCompletesReason && (roundTrip || trailingSite);
    if (siteBeforeReason && sitePart) {
      segments.push(sitePart);
    }
    if (asNeededPart) {
      segments.push(asNeededPart);
    }
    if (sitePart && trailingSite && !siteBeforeReason) {
      segments.push(sitePart);
    }
    body = segments.join(" ").replace(/\s+/g, " ").trim();
    const graphRegimenTail = richPrimaryGraphText && richPrimaryGraphAction
      ? richGraphAdministrationTail(clause, richPrimaryGraphAction, timingParts, {
          route: routePart, frequencyWithoutEvent: frequencyPart,
          independentTiming: temporalQualifiers
            ? [...temporalQualifiers.values(), timingText].filter(Boolean).join(" ") : timingText,
          clock: clockPart, asNeeded: asNeededPart, site: sitePart,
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
  // With no independent instructions there is no discourse to join. The
  // same primary composer owns authored, calendar and condition wording.
  if (body && !clause.instructionGraph && !clause.additionalInstructions?.length &&
      !clause.patientInstruction && !clause.patientInstructionI18n) {
    return composeNativePrimaryDirections(`${verb} ${body}.`, authoredPrimary, condition,
      words, deferredDirections, clause, conditionLocale).trim();
  }
  return joinIndependentDirections();

  function joinIndependentDirections(): string {
    const primaryConditions: InstructionGraphPrimaryCondition[] | undefined =
      clause.instructionGraph?.relations?.length ? [] : undefined;
    const instructionPreview = realizeClauseInstructions(clause, adviceLocale, {
      includeWarnings: true,
      omitCanonicalAdministration: clause,
      amountOwner,
      instructionActionMap: options?.instructionActionMap,
      sourceOpaque: options?.sourceOpaque,
      preferSourceText: roundTrip,
      roundtripSafe: roundTrip,
      omitRenderedAction: primaryGraphAction ?? richPrimaryGraphAction,
      primaryConditions
    }, instruction => {
      const independent = independentTemporalInstructions?.get(instruction);
      return independent === undefined ? formatAdditionalInstruction(instruction, baseVerb, adviceLocale)
        : formatPatientInstructionSentence(independent, false);
    },
      temporalQualifiers || materials ? [...(integratedThinLayer ? [integratedThinLayer] : []),
        ...(temporalQualifiers?.keys() ?? []), ...(materials?.keys() ?? [])]
        : integratedThinLayer ? [integratedThinLayer] : undefined);
    const preGraphInstruction = instructionPreview.pre;
    const postGraphInstruction = instructionPreview.post;
    const graphInstruction = instructionPreview.whole ?? postGraphInstruction;
    const preFlowsIntoAdministration = instructionPreview.preFlowsIntoAdministration;
    // A source-backed contrast already joins the English post-action.
    const postFlowsFromAdministration = instructionPreview.postFlowsFromAdministration &&
      !instructionGraphPostAdministrationDiscourseConnector(clause.instructionGraph!);
    const fallbackPatientInstruction = formatPatientInstructionSentence(instructionPreview.patient, !clause.instructionGraph);
    const hasExplicitMethod = hasExplicitAdministrationMethod(clause);
    if (
      !authoredPrimary && !hasCalendarQualifiers && !schedule.clockWindow && !administrationTimingNote && roundTrip &&
      (!hasExplicitMethod || primaryGraphAction && !needsCurrentPrimary) && graphSourceMatchesLocale &&
      clause.instructionGraph?.sourceText.trim() && !instructionGraphSourceConflictsWithDose(clause, options) &&
      (!condition || clause.sourceProjectionVerified !== false)
    ) {
      return clause.instructionGraph.sourceText.trim();
    }
    if (!hasCanonicalAdministration) {
      const leading = formatPatientInstructionSentence(preGraphInstruction, false);
      const main = formatPatientInstructionSentence(graphInstruction, false);
      let directions = leading ?? "";
      if (main) directions += (directions ? " " : "") + main;
      if (fallbackPatientInstruction) directions += (directions ? " " : "") + fallbackPatientInstruction;
      // An unquantified dose can still have a separately rendered, qualified rate.
      if (deferredDirections?.advice && directions) {
        deferredDirections.advice.additional = directions;
        directions = "";
      }
      if (deferredDirections?.current || authoredPrimary || condition || hasCalendarQualifiers) {
        const primary = composeNativePrimaryDirections(
          authoredPrimary ? "" : verb, authoredPrimary, condition, words, deferredDirections, clause, conditionLocale);
        directions = directions ? (formatPatientInstructionSentence(primary) ?? "") + " " + directions : primary;
      }
      return directions.trim() || `${verb}.`;
    }
    // Graph and additional-instruction previews already own complete wording.
    // Only the separate unstructured patient fallback may add an implicit verb.
    const patientInstruction = postFlowsFromAdministration
      ? undefined : formatPatientInstructionSentence(graphInstruction, false);
    const trailingInstructionText = patientInstruction && fallbackPatientInstruction
      ? patientInstruction + " " + fallbackPatientInstruction : patientInstruction ?? fallbackPatientInstruction;
    const leadingInstructionText = preFlowsIntoAdministration
      ? undefined
      : preGraphInstruction
        ? formatPatientInstructionSentence(preGraphInstruction, false)
        : undefined;
    const graphCanStandAlone = instructionGraphCanStandAlone(
      clause, timingText ?? administrationTimingNote, richPrimaryGraphAction,
      trailingInstructionText, primaryConditions, preparationSuppliesDose
    );
    if (graphCanStandAlone && !preGraphInstruction && !authoredPrimary && !deferredDirections?.current) return condition
      ? appendClinicalConditionText(trailingInstructionText as string, condition, words, conditionLocale)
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
    if (!body) {
      if (!deferredDirections?.current && !authoredPrimary && !hasCalendarQualifiers && !trailingInstructionText && !leadingInstructionText && !primaryConditions?.length)
        return condition ? appendClinicalConditionText(`${verb}.`, condition, words, conditionLocale) : `${verb}.`;

    }
    const base = body ? `${verb} ${body}.` : hasExplicitMethod ? `${verb}.` : "";
    let effectiveBase = richGraphAdministrationSentence ?? primarySourceSentence ?? base;
    effectiveBase = composeNativePrimaryDirections(effectiveBase, authoredPrimary, condition, words, deferredDirections, clause, conditionLocale);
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
    const effectiveTrailing = trailingInstructionText && graphContinuesWithThen
      ? `${sequenceSurface.charAt(0).toUpperCase()}${sequenceSurface.slice(1)} ${trailingInstructionText.charAt(0).toLowerCase()}${trailingInstructionText.slice(1)}`
      : trailingInstructionText;
    if (deferredDirections?.advice && effectiveTrailing) {
      deferredDirections.advice.additional = effectiveTrailing;
      return [leadingInstructionText, effectiveBase].filter(Boolean).join(" ").trim();
    }
    return [leadingInstructionText, effectiveBase, effectiveTrailing].filter(Boolean).join(" ").trim();
  }
}

function formatAdditionalInstruction(instruction: CanonicalAdditionalInstructionExpr, verb: string, locale: string): string | undefined {
  const system = codingSystemWithSnomedDefault(instruction.coding);
  const definition = instruction.coding?.code && system !== undefined
    ? findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code) : undefined;
  const translation = selectedInstructionTranslation(instruction, locale, definition);
  let text: string | undefined;
  if (instruction.coding?.code === SLOWLY_QUALIFIER_CODE) {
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
