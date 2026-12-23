import { clockHourInRange } from "../timing-period";
import { hasAdviceArgumentFacts } from "../advice";
import { inferRouteFromContext, inferUnitFromContext, normalizeDosageForm } from "../context";
import { DEFAULT_BODY_SITE_SNOMED, DEFAULT_UNIT_BY_ROUTE, ROUTE_TEXT } from "../maps";
import { mergeI18nRecords } from "../fhir-translations";
import { AdviceArgumentRole, AdvicePolarity, EventTiming, FhirPeriodUnit, MedicationContext, ParseOptions, RouteCode } from "../types";
import { enforceHouseholdUnitPolicy, isDiscreteUnit } from "../unit-lexicon";
import { signFeatureStructure, synsemFeatureStructure } from "./feature-structure";
import { UNRESOLVED_CALENDAR_WARNING } from "./rule-context";
import { publishSelectedActionOccurrences, selectActionArguments, selectedClauseDose, selectOwnedRouteMethod } from "./action-binding";
import { localPreparationSchedule, selectedPositionCadence } from "./unification";
import { ordinalWeekdaySelectorDefault } from "./schedule-recurrence";
import type {
  HpsgDoseFeature, HpsgMethodFeature, HpsgRouteFeature, HpsgScheduleFeature,
  HpsgSign, HpsgSiteFeature, HpsgSynsem, HpsgTemporalValence
} from "./signature";

// Context defaults are selected by the completed clause construction. Explicit
// lexical daughters retain precedence; no token, label or evidence is reparsed.
const ROUTE_NEUTRAL_ORAL_FORMS = new Set(["tablet", "capsule, hard"]);
const TABLET_ALTERNATE_ROUTES = new Set<RouteCode>([
  RouteCode["Sublingual route"], RouteCode["Buccal route"],
  RouteCode["Oropharyngeal route (qualifier value)"], RouteCode["Per vagina"]
]);

function selectRouteDefault(
  route: HpsgRouteFeature | undefined,
  method: HpsgMethodFeature | undefined,
  dose: HpsgDoseFeature | undefined,
  site: HpsgSiteFeature | undefined,
  context: MedicationContext | undefined,
  warn: (warning: string) => void
): HpsgRouteFeature | undefined {
  const contextRoute = inferRouteFromContext(context);
  // The oral route a verb such as Take supplies is only its default: a
  // device-actuation dose (puff) selects its own respiratory route over it,
  // while an authored route (by mouth) never yields.
  const verbDefaultOral = route?.code === RouteCode["Oral route"] && !route.sourceRanges && !!method?.sourceRange &&
    route.sourceRange?.start === method.sourceRange.start && route.sourceRange.end === method.sourceRange.end;
  if (route && route.attachmentClass !== "procedure" &&
      !(verbDefaultOral && dose?.attachmentClass !== "procedure" && dose?.unit === "puff")) {
    if (contextRoute !== undefined && route.code !== contextRoute &&
        !(contextRoute === RouteCode["Oral route"] &&
          ROUTE_NEUTRAL_ORAL_FORMS.has(normalizeDosageForm(context?.dosageForm) ?? "") &&
          TABLET_ALTERNATE_ROUTES.has(route.code))) {
      warn("Explicit route " + ROUTE_TEXT[route.code] +
        " conflicts with dosage-form context route " + ROUTE_TEXT[contextRoute] +
        "; using the explicit route.");
    }
    return route;
  }
  const activeDose = dose?.attachmentClass !== "procedure" ? dose : undefined;
  const activeMethod = method?.headClass !== "procedure" ? method : undefined;
  const activeSite = site?.attachmentClass !== "procedure" ? site : undefined;
  const code = activeDose?.unit === "puff"
    ? RouteCode["Respiratory tract route (qualifier value)"]
    : contextRoute ?? activeMethod?.defaultRoute ??
      (activeMethod?.usesSiteRoute && activeSite?.routeHint === RouteCode["Topical route"]
        ? activeSite.routeHint : undefined);
  return code === undefined ? route : { code, text: ROUTE_TEXT[code] };
}

