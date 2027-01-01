import { inferRouteFromContext, inferUnitFromContext } from "../context";
import { choiceAnchorCount } from "../timing-summary";
import {
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_ROUTE_SYNONYMS,
  DEFAULT_UNIT_BY_ROUTE,
  ROUTE_TEXT,
  normalizeBodySiteKey
} from "../maps";
import { ParserState } from "../parser-state";
import { mergeI18nRecords } from "../fhir-translations";
import { AdviceRelation, EventTiming, FhirPeriodUnit, MedicationContext, ParseOptions, RouteCode,
  type CanonicalScheduleExpr } from "../types";
import {
  enforceHouseholdUnitPolicy,
  isDiscreteUnit,
  normalizeUnit
} from "../unit-lexicon";
import { normalizeDosageForm } from "../context";
import { licensesAdministrationDuration, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { clinicalDurationAt, elapsedDurationInUnit } from "./rule-context";
import { hasRecurringAdministrationSchedule, hasRecurringSchedule } from "./projection";
import { resolveActionRelationSurface } from "../relation-terminology";
import { NEXT_DAY_ONSET_RULE, PAIRED_REPEATED_DURATION_RULE } from "./lexical-classes";

export interface HpsgDefaultConstraintDeps {
  setRoute: (state: ParserState, code: RouteCode, text?: string) => void;
}

function inferUnitFromRoute(state: ParserState): string | undefined {
  if (state.routeCode) {
    const unit = DEFAULT_UNIT_BY_ROUTE[state.routeCode];
    if (unit) {
      return unit;
    }
  }
  if (state.routeText) {
    const synonym = DEFAULT_ROUTE_SYNONYMS[state.routeText.trim().toLowerCase()];
    if (synonym) {
      return DEFAULT_UNIT_BY_ROUTE[synonym.code];
    }
  }
  return undefined;
}

// Plain tablets/capsules describe the medicine's form, not an exclusive
// administration route. The oral default must not override a stated
// sublingual or vaginal route or create a false conflict warning.
const ROUTE_NEUTRAL_ORAL_FORMS = new Set(["tablet", "capsule, hard"]);
const TABLET_ALTERNATE_ROUTES = new Set<RouteCode>([
  RouteCode["Sublingual route"],
  RouteCode["Buccal route"],
  RouteCode["Oropharyngeal route (qualifier value)"],
  RouteCode["Per vagina"]
]);

const HELD_IN_MOUTH_ROUTES = new Set<RouteCode>([RouteCode["Sublingual route"], RouteCode["Buccal route"]]);

/** "Under the tongue" and "between cheek and gum" hold the medicine where it
 * dissolves. A verb or tablet form may not add that it is swallowed. */
function siteHoldsMedicineInMouth(state: ParserState): boolean {
  return (state.siteSpatialRelation?.targetText ?? "").split(" and ").some(target => {
    const hint = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(target)]?.routeHint;
    return hint !== undefined && HELD_IN_MOUTH_ROUTES.has(hint);
  });
}

function applyRouteDefault(
  state: ParserState,
  context: MedicationContext | undefined,
  deps: HpsgDefaultConstraintDeps
): void {
  const inferredRoute = inferRouteFromContext(context);
  const heldInMouth = (state.routeCode === RouteCode["Oral route"] || inferredRoute === RouteCode["Oral route"]) &&
    siteHoldsMedicineInMouth(state);
  if (heldInMouth && state.routeCode === RouteCode["Oral route"] &&
      !state.primaryClause.evidence.some(item => item.rule === "hpsg.lex.route"))
    state.primaryClause.route = undefined;
  const contextRoute = heldInMouth && inferredRoute === RouteCode["Oral route"] ? undefined : inferredRoute;
  if (state.routeCode !== undefined) {
    // Routes such as topical vs intravitreal or oral vs sublingual are not
    // interchangeable. Do not invent broad route-family equivalences.
    if (contextRoute !== undefined && state.routeCode !== contextRoute &&
        !(contextRoute === RouteCode["Oral route"] &&
          ROUTE_NEUTRAL_ORAL_FORMS.has(normalizeDosageForm(context?.dosageForm) ?? "") &&
          TABLET_ALTERNATE_ROUTES.has(state.routeCode))) {
      addWarning(
        state,
        `Explicit route ${ROUTE_TEXT[state.routeCode]} conflicts with dosage-form context route ${ROUTE_TEXT[contextRoute]}; using the explicit route.`
      );
    }
    return;
  }
  if (state.unit === "puff") {
    deps.setRoute(state, RouteCode["Respiratory tract route (qualifier value)"], ROUTE_TEXT[RouteCode["Respiratory tract route (qualifier value)"]]);
    return;
  }
  // Dosage-form context is more specific than a generic administration verb.
  // In particular, "apply" does not turn eye drops or a transdermal patch into
  // an unspecified topical product.
  if (contextRoute !== undefined) {
    deps.setRoute(state, contextRoute, ROUTE_TEXT[contextRoute]);
    return;
  }
  if (state.methodCoding?.code === "738991002" || state.methodText?.toLowerCase() === "apply") {
    deps.setRoute(state, RouteCode["Topical route"], ROUTE_TEXT[RouteCode["Topical route"]]);
    return;
  }
  if (["785900008", "782155003"].indexOf(state.methodCoding?.code ?? "") >= 0 && state.siteText) {
    const siteDefinition = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(state.siteText)];
    if (siteDefinition?.routeHint === RouteCode["Topical route"]) {
      deps.setRoute(state, RouteCode["Topical route"], ROUTE_TEXT[RouteCode["Topical route"]]);
      return;
    }
  }
}

function applyUnitDefault(
  state: ParserState,
  tokens: readonly { lower: string; canonical?: string; index: number }[],
  context: MedicationContext | undefined,
  options: ParseOptions | undefined
): void {
  if (state.unit !== undefined || (state.dose === undefined && state.doseRange === undefined)) {
    return;
  }
  for (const token of tokens) {
    if (state.consumed.has(token.index)) {
      continue;
    }
    const unit = normalizeUnit(token.canonical ?? token.lower, options);
    if (unit) {
      state.unit = unit;
      state.consumed.add(token.index);
      return;
    }
  }
  state.unit =
    enforceHouseholdUnitPolicy(inferUnitFromContext(context), options) ??
    enforceHouseholdUnitPolicy(inferUnitFromRoute(state), options);
}

function applySingleDoseDefault(
  state: ParserState,
  options: ParseOptions | undefined
): void {
  if (
    options?.assumeSingleDiscreteDose &&
    state.unit === undefined
  ) {
    state.unit =
      enforceHouseholdUnitPolicy(inferUnitFromContext(options.context ?? undefined), options) ??
      enforceHouseholdUnitPolicy(inferUnitFromRoute(state), options);
  }
  if (
    options?.assumeSingleDiscreteDose &&
    state.dose === undefined &&
    state.doseRange === undefined &&
    state.unit !== undefined &&
    isDiscreteUnit(state.unit)
  ) {
    state.dose = 1;
    // Keep the default distinguishable from a later clinically edited dose.
    // This is not a FHIR field or a rendered-word heuristic.
    state.primaryClause.dose!.defaulted = true;
    state.primaryClause.dose!.defaultedUnit = state.unit;
  }
}

const ROUTE_IMPLIED_SITE: Partial<Record<RouteCode, string>> = {
  [RouteCode["Per rectum"]]: "rectum",
  [RouteCode["Per vagina"]]: "vagina"
};

const ROUTE_REDUNDANT_SITE_CODES: Partial<Record<RouteCode, ReadonlySet<string>>> = {
  [RouteCode["Oral route"]]: new Set(["123851003"])
};