function selectDoseDefault(
  dose: HpsgDoseFeature | undefined, route: HpsgRouteFeature | undefined, options?: ParseOptions
): HpsgDoseFeature | undefined {
  const selected = dose?.attachmentClass !== "procedure" ? dose : undefined;
  // Dimensional quantities own their numerator/unit and projection. Context
  // cannot turn an explicit rate or unresolved weighted amount into one tablet.
  if (selected?.clinicalQuantity || selected?.unresolvedAmount && selected.unresolvedAmount !== "missing-unit") return dose;
  const hasAmount = selected?.value !== undefined || selected?.range !== undefined;
  let unit = selected?.unit;
  if (unit === undefined && (hasAmount || options?.assumeSingleDiscreteDose)) {
    unit = enforceHouseholdUnitPolicy(inferUnitFromContext(options?.context ?? undefined), options) ??
      enforceHouseholdUnitPolicy(route?.attachmentClass !== "procedure" && route
        ? DEFAULT_UNIT_BY_ROUTE[route.code] : undefined, options);
  }
  const single = options?.assumeSingleDiscreteDose && !hasAmount && unit !== undefined && isDiscreteUnit(unit);
  if (!single && unit === selected?.unit) return dose;
  if (!selected && unit === undefined) return dose;
  if (selected?.unresolvedAmount === "missing-unit" && unit) {
    const { unresolvedAmount, ...resolved } = selected;
    return { ...resolved, unit };
  }
  return {
    ...selected, unit,
    ...(single ? { value: 1, defaulted: true as const, defaultedUnit: unit } : {})
  };
}

const ROUTE_IMPLIED_SITE: Partial<Record<RouteCode, string>> = {
  [RouteCode["Per rectum"]]: "rectum",
  [RouteCode["Per vagina"]]: "vagina"
};
const ROUTE_REDUNDANT_SITE_CODES: Partial<Record<RouteCode, ReadonlySet<string>>> = {
  [RouteCode["Oral route"]]: new Set(["123851003"])
};

function selectSiteDefault(
  site: HpsgSiteFeature | undefined, route: HpsgRouteFeature | undefined
): HpsgSiteFeature | undefined {
  if (!route || route.attachmentClass === "procedure") return site;
  const selected = site?.attachmentClass !== "procedure" ? site : undefined;
  if (selected?.coding?.code && ROUTE_REDUNDANT_SITE_CODES[route.code]?.has(selected.coding.code))
    return undefined;
  const text = ROUTE_IMPLIED_SITE[route.code];
  if (!text) return site;
  const definition = DEFAULT_BODY_SITE_SNOMED[text];
  if (selected) {
    if (selected.text !== text && definition?.coding?.code &&
        (selected.coding?.code === definition.coding.code || selected.routeHint === route.code))
      return { ...selected, text, source: "text" };
    return site;
  }
  return {
    text, source: "text", routeHint: definition?.routeHint,
    administrationTargetCount: definition?.administrationTargetCount,
    ...(definition?.coding?.code ? {
      coding: {
        system: definition.coding.system ?? "http://snomed.info/sct",
        code: definition.coding.code, display: definition.coding.display,
        i18n: mergeI18nRecords(definition.i18n, definition.coding.i18n)
      }
    } : {})
  };
}

function hasStructuredTiming(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (
    schedule.count !== undefined || schedule.countMax !== undefined ||
    schedule.duration !== undefined || schedule.durationMax !== undefined || schedule.durationUnit !== undefined ||
    schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined ||
    schedule.activityTiming?.length || schedule.eventAlternatives?.length ||
    schedule.occurrenceCap !== undefined || schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
    schedule.period !== undefined || schedule.periodMax !== undefined || schedule.periodUnit !== undefined ||
    schedule.timingCode !== undefined || schedule.dayOfWeek?.length || schedule.when?.length || schedule.timeOfDay?.length
  ));
}