function applyRouteSiteDefault(state: ParserState): void {
  if (!state.routeCode) {
    return;
  }
  const redundantCodes = ROUTE_REDUNDANT_SITE_CODES[state.routeCode];
  if (state.siteText && redundantCodes) {
    const currentDefinition = DEFAULT_BODY_SITE_SNOMED[state.siteText.trim().toLowerCase()];
    const currentCode = state.siteCoding?.code ?? currentDefinition?.coding?.code;
    if (currentCode && redundantCodes.has(currentCode)) {
      state.siteText = undefined;
      state.siteCoding = undefined;
      state.siteSource = undefined;
      state.siteLookupRequest = undefined;
    }
  }
  const siteText = ROUTE_IMPLIED_SITE[state.routeCode];
  if (!siteText) {
    return;
  }
  const definition = DEFAULT_BODY_SITE_SNOMED[siteText];
  const impliedCode = definition?.coding?.code;
  if (state.siteText) {
    const current = state.siteText.trim().toLowerCase();
    const currentDefinition = DEFAULT_BODY_SITE_SNOMED[current];
    const currentCode = state.siteCoding?.code ?? currentDefinition?.coding?.code;
    if (
      current !== siteText &&
      impliedCode &&
      (
        currentCode === impliedCode ||
        currentDefinition?.routeHint === state.routeCode
      )
    ) {
      state.siteText = siteText;
      state.siteSource = "text";
    }
    return;
  }
  state.siteText = siteText;
  state.siteSource = "text";
  if (definition?.coding?.code) {
    state.siteCoding = {
      system: definition.coding.system ?? "http://snomed.info/sct",
      code: definition.coding.code,
      display: definition.coding.display,
      i18n: mergeI18nRecords(definition.i18n, definition.coding.i18n)
    };
  }
}

function hasStructuredTiming(state: ParserState): boolean {
  return Boolean(
    state.count !== undefined ||
    state.countMax !== undefined ||
    state.duration !== undefined ||
    state.durationMax !== undefined ||
    state.durationUnit !== undefined ||
    state.offset !== undefined ||
    state.offsetMin !== undefined ||
    state.offsetMax !== undefined ||
    Boolean(state.activityTiming?.length) ||
    state.occurrenceCap !== undefined ||
    state.frequency !== undefined ||
    state.frequencyMax !== undefined ||
    state.period !== undefined ||
    state.periodMax !== undefined ||
    state.periodUnit !== undefined ||
    state.timingCode !== undefined ||
    state.dayOfWeek.length ||
    state.when.length ||
    state.timeOfDay?.length
  );
}

function addWarning(state: ParserState, warning: string): void {
  if (state.warnings.indexOf(warning) === -1) {
    state.warnings.push(warning);
  }
}

function applyCompletenessWarnings(state: ParserState): void {
  if (
    state.routeCode === RouteCode["Oral route"] &&
    state.asNeeded &&
    state.dose === undefined &&
    state.doseRange === undefined
  ) {
    addWarning(state, "Incomplete sig: missing dose for oral administration.");
  }
  if (
    state.routeCode === RouteCode["Topical route"] &&
    state.siteText &&
    !state.asNeeded &&
    !hasStructuredTiming(state)
  ) {
    addWarning(state, "Incomplete sig: missing timing or PRN qualifier for topical site administration.");
  }
  if (
    state.routeCode === RouteCode["Intravitreal route (qualifier value)"] &&
    !state.siteText
  ) {
    addWarning(state, "Intravitreal administrations require an eye site (e.g., OD/OS/OU).");
  }
}

const ENTERAL_SMART_MEAL_ROUTES = new Set<RouteCode>([
  RouteCode["Oral route"],
  RouteCode["Buccal route"],
  RouteCode["Sublingual route"]
]);

const WITH_MEALS = [EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner] as const;
const BEFORE_MEALS = [EventTiming["Before Breakfast"], EventTiming["Before Lunch"], EventTiming["Before Dinner"]] as const;
const AFTER_MEALS = [EventTiming["After Breakfast"], EventTiming["After Lunch"], EventTiming["After Dinner"]] as const;

const MEAL_RELATION_CODES = {
  [EventTiming.Meal]: WITH_MEALS,
  [EventTiming["Before Meal"]]: BEFORE_MEALS,
  [EventTiming["After Meal"]]: AFTER_MEALS
} as const;

const MEAL_RELATION_BY_CODE: Partial<Record<EventTiming, keyof typeof MEAL_RELATION_CODES>> = {
  [EventTiming.Breakfast]: EventTiming.Meal,
  [EventTiming.Lunch]: EventTiming.Meal,
  [EventTiming.Dinner]: EventTiming.Meal,
  [EventTiming["Before Breakfast"]]: EventTiming["Before Meal"],
  [EventTiming["Before Lunch"]]: EventTiming["Before Meal"],
  [EventTiming["Before Dinner"]]: EventTiming["Before Meal"],
  [EventTiming["After Breakfast"]]: EventTiming["After Meal"],
  [EventTiming["After Lunch"]]: EventTiming["After Meal"],
  [EventTiming["After Dinner"]]: EventTiming["After Meal"]
};

const SPECIFIC_MEAL_INDEX: Partial<Record<EventTiming, number>> = {
  [EventTiming.Breakfast]: 0,
  [EventTiming.Lunch]: 1,
  [EventTiming.Dinner]: 2,
  [EventTiming["Before Breakfast"]]: 0,
  [EventTiming["Before Lunch"]]: 1,
  [EventTiming["Before Dinner"]]: 2,
  [EventTiming["After Breakfast"]]: 0,
  [EventTiming["After Lunch"]]: 1,
  [EventTiming["After Dinner"]]: 2
};

const DEFAULT_EVENT_CLOCK: Record<EventTiming, string> = {
  [EventTiming.Wake]: "06:00",
  [EventTiming["Early Morning"]]: "06:00",
  [EventTiming.Morning]: "08:00",
  [EventTiming["Late Morning"]]: "10:00",
  [EventTiming["Before Breakfast"]]: "07:30",
  [EventTiming.Breakfast]: "08:00",
  [EventTiming["After Breakfast"]]: "08:30",
  [EventTiming.Noon]: "12:00",
  [EventTiming["Before Lunch"]]: "12:00",
  [EventTiming.Lunch]: "12:30",
  [EventTiming["After Lunch"]]: "13:00",
  [EventTiming["Early Afternoon"]]: "14:00",
  [EventTiming.Afternoon]: "15:00",
  [EventTiming["Late Afternoon"]]: "16:00",
  [EventTiming["Early Evening"]]: "18:00",
  [EventTiming["Before Dinner"]]: "18:00",
  [EventTiming.Dinner]: "18:30",
  [EventTiming.Evening]: "19:00",
  [EventTiming["After Dinner"]]: "19:00",
  [EventTiming["Late Evening"]]: "20:00",
  [EventTiming.Night]: "21:00",
  [EventTiming["Before Sleep"]]: "22:00",
  [EventTiming["After Sleep"]]: "06:30",
  [EventTiming.Meal]: "12:00",
  [EventTiming["Before Meal"]]: "12:00",
  [EventTiming["After Meal"]]: "13:00",
  [EventTiming.Immediate]: "00:00"
};

function normalizedFormSet(values: string[] | undefined): Set<string> {
  const result = new Set<string>();
  for (const value of values ?? []) {
    const normalized = normalizeDosageForm(value);
    if (normalized) {
      result.add(normalized);
    }
  }
  return result;
}

function smartMealExpansionAllowed(state: ParserState, options: ParseOptions): boolean {
  const scope = options.smartMealExpansionScope;
  const route = state.routeCode;
  const dosageForm = normalizeDosageForm(options.context?.dosageForm);
  const excludedRoutes = new Set(scope?.excludeRoutes ?? []);
  const includedRoutes = new Set(scope?.includeRoutes ?? []);
  const excludedForms = normalizedFormSet(scope?.excludeDosageForms);
  const includedForms = normalizedFormSet(scope?.includeDosageForms);

  if (route && excludedRoutes.has(route)) {
    return false;
  }
  if (dosageForm && excludedForms.has(dosageForm)) {
    return false;
  }
  if (route && includedRoutes.has(route)) {
    return true;
  }
  if (dosageForm && includedForms.has(dosageForm)) {
    return true;
  }
  if (includedRoutes.size || includedForms.size) {
    return false;
  }
  return !route || ENTERAL_SMART_MEAL_ROUTES.has(route);
}

function mealPair(options: ParseOptions): readonly [EventTiming, EventTiming] {
  return options.twoPerDayPair === "breakfast+lunch"
    ? [EventTiming.Breakfast, EventTiming.Lunch]
    : [EventTiming.Breakfast, EventTiming.Dinner];
}