function selectCompletenessWarnings(synsem: HpsgSynsem, warn: (warning: string) => void): void {
  const route = synsem.head.route?.attachmentClass !== "procedure" ? synsem.head.route : undefined;
  const dose = synsem.head.dose?.attachmentClass !== "procedure" ? synsem.head.dose : undefined;
  const site = synsem.valence.site?.attachmentClass !== "procedure" ? synsem.valence.site : undefined;
  const schedule = synsem.head.schedule?.attachmentClass !== "procedure" ? synsem.head.schedule : undefined;
  const amount = dose?.value !== undefined || dose?.range !== undefined || dose?.clinicalQuantity?.projectedDose;
  if (dose?.unresolvedAmount === "missing-unit")
    warn("The new dose refers to the previous timing. Confirm its unit before use.");
  if (dose?.unresolvedAmount === "unknown-unit")
    warn("The dose unit is unrecognized. Check the written amount before use.");
  if (dose?.unresolvedAmount === "invalid-fraction")
    warn("The dose fraction has a zero denominator. Check the written amount before use.");
  if (route?.code === RouteCode["Oral route"] && synsem.valence.prn && !amount)
    warn("Incomplete sig: missing dose for oral administration.");
  if (route?.code === RouteCode["Topical route"] && site?.text && !synsem.valence.prn && !hasStructuredTiming(schedule))
    warn("Incomplete sig: missing timing or PRN qualifier for topical site administration.");
  if (route?.code === RouteCode["Intravitreal route (qualifier value)"] && !site?.text)
    warn("Intravitreal administrations require an eye site (e.g., OD/OS/OU).");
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

function smartMealExpansionAllowed(route: RouteCode | undefined, options: ParseOptions): boolean {
  const scope = options.smartMealExpansionScope;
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

function applySmartMealExpansion(
  schedule: HpsgScheduleFeature, route: RouteCode | undefined, options: ParseOptions | undefined
): void {
  const effectiveOptions = options ?? {};
  const mealExpansion = options?.smartMealExpansion;
  if (!mealExpansion || !smartMealExpansionAllowed(route, options)) {
    if (schedule.when?.length)
      schedule.when = sortWhenCodes(uniqueWhen(normalizeMealRelations(schedule.when, effectiveOptions)), effectiveOptions);
    return;
  }
  const dailyCadence = schedule.frequency !== undefined && schedule.period === 1 &&
    schedule.periodUnit === FhirPeriodUnit.Day;
  const hasInterval = schedule.period !== undefined && schedule.periodUnit !== undefined && !dailyCadence;
  let when = uniqueWhen(schedule.when ?? []);
  const genericRelation = when.find(code =>
    code === EventTiming["Before Meal"] || code === EventTiming["After Meal"] || code === EventTiming.Meal
  ) as keyof typeof MEAL_RELATION_CODES | undefined;
  if (genericRelation && dailyCadence && !hasInterval) {
    const expanded = expandRelationByFrequency(genericRelation, schedule.frequency, options);
    if (expanded) when = [...when.filter(code => code !== genericRelation), ...expanded];
  } else if (!when.length && dailyCadence && mealExpansion !== "explicit") {
    const expanded = expandRelationByFrequency(relationForContext(options), schedule.frequency, options);
    if (expanded) when = expanded;
  }
  if (when.length || schedule.when)
    schedule.when = sortWhenCodes(uniqueWhen(normalizeMealRelations(when, options)), options);
}

/** A selected weekday construction contributes its cardinality only when no
 * independent frequency daughter supplied a different recurrence. */
function selectScheduleDefaults(
  schedule: HpsgScheduleFeature | undefined, temporal: HpsgTemporalValence | undefined,
  selections: HpsgSynsem["cont"]["eventSelections"], route: HpsgRouteFeature | undefined, options: ParseOptions | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule || schedule.attachmentClass === "procedure" ||
      !schedule.dayOfMonth?.length && !schedule.dayOfWeek?.length &&
      !schedule.when?.length && (schedule.timeOfDay?.length ?? 0) < 2 && !options?.smartMealExpansion) return schedule;
  // A calendar interval can select one coordinated list of positions.
  // Resolve its positions only after every count daughter has attached.
  if (schedule.frequency === undefined && temporal?.independentCadence && !temporal.independentFrequency &&
      !schedule.dayOfMonth?.length && (schedule.dayOfWeek?.length ?? 0) <= 1 &&
      schedule.period && Number.isInteger(schedule.period) && (schedule.periodUnit === FhirPeriodUnit.Week ||
      schedule.periodUnit === FhirPeriodUnit.Month || schedule.periodUnit === FhirPeriodUnit.Year))
    schedule = selectedPositionCadence(schedule, temporal, selections);
  // An ordinal weekday selects a date each period, not the number
  // of doses on that date. The lexical selector's default of one can
  // be refined only by independently proved coordinated positions.
  if (ordinalWeekdaySelectorDefault(schedule, temporal))
    schedule = selectedPositionCadence(schedule, temporal, selections);
  const result = { ...schedule };
  const noIndependentCadence = result.occurrenceCap === undefined &&
    result.frequency === undefined && result.frequencyMax === undefined &&
    result.period === undefined && result.periodMax === undefined && result.periodUnit === undefined &&
    !result.when?.length && !result.timeOfDay?.length && !result.eventAlternatives?.length;
  if (result.dayOfMonth?.length && noIndependentCadence) {
    result.frequency = 1; result.period = 1; result.periodUnit = FhirPeriodUnit.Day;
  } else if (result.dayOfWeek?.length === 1 && noIndependentCadence) {
    result.period = 1; result.periodUnit = FhirPeriodUnit.Week;
  }
  // A generic meal relation and its named meal can denote one Event.
  // Count the selected positions only after resolving those relations.
  applySmartMealExpansion(result, route?.attachmentClass !== "procedure" ? route?.code : undefined, options);
  if (result.dayOfWeek?.length &&
      result.frequency === 1 && result.period && Number.isInteger(result.period) &&
      result.periodUnit === FhirPeriodUnit.Week &&
      result.timingCode === undefined && temporal?.weeklySelectorFrequency && !temporal.independentFrequency) {
    const slots = result.timeOfDay?.length || result.when?.length || 1;
    result.frequency = result.dayOfWeek.length * slots;
  }
  return result;
}

/** Subtract a local dose nominal only when exactly one position per
 * selected alternative matches, with another administration remaining.
 * Different offsets can place one alternative on separate daughters. */
export function remainingDosePositions(
  source: HpsgSynsem, positions: readonly { synsem: HpsgSynsem; choice?: object }[]
): (HpsgSynsem | undefined)[] | undefined {
  const slot = source.cont.clinicalAdjunct?.excludedPosition;
  if (!slot || !positions.length || positions.some(({ synsem, choice }) => !synsem.head.schedule ||
      synsem.head.schedule.attachmentClass === "procedure" ||
      synsem.head.schedule.eventAlternatives?.length && (choice || positions.length !== 1 ||
        !synsem.cont.eventSelections?.some(event => event.representation === "schedule" &&
          event.inheritedAdministration && event.timing?.schedule.eventAlternatives === synsem.head.schedule?.eventAlternatives)) ||
      synsem.valence.temporal?.independentFrequency)) return;
  const counts = new Map<object | undefined, { removed: number; retained: number }>();
  const result = positions.map(({ synsem, choice }) => {
    const schedule = synsem.head.schedule!;
    const count = counts.get(choice) ?? { removed: 0, retained: 0 };
    counts.set(choice, count);
    const when = schedule.when?.filter(event => slot.when.indexOf(event) < 0);
    const clocks = schedule.timeOfDay?.filter(clock => clock !== slot.timeOfDay &&
      (!slot.clock || !clockHourInRange(Number(clock.slice(0, 2)), slot.clock)));
    const size = (when?.length ?? 0) + (clocks?.length ?? 0);
    count.removed += (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0) - size;
    count.retained += size;
    const options = schedule.eventAlternatives?.map(option => {
      const events = option.when?.filter(event => slot.when.indexOf(event) < 0);
      const retained = events?.length ?? 0;
      counts.set(option, { removed: (option.when?.length ?? 0) - retained, retained });
      return { ...option, when: retained ? events : undefined };
    });
    const eventAlternatives = options?.some(option => option.when) ? options : undefined;
    if (!size && !eventAlternatives) return;
    const selected = { ...schedule, when: when?.length ? when : undefined, timeOfDay: clocks?.length ? clocks : undefined,
      ...(schedule.when?.length && !when?.length
        ? { offset: undefined, offsetMin: undefined, offsetMax: undefined } : {}),
      ...(options ? { eventAlternatives } : {}) };
    // A count supplied by the previous Time must account for all positions
    // in each choice before a single position can be removed.
    if (positions.length === 1 && schedule.periodUnit === FhirPeriodUnit.Day &&
        (schedule.frequency !== undefined || schedule.frequencyMax !== undefined)) {
      const fixed = (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0);
      if (schedule.period !== 1 || !schedule.frequency || schedule.periodMax !== undefined ||
          schedule.frequencyMax !== undefined || schedule.frequencyWithinDay ||
          (schedule.eventAlternatives?.length
            ? schedule.eventAlternatives.some(option => fixed + (option.when?.length ?? 0) !== schedule.frequency)
            : fixed !== schedule.frequency)) return;
      selected.frequency = schedule.frequency - 1;
      selected.timingCode = undefined;
    }
    const clinicalAdjunct = { ...synsem.cont.clinicalAdjunct!, excludedPosition: undefined };
    const temporal = synsem.valence.temporal;
    const anchors = temporal?.eventAnchors?.filter(anchor =>
      anchor.selectedScope === "procedure" || (when?.indexOf(anchor.event) ?? -1) >= 0 ||
      eventAlternatives?.some(option => (option.when?.indexOf(anchor.event) ?? -1) >= 0));
    const retained = temporal?.clocks?.map(row => row.selectedScope === "procedure" ? row : {
      ...row, values: row.values.filter(value => (clocks?.indexOf(value) ?? -1) >= 0),
      arguments: row.arguments?.filter(argument => argument.normalized &&
        (clocks?.indexOf(argument.normalized) ?? -1) >= 0)
    }).filter(row => row.values.length);
    // Preserve the shared lexical daughters. The selected Time and its
    // event projection must refer to the very same remaining positions.
    const eventSelections = schedule.eventAlternatives?.length ? synsem.cont.eventSelections?.map(event =>
      event.representation === "schedule" && event.timing?.schedule.eventAlternatives === schedule.eventAlternatives
        ? { ...event, timing: { ...event.timing!, schedule: { ...event.timing!.schedule, eventAlternatives } } }
        : event) : undefined;
    return { ...synsem, head: { ...synsem.head, schedule: selected }, cont: { ...synsem.cont, clinicalAdjunct,
      ...(eventSelections ? { eventSelections } : {}) },
      valence: temporal ? { ...synsem.valence, temporal: { ...temporal, eventAnchors: anchors, clocks: retained } }
        : synsem.valence };
  });
  if (positions.length === 1 && !result[0]) return;
  const common = counts.get(undefined);
  counts.delete(undefined);
  if (!counts.size && (common?.removed !== 1 || !common.retained)) return;
  let includesChoice: boolean | undefined;
  for (const count of counts.values()) {
    if (count.removed + (common?.removed ?? 0) !== 1 || !count.retained && !common?.retained) return;
    if (includesChoice !== undefined && includesChoice !== !!count.retained) return;
    includesChoice = !!count.retained;
  }
  return result;
}

/** Unary clause/context construction: defaulted meaning exists in SYNSEM before
 * projection. Its consumers neither search unused source nor resolve labels. */
export function selectHpsgClauseDefaults(sign: HpsgSign | undefined, options?: ParseOptions): HpsgSign | undefined {
  let source: HpsgSynsem = sign ? selectOwnedRouteMethod(sign.synsem) : {
    head: {}, valence: {}, cont: { clauseKind: "administration" }, nonlocal: {}
  };
  // A selected fragment can end before all source tokens are covered.
  // It has no remaining consumer. Close only the recurrence internal
  // to its own preparation, using the original frame for exact wording.
  const binding = source.head.dose?.actionBinding;
  if (binding?.preparation && !binding.administration && source.head.schedule &&
      source.head.schedule.attachmentClass !== "procedure" && !source.valence.temporal?.durations?.length) {
    const { sourceText, span } = binding.frame;
    if (sourceText && sourceText.length === span.end - span.start)
      source = localPreparationSchedule(source, (start, end) => sourceText.slice(start - span.start, end - span.start));
  }
  let warnings = sign?.warnings;
  const warn = (warning: string) => {
    if (warnings && warnings.indexOf(warning) >= 0) return;
    if (warnings === sign?.warnings) warnings = warnings ? [...warnings] : [];
    warnings!.push(warning);
  };
  const route = selectRouteDefault(source.head.route, source.head.method, source.head.dose,
    source.valence.site, options?.context ?? undefined, warn);
  const exception = source.cont.clinicalAdjunct?.excludedPosition;
  let selectedSign = sign;
  if (sign && exception && source.valence.instructionActions?.length) {
    // The exclusion owns the dose noun. Discharge only an unqualified
    // temporary reading of that same nominal, preserving authored facts.
    const actions = source.valence.instructionActions.map(frame =>
      frame.polarity === AdvicePolarity.Negate ? frame : selectActionArguments(frame, frame.args.filter(arg =>
        (arg.role === AdviceArgumentRole.Time ||
          arg.role === AdviceArgumentRole.Object && source.head.schedule?.timeOfDay?.length) &&
        arg.span?.end === exception.range.end && arg.span.start <= exception.range.start &&
        !arg.authoredPhrase && !arg.clockAlternatives?.length && !arg.sourceExtensions?.length &&
        arg.sourceId === undefined && !hasAdviceArgumentFacts({ ...arg, relation: undefined }))));
    if (actions.some((frame, index) => frame !== source.valence.instructionActions![index])) {
      source = publishSelectedActionOccurrences(source, source.head.method, actions);
      selectedSign = { ...sign, synsem: source };
    }
  }
  const dose = selectDoseDefault(selectedSign && selectedClauseDose(selectedSign), route, options);
  const site = selectSiteDefault(source.valence.site, route);
  if (exception) {
    const selected = remainingDosePositions(source, [{ synsem: source }])?.[0];
    if (selected) source = selected;
    else {
      const pending = { ...source.head.schedule, unresolvedCalendar: exception.range };
      const instructions = [...(source.valence.instructions ?? []),
        { text: exception.text, attachment: "administration" as const }];
      source = { ...source, head: { ...source.head, schedule: pending },
        valence: { ...source.valence, instructions } };
      warn(UNRESOLVED_CALENDAR_WARNING);
    }
  }
  const schedule = selectScheduleDefaults(source.head.schedule, source.valence.temporal,
    source.cont.eventSelections, route, options);
  const unchanged = route === source.head.route && dose === source.head.dose &&
    site === source.valence.site && schedule === source.head.schedule;
  const synsem: HpsgSynsem = unchanged ? source : {
    ...source, head: { ...source.head, route, dose, schedule }, valence: { ...source.valence, site }
  };
  selectCompletenessWarnings(synsem, warn);
  if (unchanged && warnings === sign?.warnings && (!sign || source === sign.synsem)) return sign;
  if (sign) return { ...sign, synsem, warnings, fs: {
    ...sign.fs, features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) }
  } };
  return {
    type: "clause-sign", span: { start: 0, end: 0 }, tokens: [], synsem,
    fs: signFeatureStructure("clause-sign", synsem), consumedTokenIndices: [],
    warnings, evidence: [], score: 0
  };
}