function relationForContext(options: ParseOptions): keyof typeof MEAL_RELATION_CODES {
  const relation = options.context?.mealRelation;
  return relation === EventTiming["Before Meal"] || relation === EventTiming["After Meal"] || relation === EventTiming.Meal
    ? relation
    : EventTiming.Meal;
}

function expandRelationByFrequency(
  relation: keyof typeof MEAL_RELATION_CODES,
  frequency: number | undefined,
  options: ParseOptions
): EventTiming[] | undefined {
  if (!frequency || frequency < 1 || frequency > 4) {
    return undefined;
  }
  const baseMeals = frequency === 1
    ? [EventTiming.Breakfast]
    : frequency === 2
      ? [...mealPair(options)]
      : frequency === 3
        ? [...WITH_MEALS]
        : [...WITH_MEALS, EventTiming["Before Sleep"]];
  const related = MEAL_RELATION_CODES[relation];
  return baseMeals.map((meal) => {
    const index = SPECIFIC_MEAL_INDEX[meal];
    return index === undefined ? meal : related[index] ?? meal;
  });
}

function normalizeMealRelations(when: EventTiming[], options: ParseOptions): EventTiming[] {
  let relation: keyof typeof MEAL_RELATION_CODES | undefined;
  for (const code of when) {
    if (code === EventTiming["Before Meal"] || code === EventTiming["After Meal"] || code === EventTiming.Meal) {
      relation = code;
      break;
    }
  }
  if (!relation) {
    return when;
  }
  // Specific before/after events are complete grammar results, not defaults
  // to spread across sibling events with their own explicit relation.
  const hasSpecificMealTarget = when.some((code) => SPECIFIC_MEAL_INDEX[code] !== undefined);
  if (!hasSpecificMealTarget) {
    return when;
  }
  const related = MEAL_RELATION_CODES[relation];
  const normalized: EventTiming[] = [];
  for (const code of when) {
    if (code === EventTiming["Before Meal"] || code === EventTiming["After Meal"] || code === EventTiming.Meal) {
      continue;
    }
    const index = SPECIFIC_MEAL_INDEX[code];
    normalized.push(index === undefined || MEAL_RELATION_BY_CODE[code] !== EventTiming.Meal
      ? code : related[index] ?? code);
  }
  return normalized.length ? normalized : when;
}

function clockMinutes(clock: string | undefined): number {
  const match = clock?.match(/^([0-9]{1,2}):([0-9]{2})/);
  if (!match) {
    return Number.MAX_SAFE_INTEGER;
  }
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

function sortWhenCodes(when: EventTiming[], options?: ParseOptions): EventTiming[] {
  const clock = { ...DEFAULT_EVENT_CLOCK, ...(options?.eventClock ?? {}) };
  return when
    .map((code, index) => ({ code, index }))
    .sort((left, right) => {
      const diff = clockMinutes(clock[left.code]) - clockMinutes(clock[right.code]);
      return diff || left.index - right.index;
    })
    .map((entry) => entry.code);
}

function uniqueWhen(values: EventTiming[]): EventTiming[] {
  const seen = new Set<EventTiming>();
  const result: EventTiming[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function replaceWhen(state: ParserState, values: EventTiming[]): void {
  const target = state.when;
  target.splice(0, target.length, ...values);
}

function applySmartMealExpansion(state: ParserState, options: ParseOptions | undefined): void {
  const effectiveOptions = options ?? {};
  const mealExpansion = options?.smartMealExpansion;
  if (!mealExpansion || !smartMealExpansionAllowed(state, options)) {
    replaceWhen(
      state,
      sortWhenCodes(
        uniqueWhen(normalizeMealRelations(state.when, effectiveOptions)),
        effectiveOptions
      )
    );
    return;
  }
  const dailyCadence =
    state.frequency !== undefined &&
    state.period === 1 &&
    state.periodUnit === FhirPeriodUnit.Day;
  const hasInterval = state.period !== undefined && state.periodUnit !== undefined && !dailyCadence;
  let when = uniqueWhen(state.when);
  const genericRelation = when.find((code) =>
    code === EventTiming["Before Meal"] ||
    code === EventTiming["After Meal"] ||
    code === EventTiming.Meal
  ) as keyof typeof MEAL_RELATION_CODES | undefined;

  if (genericRelation && dailyCadence && !hasInterval) {
    const expanded = expandRelationByFrequency(genericRelation, state.frequency, options);
    if (expanded) {
      when = [
        ...when.filter((code) => code !== genericRelation),
        ...expanded
      ];
    }
  } else if (!when.length && dailyCadence && mealExpansion !== "explicit" &&
      !state.primaryClause.schedule?.eventAlternatives?.length) {
    const expanded = expandRelationByFrequency(relationForContext(options), state.frequency, options);
    if (expanded) {
      when = expanded;
    }
  }

  replaceWhen(state, sortWhenCodes(uniqueWhen(normalizeMealRelations(when, options)), options));
}

/** Selected cadence before FOR owns a course limit, independently of the
 * duration whose scope is being resolved. Reuse its typed evidence and the
 * ordinary recurrence classifier rather than recognizing cadence text again. */
function durationFollowsRecurrence(state: ParserState, start: number): boolean {
  const schedule = state.primaryClause.schedule;
  if (!schedule) return false;
  const recurrence: CanonicalScheduleExpr = { ...schedule,
    duration: undefined, durationMax: undefined, durationUnit: undefined, durationMaxUnit: undefined };
  if (!hasRecurringAdministrationSchedule(recurrence)) return false;
  return state.primaryClause.evidence.some(item => {
    // A weekday selector carries its own default weekly cadence; it locates
    // the runs without independently making a licensed duration a course.
    if (!item.scheduleFields?.length || item.scheduleFields.indexOf("dayOfWeek") >= 0 ||
        !item.spans.length || item.spans.some(span => span.end > start)) return false;
    const contributed: CanonicalScheduleExpr = {};
    item.scheduleFields.forEach(<Field extends keyof CanonicalScheduleExpr>(field: Field) => {
      contributed[field] = recurrence[field];
    });
    // A clock locates the run; only an independent cadence before FOR owns a course.
    return hasRecurringSchedule(contributed, false);
  });
}

/** Resolve the duration under the selected local or inherited administration head. */
export function applyAdministrationDurationSemantics(
  state: ParserState, options?: ParseOptions, inheritedMethod = false
): void {
  const schedule = state.primaryClause.schedule;
  if (!schedule || state.methodText === undefined ||
      (schedule.duration === undefined || !schedule.durationUnit) &&
      (!inheritedMethod || schedule.administrationOffsetMinutes === undefined)) return;
  if (schedule.administrationDuration !== undefined || schedule.administrationDurationUnit !== undefined) return;

  const definition = resolveMedicationInstructionAction(state.methodText, options);
  if (!definition?.administrationDurationIntroducers?.length) return;

  let methodEnd = inheritedMethod ? 0 : -1;
  let doseEnd = -1;
  let durationSpan: { start: number; end: number } | undefined;
  let durationSpanCount = 0;
  let pairedDuration = false;
  let intervalSpan: { start: number; end: number } | undefined;
  let intervalSpanCount = 0;
  let intervalOwnsTreatmentOrigin = false;
  for (const item of state.primaryClause.evidence) {
    if (item.lexicalCategory === "method") {
      for (const span of item.spans) {
        if (span.end > methodEnd) methodEnd = span.end;
      }
    } else if (item.lexicalCategory === "dose") {
      for (const span of item.spans) if (span.end > doseEnd) doseEnd = span.end;
    } else if ((item.scheduleFields?.indexOf("duration") ?? -1) >= 0 &&
               (item.scheduleFields?.indexOf("durationUnit") ?? -1) >= 0) {
      pairedDuration = item.rule === PAIRED_REPEATED_DURATION_RULE;
      for (const span of item.spans) {
        durationSpan = span;
        durationSpanCount += 1;
      }
    } else if ((item.scheduleFields?.indexOf("administrationOffsetMinutes") ?? -1) >= 0) {
      if ((item.scheduleFields?.indexOf("treatmentStartOffsetDays") ?? -1) >= 0) intervalOwnsTreatmentOrigin = true;
      for (const span of item.spans) {
        intervalSpan = span;
        intervalSpanCount += 1;
      }
    }
  }
  if (methodEnd < 0) return;

  let durationIntroducer: string | undefined;
  if (schedule.duration !== undefined && schedule.durationUnit && durationSpanCount === 1 &&
      durationSpan && durationSpan.start > methodEnd) {
    for (const token of state.tokens) {
      if (token.sourceStart < methodEnd) continue;
      const introducer = token.canonical ?? token.lower;
      if (token.sourceEnd <= durationSpan.start || token.sourceStart === durationSpan.start &&
          licensesAdministrationDuration(definition, introducer, schedule.durationUnit))
        durationIntroducer = introducer;
    }
  }
  const ownedDuration = durationIntroducer !== undefined &&
    licensesAdministrationDuration(definition, durationIntroducer, schedule.durationUnit) &&
    !(resolveActionRelationSurface(durationIntroducer, ["temporal"]) === AdviceRelation.For &&
      durationSpan && durationFollowsRecurrence(state, durationSpan.start));
  // An omitted administration head can be selected after the interval daughter.
  // Its introducer owns an interval only when no separate run time was authored.
  // An interval before the dose remains its phase-opening delay.
  let inheritedInterval = false;
  const intervalUnit = state.relativeAdministrationInterval?.unit;
  const civilDelay = intervalUnit === FhirPeriodUnit.Day || intervalUnit === FhirPeriodUnit.Week ||
    intervalUnit === FhirPeriodUnit.Month || intervalUnit === FhirPeriodUnit.Year;
  if (inheritedMethod && !ownedDuration && !intervalOwnsTreatmentOrigin && !civilDelay &&
      schedule.administrationOffsetMinutes !== undefined && intervalSpanCount === 1 && intervalSpan && doseEnd >= 0 &&
      intervalSpan.start >= Math.max(methodEnd, doseEnd)) {
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index];
      if (token.sourceStart !== intervalSpan.start) continue;
      const introducer = token.canonical ?? token.lower;
      // Offset storage is in minutes; restrictions apply to the authored nominal's unit.
      const unit = definition.administrationDurationUnitsByIntroducer?.[introducer]
        ? clinicalDurationAt({ tokens: state.tokens, options }, index + 1)?.unit : undefined;
      inheritedInterval = licensesAdministrationDuration(definition, introducer, unit);
      break;
    }
  }
  if (inheritedInterval) {
    schedule.administrationDuration = schedule.administrationOffsetMinutes;
    schedule.administrationDurationUnit = FhirPeriodUnit.Minute;
    delete schedule.administrationOffsetMinutes;
  } else {
    if (!ownedDuration || !schedule.durationUnit) return;
    schedule.administrationDuration = schedule.duration;
    schedule.administrationDurationUnit = schedule.durationUnit;
    schedule.administrationDurationComparator = schedule.durationComparator;
    if ((schedule.durationMaxUnit || pairedDuration) && schedule.durationMax !== undefined) {
      const upperUnit = schedule.durationMaxUnit ?? schedule.durationUnit;
      schedule.administrationDurationRange = {
        low: { value: schedule.duration, unit: schedule.durationUnit },
        high: { value: schedule.durationMax, unit: upperUnit },
      };
      if (pairedDuration) schedule.administrationDurationMax =
        elapsedDurationInUnit(schedule.durationMax, upperUnit, schedule.durationUnit);
    } else {
      schedule.administrationDurationMax = schedule.durationMax;
    }
    delete schedule.durationComparator;
    delete schedule.duration;
    delete schedule.durationMax;
    delete schedule.durationMaxUnit;
    delete schedule.durationUnit;
  }
  // A paired range selected by the method already licensed one run even
  // without a measured amount. A paired course makes no such contribution.
  if ((state.primaryClause.dose || state.primaryClause.clinicalQuantity || ownedDuration && pairedDuration) &&
      !hasRecurringAdministrationSchedule(schedule) && !state.asNeeded &&
      !state.primaryClause.evidence.some(item => item.rule === NEXT_DAY_ONSET_RULE) &&
      schedule.timingReference !== "previous" &&
      schedule.count === undefined && schedule.countMax === undefined) schedule.count = 1;
}

/** A coordinated weekday recurrence supplies its slot cardinality unless
 * an independent frequency constituent explicitly specifies that cardinality. */
function applyCoordinatedWeekdayFrequency(state: ParserState): void {
  const schedule = state.primaryClause.schedule;
  if (!schedule?.dayOfWeek?.length || schedule.frequency !== 1 ||
      !schedule.period || !Number.isInteger(schedule.period) || schedule.periodMax !== undefined ||
      schedule.periodUnit !== FhirPeriodUnit.Week || schedule.timingCode !== undefined) return;
  let weekdayRecurrence = false;
  for (const evidence of state.primaryClause.evidence) {
    const fields = evidence.scheduleFields;
    if (!fields || fields.indexOf("frequency") < 0) continue;
    if (fields.indexOf("dayOfWeek") < 0) return;
    weekdayRecurrence = true;
  }
  if (weekdayRecurrence) {
    // The reference will supply its actual positions in each alternative.
    // An explicit frequency has already taken precedence above.
    if (schedule.timingReference === "previous" && schedule.period > 1) {
      delete schedule.frequency;
      return;
    }
    // Standalone meal/daypart events are administration slots, just as
    // explicit clocks are. Do not add both lists blindly: "08:00 morning"
    // can describe one clock-qualified dose rather than two doses.
    // Unification has already removed dayparts that qualify clocks.
    const choice = choiceAnchorCount(schedule.eventAlternatives);
    // Unlike options leave each to state its own count after selection.
    if (choice === undefined) {
      delete schedule.frequency;
      return;
    }
    const slots = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0) + choice;
    schedule.frequency = schedule.dayOfWeek.length * (slots || 1);
  }
}

/** A headed "days N–M of each month" construction selects eligible
 * administration days, not the number of doses on each day. Supply one
 * administration per eligible day only when no independent cadence or
 * event/clock has already expressed how many administrations occur.
 */
function applyMonthlyDefaultForDayFilters(state: ParserState): void {
  if (!state.primaryClause.schedule?.dayOfMonth?.length ||
      state.occurrenceCap !== undefined ||
      state.frequency !== undefined || state.frequencyMax !== undefined ||
      state.period !== undefined || state.periodMax !== undefined ||
      state.periodUnit !== undefined || state.when.length || state.timeOfDay?.length) return;
  state.frequency = 1;
  state.period = 1;
  state.periodUnit = FhirPeriodUnit.Day;
}

// One selected weekday without another cadence denotes one weekly dose.
// Multiple selected weekdays remain selectors without a one-dose weekly cap.
function applyWeeklyDefaultForDayFilters(state: ParserState): void {
  if (
    state.dayOfWeek.length === 1 &&
    // A reference can supply several positions on that day. Leave the
    // weekday as a selector while the preceding phase supplies its Time.
    state.primaryClause.schedule?.timingReference !== "previous" &&
    state.occurrenceCap === undefined &&
    state.frequency === undefined &&
    state.frequencyMax === undefined &&
    state.period === undefined &&
    state.periodMax === undefined &&
    state.periodUnit === undefined &&
    !state.when.length &&
    !state.timeOfDay?.length
  ) {
    state.period = 1;
    state.periodUnit = FhirPeriodUnit.Week;
  }
}

export function applyHpsgDefaultConstraints(
  state: ParserState,
  tokens: readonly { lower: string; canonical?: string; index: number }[],
  options: ParseOptions | undefined,
  deps: HpsgDefaultConstraintDeps
): void {
  const context = options?.context ?? undefined;
  applyRouteDefault(state, context, deps);
  applyUnitDefault(state, tokens, context, options);
  applySingleDoseDefault(state, options);
  applyRouteSiteDefault(state);
  applyMonthlyDefaultForDayFilters(state);
  applyWeeklyDefaultForDayFilters(state);
  applyCoordinatedWeekdayFrequency(state);
  applyAdministrationDurationSemantics(state, options);
  applySmartMealExpansion(state, options);
  applyCompletenessWarnings(state);
}
