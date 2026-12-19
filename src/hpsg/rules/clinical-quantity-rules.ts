import { mapIntervalUnit } from "../../timing-period";
import { clinicalMassTerm as massTerm } from "../quantity-lexicon";
import { licensesAdministrationDuration, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { resolveActionRelationSurface } from "../../relation-terminology";
import { routeLexicalRule } from "./core-rules";
import { adviceNominalLexicalRule } from "./advice-nominal-rules";
import { combineSigns } from "../unification";
import { LexKind } from "../../lexer/token-types";
import { getRouteMeaning, hasPrnMeaning, hasTimingAbbreviationMeaning } from "../../lexer/meaning";
import { FhirPeriodUnit, RouteCode, type EventTiming, type CanonicalDoseRange } from "../../types";
import { normalizeUnit } from "../../unit-lexicon";
import {
  HpsgClauseContext, lexicalRule, maximumCountLeadAt, maximumDosePerPeriodAt, normalizeTokenLower,
  quantityTokenAvailable as available, doseNumberValue, plainClinicalNumberAt, doseUnitIndexAfter,
  directDoseUnitAfter, medicationAmountAt, hasPrecedingMedicationAmount, clinicalDurationNumber, clinicalDurationAt, infusionDurationAt, selectedMethodDurationAt, precedingMedicationInstructionAction
} from "../rule-context";
import { EVERY_INTERVAL_TOKENS, FREQUENCY_NUMBER_WORDS, mapFrequencyAdverb } from "../timing-lexicon";
import {
  doseComparatorNumberAt,
  doseRangeNumberAt,
  compactMillionDoseNumber,
  additiveDoseNumberAt,
  attachedNumberUnitAt,
  DOSE_ADDITIVE_QUANTITY_CONNECTORS,
  DOSE_DIVISION_HEADS, DOSE_DIVISION_CONNECTORS, DOSE_DIVISION_MODIFIERS,
  DOSE_DIVISION_PARTICIPLES, DOSE_DIVISION_NOUNS, FREQUENCY_ALTERNATIVE_CONNECTORS,
  DOSE_FRACTION_DENOMINATOR_WORDS,
  DOSE_UNIT_CONNECTORS,
  DAYPART_INTERVAL_TOKENS,
  INSTRUCTION_LEADING_SEPARATORS, coordinationConnectorKind, sequenceConnectorEnd,
  INFUSION_DURATION_LEADS,
  MEDICATION_OBJECT_FILLERS,
  CLINICAL_RATE_ADMINISTRATION_HEADS,
  MAXIMUM_COUNT_LEAD_TOKENS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  SITE_TRAILING_INSTRUCTION_WORDS
} from "../lexical-classes";
import { courseTotalAmountAt } from "./timing-rules";
import {
  HpsgClinicalQuantityFeature,
  HpsgInstructionFeature,
  HpsgDimensionalQuantityTerm,
  HpsgDoseFeature,
  HpsgLexicalRule,
  HpsgScheduleFeature,
  HpsgRouteFeature,
  HpsgSign,
  lexicalSign
} from "../signature";

const WEIGHT_WARNING =
  "Weight-based dose: patient weight is required to calculate the actual administered amount.";
const WEIGHT_RATE_WARNING =
  "Weight-based rate: patientWeightKg is required to calculate the absolute medication amount.";

interface UnitExpression {
  compact: string;
  end: number;
}

/**
 * English additive quantity construction with a shared unit:
 * WHOLE + additive connector + FRACTION + UNIT.
 *
 * The unit is a daughter of the whole expression, so this cannot absorb
 * coordination where the first amount already has its own unit (for example,
 * "one tablet and half ...").
 */
function additiveFractionDose(
  context: HpsgClauseContext,
  start: number
) {
  const wholeToken = context.tokens[start];
  if (!wholeToken || !available(context, start) || !available(context, start + 1) ||
      !DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(normalizeTokenLower(context.tokens[start + 1]))) {
    return undefined;
  }
  const whole = doseNumberValue(wholeToken);
  if (whole === undefined) return undefined;
  const mixed = additiveDoseNumberAt(context.tokens, start, context.limit, whole);
  if (!mixed) return undefined;
  for (let i = start + 2; i <= mixed.numericIndex; i++)
    if (!available(context, i)) return undefined;
  const fractionEnd = mixed.numericIndex + 1;

  const unit = directDoseUnitAfter(context, fractionEnd);
  if (!unit) return undefined;
  const tokens = context.tokens.slice(start, unit.end);
  return lexicalSign({
    type: "dose-sign",
    rule: "hpsg.lex.clinicalQuantity.additiveFractionDose",
    tokens,
    consumedTokenIndices: tokens.map(token => token.index),
    synsem: {
      head: { dose: { value: mixed.value, unit: unit.unit } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 25
  });
}

function compactUnitExpression(
  context: HpsgClauseContext,
  start: number,
  accepts: (value: string) => boolean,
  attachedPrefix = ""
): UnitExpression | undefined {
  let compact = attachedPrefix.toLowerCase().replace(/[μµ]/gu, "u");
  let result: UnitExpression | undefined = compact && accepts(compact)
    ? { compact, end: start } : undefined;
  const maxParts = attachedPrefix ? 4 : 5;
  // Bound the dimensional terms and separators, not their surface tokens:
  // a numeric time denominator owns both daughters in `per 24 hours`.
  // Longest match keeps /kg from hiding a real time suffix.
  let cursor = start;
  for (let part = 1; part <= maxParts && available(context, cursor); part += 1) {
    const token = context.tokens[cursor];
    const separator = token.original === "/" || normalizeTokenLower(token) === "per";
    // Spaced expressions have a strict UNIT separator UNIT shape. Do not
    // absorb a following route or cadence into an unknown suffix.
    const expectsSeparator = attachedPrefix ? part % 2 === 1 : part % 2 === 0;
    if (part > 1 || attachedPrefix) {
      if (separator !== expectsSeparator) {
        // A compact dimensional term may end with the numeric half of a
        // time denominator (`mg/kg/24 hours`). Complete only that existing
        // denominator before asking the construction to license the whole unit.
        const unitSurface = normalizeTokenLower(token);
        const timeUnit = expectsSeparator ? mapIntervalUnit(unitSurface) : undefined;
        const slash = compact.lastIndexOf("/");
        if (timeUnit && slash >= 0 && clinicalTimeDenominator(compact.slice(slash + 1) + timeUnit)) {
          const completed = compact.toLowerCase().replace(/[μµ]/gu, "u") +
            (DAYPART_INTERVAL_TOKENS.has(unitSurface) ? unitSurface : timeUnit);
          if (accepts(completed)) result = { compact: completed, end: cursor + 1 };
        }
        break;
      }
    } else if (separator) break;
    let term = (token.canonical ?? token.original).replace(/\s+/gu, "");
    cursor++;
    if (!separator && part > 1) {
      const duration = clinicalDurationAt(context, cursor - 1);
      if (duration && duration.comparator === undefined) {
        term = `${duration.value}${DAYPART_INTERVAL_TOKENS.has(duration.unitSurface)
          ? duration.unitSurface : duration.unit}`;
        cursor = duration.end;
      }
    }
    compact += separator ? "/" : term;
    const normalized = compact.toLowerCase().replace(/[μµ]/gu, "u");
    if (accepts(normalized)) result = { compact: normalized, end: cursor };
  }
  return result;
}


export function volumeOrMassTerm(value: number, raw: string): HpsgDimensionalQuantityTerm | undefined {
  const mass = massTerm(value, raw);
  if (mass) return mass;
  const normalized = raw.toLowerCase();
  if (normalized === "ml") return { value, unit: "mL", dimension: "volume" };
  if (normalized === "l") return { value, unit: "L", dimension: "volume" };
  return undefined;
}

/** Numeric denominator morphology is shared by fixed and weight-based rates.
 * Each construction keeps its own licensed time-unit domain. */
function clinicalTimeDenominator(
  raw: string, resolveUnit: (unit: string) => FhirPeriodUnit | undefined = mapIntervalUnit
): { value: number; unit: FhirPeriodUnit; dimension: "time"; daypart?: EventTiming } | undefined {
  const parts = raw.match(/^(\d+(?:\.\d+)?|\.\d+)?([a-z]+)$/u);
  if (!parts) return undefined;
  const value = parts[1] ? Number(parts[1]) : 1;
  const unit = resolveUnit(parts[2]);
  const daypart = DAYPART_INTERVAL_TOKENS.get(parts[2]);
  return value > 0 && unit ? { value, unit, dimension: "time", ...(daypart ? { daypart } : {}) } : undefined;
}

export function clinicalRatePeriodUnit(raw: string): FhirPeriodUnit.Hour | FhirPeriodUnit.Minute | undefined {
  const unit = mapIntervalUnit(raw);
  return unit === FhirPeriodUnit.Hour || unit === FhirPeriodUnit.Minute ? unit : undefined;
}

function doseQuantityPeriodUnit(
  raw: string
): FhirPeriodUnit.Hour | FhirPeriodUnit.Minute | FhirPeriodUnit.Week | FhirPeriodUnit.Month | FhirPeriodUnit.Day | undefined {
  if (DAYPART_INTERVAL_TOKENS.has(raw)) return undefined;
  const unit = mapIntervalUnit(raw) ?? mapFrequencyAdverb(raw);
  return unit === FhirPeriodUnit.Hour || unit === FhirPeriodUnit.Minute ||
    unit === FhirPeriodUnit.Week || unit === FhirPeriodUnit.Month || unit === FhirPeriodUnit.Day ? unit : undefined;
}

function administrationCue(context: HpsgClauseContext, before: number, allowPrecedingDose = false) {
  const first = Math.max(0, before - 8);
  const maximum = allowPrecedingDose &&
    MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(context.tokens[before]));
  let precedingAmount = false, precedingSchedule = false;
  for (let index = before - 1; index >= first; index -= 1) {
    const token = context.tokens[index];
    const lower = normalizeTokenLower(token);
    if (maximum && (EVERY_INTERVAL_TOKENS.has(lower) ||
        hasTimingAbbreviationMeaning(token) || hasPrnMeaning(token))) precedingSchedule = true;
    // An administration head owns its nearest numeric argument. A later
    // cumulative limit cannot borrow it across the already administered dose.
    const selected = resolveMedicationInstructionAction(lower, context.options);
    const action = CLINICAL_RATE_ADMINISTRATION_HEADS.get(lower) ??
      (selected && CLINICAL_RATE_ADMINISTRATION_HEADS.get(selected.code));
    const definition = selected && (action || selected.administrationDurationIntroducers?.length)
      ? selected : action ? resolveMedicationInstructionAction(action, context.options, true) : undefined;
    if (definition) {
      if (!precedingAmount) return definition;
      // A scheduled or as-needed dose keeps its administration head. A later limit
      // cannot borrow that head as an infusion-rate instruction.
      if (!allowPrecedingDose || precedingSchedule) return undefined;
      // A borrowed administration head still belongs to its typed route.
      // Reuse the route constituent so multiword and configured routes retain
      // the same ownership as a single annotated route token.
      const route = routeLexicalRule();
      for (let routeStart = index + 1; routeStart < before; routeStart++)
        for (const sign of route.match(context, routeStart))
          if (sign.tokens[sign.tokens.length - 1].index < context.tokens[before].index &&
              sign.synsem.head.route?.code === RouteCode["Oral route"]) return undefined;
      return definition;
    }
    if (medicationAmountAt(context, index)) precedingAmount = true;
  }
  return undefined;
}

function durationAfter(
  context: HpsgClauseContext,
  start: number
): (NonNullable<ReturnType<typeof infusionDurationAt>> & { indices: number[]; routes?: HpsgSign[] }) | undefined {
  const limit = Math.min(context.limit, start + 8);
  let routes: HpsgSign[] | undefined;
  for (let index = start; index + 1 < limit; index += 1) {
    if (!available(context, index)) break;
    const token = normalizeTokenLower(context.tokens[index]);
    if (!INFUSION_DURATION_LEADS.has(token)) {
      const next = context.tokens[index + 1];
      // Only a route marker or an optional comma may intervene between a
      // rate and its duration. Never cross into another clinical action.
      const route = intravenousRouteAt(context, index);
      if (route) {
        (routes ??= []).push(route.sign);
        index = route.end - 1;
        continue;
      }
      if (token === "," && next && available(context, index + 1) &&
          (INFUSION_DURATION_LEADS.has(normalizeTokenLower(next)) ||
            intravenousRouteAt(context, index + 1))) continue;
      break;
    }
    const duration = infusionDurationAt(context, index + 1, true);
    if (!duration) continue;
    return { ...duration, routes,
      indices: Array.from({ length: duration.end - index }, (_, offset) => index + offset) };
  }
  return undefined;
}

/** Ranged runtime belongs to the existing schedule range, never a point rate denominator. */
function durationRangeSchedule(
  duration: ReturnType<typeof infusionDurationAt>
): HpsgScheduleFeature | undefined {
  return duration?.range ? {
    administrationDuration: duration.value,
    administrationDurationMax: duration.maximum,
    administrationDurationUnit: duration.unit,
    administrationDurationRange: duration.range
  } : undefined;
}

function tokensAt(context: HpsgClauseContext, indices: number[]) {
  return Array.from(new Set(indices)).sort((a, b) => a - b).map((index) => context.tokens[index]);
}

/** The route construction owns configured coding and terminology for a marked IV daughter. */
function intravenousRouteAt(
  context: HpsgClauseContext, index: number
): { route: HpsgRouteFeature; sign: HpsgSign; end: number } | undefined {
  if (!available(context, index) || INFUSION_DURATION_LEADS.has(normalizeTokenLower(context.tokens[index]))) return undefined;
  const sign = routeLexicalRule().match(context, index)[0];
  const route = sign?.synsem.head.route;
  // A configured route retains its selected code even when its written marker
  // is the registered IV daughter.
  const markedIV = getRouteMeaning(context.tokens[index])?.code === RouteCode["Intravenous route"];
  return route && (markedIV || route.code === RouteCode["Intravenous route"])
    ? { route, sign, end: index + sign.tokens.length } : undefined;
}

/** The bounded duration construction already selected each intervening route.
 * Compose those exact daughters here; a later clause cover cannot recover an
 * omitted route from mere interval containment. */
function composeSelectedQuantityRoutes(
  context: HpsgClauseContext, quantity: HpsgSign, routes: readonly HpsgSign[] | undefined
): HpsgSign | undefined {
  let result = quantity;
  for (const route of routes ?? []) {
    const combined = combineSigns(result, route, context.deps, "hpsg.cx.clinical-quantity-route");
    if (!combined) return undefined;
    combined.tokens.sort((left, right) => left.index - right.index);
    combined.consumedTokenIndices.sort((left, right) => left - right);
    result = combined;
  }
  return result;
}

function clinicalSign(
  context: HpsgClauseContext,
  rule: string,
  indices: number[],
  clinicalQuantity: HpsgClinicalQuantityFeature | undefined,
  dose?: HpsgDoseFeature,
  schedule?: HpsgScheduleFeature,
  warning?: string,
  explicitRoute?: HpsgRouteFeature
) {
  const tokens = tokensAt(context, indices);
  return lexicalSign({
    type: "dose-sign",
    rule,
    tokens,
    consumedTokenIndices: tokens.map((token) => token.index),
    synsem: {
      head: {
        dose: clinicalQuantity ? { ...dose, clinicalQuantity } : dose,
        schedule,
        ...(explicitRoute !== undefined ? { route: explicitRoute } : {})
      },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    warnings: warning ? [warning] : undefined,
    score: 60
  });
}

function activeDoseInCarrierOverTime(
  context: HpsgClauseContext,
  start: number,
  value: number,
  attachedUnit?: string,
  phraseStart = start,
  activeRange?: HpsgDoseFeature["range"]
) {
  const unitShift = attachedUnit ? -1 : 0;
  const activeUnitToken = context.tokens[start + 1];
  const activeUnit = attachedUnit ?? (activeUnitToken && normalizeTokenLower(activeUnitToken));
  const possibleProduct = context.tokens[start + 2 + unitShift];
  // Registered product nouns may appear between the active amount and its
  // carrier. Compact >=20mg owns its unit in the same source token.
  const productShift = possibleProduct && available(context, start + 2 + unitShift) &&
    MEDICATION_OBJECT_FILLERS.has(normalizeTokenLower(possibleProduct)) ? 1 : 0;
  const inToken = context.tokens[start + 2 + unitShift + productShift];
  const carrierStart = start + 3 + unitShift + productShift;
  const carrierValueToken = context.tokens[carrierStart];
  if (!activeUnit || !inToken || !carrierValueToken ||
      normalizeTokenLower(inToken) !== "in") return undefined;
  const qualifiedCarrier = carrierValueToken.kind === LexKind.Number ? undefined :
    doseComparatorNumberAt(context.tokens, carrierStart, context.limit, normalizeTokenLower(carrierValueToken));
  const attachedCarrier = !qualifiedCarrier && carrierValueToken.kind !== LexKind.Number
    ? attachedNumberUnitAt((carrierValueToken.canonical ?? carrierValueToken.lower).replace(/[{};]+|\.+$/gu, "")) : undefined;
  const plainCarrier = !qualifiedCarrier && !attachedCarrier
    ? plainClinicalNumberAt(context, carrierStart) : undefined;
  const carrierNumber = qualifiedCarrier?.value ?? plainCarrier?.value ?? attachedCarrier?.value;
  let carrierUnitStart = (qualifiedCarrier?.numericIndex ?? plainCarrier?.numericIndex ?? carrierStart) + 1;
  // A fractional numeric daughter owns its optional partitive/article,
  // equally for bare and qualified carrier amounts.
  if (!(qualifiedCarrier?.rawUnit || attachedCarrier?.rawUnit) && carrierNumber !== undefined &&
      (carrierNumber < 1 || plainCarrier?.fractional || qualifiedCarrier &&
        DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[qualifiedCarrier.numericIndex])))) {
    while (available(context, carrierUnitStart) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[carrierUnitStart]))) carrierUnitStart++;
  }
  const carrierUnitToken = context.tokens[carrierUnitStart];
  const carrierUnit = qualifiedCarrier?.rawUnit ?? attachedCarrier?.rawUnit ??
    (carrierUnitToken && available(context, carrierUnitStart) ? normalizeTokenLower(carrierUnitToken) : undefined);
  if (carrierNumber === undefined || carrierNumber <= 0 || !carrierUnit) return undefined;
  const activeDose = massTerm(value, normalizeUnit(activeUnit, context.options) ?? activeUnit);
  const carrier = volumeOrMassTerm(carrierNumber, normalizeUnit(carrierUnit, context.options) ?? carrierUnit);
  if (!activeDose || !carrier || carrier.dimension !== "volume" ||
      !administrationCue(context, phraseStart)) return undefined;
  if (qualifiedCarrier) carrier.comparator = qualifiedCarrier.comparator;

  // The carrier-volume constituent may have a nominal daughter between its
  // unit and the infusion-duration head: "500 mL normal saline over 4 h".
  // This is a bounded lexical NP inside a dimensionally licensed construction,
  // not a dictionary/keyword rule for saline, solution, dextrose, etc.
  // A number or clause separator cannot be silently absorbed as material.
  let cursor = carrierUnitStart + (qualifiedCarrier?.rawUnit || attachedCarrier?.rawUnit ? 0 : 1);
  const materialStart = cursor;
  while (cursor - materialStart < 3 && available(context, cursor)) {
    const token = context.tokens[cursor];
    const word = normalizeTokenLower(token);
    if (INFUSION_DURATION_LEADS.has(word) || SITE_TRAILING_INSTRUCTION_WORDS.has(word) ||
        token.kind !== LexKind.Word) break;
    const route = intravenousRouteAt(context, cursor);
    if (route && available(context, route.end) &&
        (INFUSION_DURATION_LEADS.has(normalizeTokenLower(context.tokens[route.end])) ||
          SITE_TRAILING_INSTRUCTION_WORDS.has(normalizeTokenLower(context.tokens[route.end])))) break;
    cursor++;
  }
  const materialEnd = cursor;
  const mannerStart = cursor;
  while (available(context, cursor) &&
      SITE_TRAILING_INSTRUCTION_WORDS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  const routeIndex = cursor;
  const markedRoute = intravenousRouteAt(context, cursor);
  const markedIV = markedRoute !== undefined;
  const routeEnd = markedRoute?.end ?? cursor;
  if (markedRoute) cursor = markedRoute.end;
  // The existing instruction lexicon supplies these exact manner daughters;
  // the enclosing quantity must compose them before its interval closes.
  while (available(context, cursor) &&
      SITE_TRAILING_INSTRUCTION_WORDS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  const mannerEnd = cursor;
  const overToken = context.tokens[cursor];
  if (!overToken || !INFUSION_DURATION_LEADS.has(normalizeTokenLower(overToken))) return undefined;
  const duration = infusionDurationAt(context, cursor + 1, true);
  if (!duration || duration.value <= 0) return undefined;
  const durationValue = duration.value, durationUnit = duration.unit, durationEnd = duration.end;
  const durationQualifier = duration.comparator ? { comparator: duration.comparator } : {};

  const carrierAmount = { value: carrier.value, unit: carrier.unit,
    ...(carrier.comparator ? { comparator: carrier.comparator } : {}) };
  const clinicalQuantity: HpsgClinicalQuantityFeature = {
    representation: duration.range ? "dose" : "dose-with-rate-ratio",
    status: "resolved",
    numerator: duration.range
      ? activeRange ? { range: activeRange, unit: activeDose.unit, dimension: activeDose.dimension } : activeDose
      : carrier,
    denominators: duration.range ? [] : [{ value: durationValue, unit: durationUnit, dimension: "time", ...durationQualifier }],
    ...(!activeRange ? { projectedDose: { value, unit: activeDose.unit } } : {}),
    // A ranged runtime cannot supply a point rate denominator. Retain its
    // independently authored vehicle volume alongside the active drug amount.
    ...(duration.range ? { carrierVolume: carrierAmount } : { rateNumerator: carrierAmount }),
    ...(materialEnd > materialStart ? { carrierMaterial: {
      text: context.state.input.slice(
        context.tokens[materialStart].sourceStart,
        context.tokens[materialEnd - 1].sourceEnd
      ),
      range: {
        start: context.tokens[materialStart].sourceStart,
        end: context.tokens[materialEnd - 1].sourceEnd
      }
    } } : {}),
    ...(!duration.range ? { administrationDuration: { value: durationValue, unit: durationUnit, ...durationQualifier } } : {})
  };
  let sign = composeSelectedQuantityRoutes(context, clinicalSign(
    context,
    "hpsg.lex.clinicalQuantity.activeDoseInCarrierOverTime",
    Array.from({ length: durationEnd - start }, (_, offset) => start + offset)
      .filter(index => index < mannerStart || index >= mannerEnd),
    clinicalQuantity,
    activeRange ? { range: activeRange, unit: activeDose.unit } : clinicalQuantity.projectedDose,
    { ...durationRangeSchedule(duration), sourceRanges: [{
      start: overToken.sourceStart, end: context.tokens[durationEnd - 1].sourceEnd
    }] }
  ), markedRoute ? [markedRoute.sign] : undefined);
  if (!sign) return undefined;
  for (let index = mannerStart; index < mannerEnd;) {
    if (markedIV && index === routeIndex) { index = routeEnd; continue; }
    const manner = adviceNominalLexicalRule().match(context, index).find(candidate =>
      candidate.tokens.every(token => token.index < mannerEnd &&
        !(markedIV && routeIndex <= token.index && token.index < routeEnd)) &&
      candidate.synsem.valence.instructions?.some(row => row.frames?.some(frame =>
        frame.args.length > 0 && frame.args.every(argument => argument.role === "manner"))));
    if (!manner) return undefined;
    const combined = combineSigns(sign, manner, context.deps, "hpsg.cx.clinical-quantity-manner");
    if (!combined) return undefined;
    combined.tokens.sort((left, right) => left.index - right.index);
    combined.consumedTokenIndices.sort((left, right) => left - right);
    sign = combined;
    index = manner.tokens[manner.tokens.length - 1].index + 1;
  }
  return sign;
}

function fixedVolumeOverTime(
  context: HpsgClauseContext,
  start: number,
  value: number,
  attachedUnit?: string,
  phraseStart = start
) {
  const unitToken = context.tokens[start + 1];
  const unit = attachedUnit ?? (unitToken && normalizeTokenLower(unitToken));
  const unitShift = attachedUnit ? -1 : 0;
  if (!unit) return undefined;
  const numerator = volumeOrMassTerm(value, unit);
  if (!numerator) return undefined;
  // IV may be written between a volume and its administration duration:
  // "Infuse 500 mL IV over 2 hours". License that exact route phrase as a
  // typed lexical contribution; don't reinterpret arbitrary intervening text.
  const routeStart = start + 2 + unitShift;
  const markedRoute = intravenousRouteAt(context, routeStart);
  // A mass dose needs the explicit IV daughter before this dimensional runtime
  // construction can own its duration. Other mass doses keep their selected method.
  if (numerator.dimension !== "volume" && !markedRoute) return undefined;
  const shift = (markedRoute ? markedRoute.end - routeStart : 0) + unitShift;
  const overToken = context.tokens[start + 2 + shift];
  if (!overToken) return undefined;
  const durationLead = normalizeTokenLower(overToken);
  const lead = INFUSION_DURATION_LEADS.get(durationLead);
  const dimensionalLead = lead !== undefined;
  if (!dimensionalLead && !resolveActionRelationSurface(durationLead, ["temporal"])) return undefined;
  const duration = infusionDurationAt(context, start + 3 + shift, true);
  if (!duration) return undefined;
  const method = precedingMedicationInstructionAction(context, start + 2 + shift);
  const methodOwned = selectedMethodDurationAt(context, start + 2 + shift, durationLead, method, duration);
  if (!dimensionalLead && !methodOwned) return undefined;
  // An explicitly denied selected head is not an absent head or its canonical cue alias.
  if (!methodOwned && method?.administrationDurationIntroducers !== undefined) return undefined;
  const cue = dimensionalLead && !methodOwned ? administrationCue(context, phraseStart) : undefined;
  // A dimensional constituent cannot override an explicit selected method license.
  // Unheaded permission belongs to the existing declarative lead vocabulary.
  if (cue?.administrationDurationIntroducers !== undefined &&
      !licensesAdministrationDuration(cue, durationLead, duration.unit)) return undefined;
  if (!lead?.unheaded && !methodOwned && !cue) return undefined;
  if (duration.range) {
    return clinicalSign(context, "hpsg.lex.clinicalQuantity.fixedVolumeOverTime",
      Array.from({ length: duration.end - start }, (_, offset) => start + offset),
      undefined, { value, unit: numerator.unit }, {
        ...durationRangeSchedule(duration),
        sourceRanges: [{ start: overToken.sourceStart, end: context.tokens[duration.end - 1].sourceEnd }]
      }, undefined, markedRoute?.route);
  }
  const durationQualifier = duration.comparator ? { comparator: duration.comparator } : {};
  const clinicalQuantity: HpsgClinicalQuantityFeature = {
    representation: "dose-with-rate-ratio",
    status: "resolved",
    numerator,
    denominators: [{ value: duration.value, unit: duration.unit, dimension: "time", ...durationQualifier }],
    projectedDose: { value, unit: numerator.unit },
    administrationDuration: { value: duration.value, unit: duration.unit, ...durationQualifier }
  };
  return clinicalSign(
    context,
    "hpsg.lex.clinicalQuantity.fixedVolumeOverTime",
    Array.from({ length: duration.end - start }, (_, offset) => start + offset),
    clinicalQuantity,
    clinicalQuantity.projectedDose,
    { sourceRanges: [{
      start: overToken.sourceStart, end: context.tokens[duration.end - 1].sourceEnd
    }] },
    undefined,
    markedRoute?.route
  );
}

/** Rate heads own their marker before the site/advice fallbacks run. */
function separateRateMarker(context: HpsgClauseContext, phraseStart: number): number | undefined {
  const index = phraseStart - 1, token = context.tokens[index];
  return token && available(context, index) && /^(?:at|@)$/u.test(normalizeTokenLower(token))
    ? index : undefined;
}

function weightQuantity(
  context: HpsgClauseContext,
  start: number,
  value: number,
  expression: UnitExpression,
  phraseStart = start,
  range?: CanonicalDoseRange
) {
  const parts = expression.compact.split("/");
  if (parts.length < 2 || parts[1] !== "kg") return undefined;
  const scalar = massTerm(value, parts[0]);
  if (!scalar) return undefined;
  const numerator = range
    ? { range: { ...range }, unit: scalar.unit, dimension: scalar.dimension }
    : scalar;
  const marker = separateRateMarker(context, phraseStart);
  const indices = [
    ...(marker !== undefined ? [marker] : []),
    ...Array.from({ length: expression.end - start }, (_, offset) => start + offset),
  ];
  const bodyMass: HpsgDimensionalQuantityTerm = {
    value: 1,
    unit: "kg",
    dimension: "patient-mass"
  };
  const suffix = parts[2];
  const perDose = suffix === "dose";
  // Compound denominator morphology (e.g. /24h or /30min) is independent of
  // the medication, route, and placement of a division complement.
  const denominator = suffix ? clinicalTimeDenominator(suffix, doseQuantityPeriodUnit) : undefined;
  const periodValue = denominator?.value ?? 1;
  const periodUnit = denominator?.unit;
  if (parts.length > 3 || (suffix && !perDose &&
      (!periodUnit || periodUnit === FhirPeriodUnit.Month || periodValue <= 0))) {
    return clinicalSign(context, "hpsg.lex.clinicalQuantity.weight.unsupported", indices, {
      representation: "rate-quantity",
      status: "unsupported",
      numerator,
      denominators: [bodyMass],
      requiresPatientWeight: true,
      reviewReason: "unsupported-weight-based-rate"
    });
  }

  // As for fixed-time quantities, an unheaded period amount licenses an
  // explicit division. Unheaded one-day and 24-hour totals remain incomplete;
  // their original denominator still owns the projected division cadence.
  const dailyPeriod = periodUnit === FhirPeriodUnit.Day && periodValue === 1 ||
    periodUnit === FhirPeriodUnit.Hour && periodValue === 24;
  const periodTotal = Boolean(denominator &&
    !clinicalRateHeadAt(context, phraseStart, expression.end, false, denominator.value, !dailyPeriod).rateSpecific);
  const total = periodTotal && dailyPeriod;

  if (range) {
    if (!denominator || perDose) {
      return clinicalSign(context,
        perDose ? "hpsg.lex.clinicalQuantity.weightPerDose" : "hpsg.lex.clinicalQuantity.weightDose",
        indices, {
          representation: "dose", status: "resolved", numerator, denominators: [bodyMass],
          requiresPatientWeight: true
        }, { range: { ...range }, unit: `${scalar.unit}/kg` }, undefined, WEIGHT_WARNING);
    }
    const duration = total ? undefined : durationAfter(context, expression.end);
    if (duration) indices.push(...duration.indices);
    return composeSelectedQuantityRoutes(context,
      clinicalSign(context, "hpsg.lex.clinicalQuantity.weightRangeTotal", indices, {
      representation: total ? "dose" : "rate-quantity",
      status: total ? "incomplete" : "resolved",
      numerator, denominators: [bodyMass, denominator],
      ...(duration && !duration.range ? { administrationDuration: { value: duration.value, unit: duration.unit,
        ...(duration.comparator ? { comparator: duration.comparator } : {}) } } : {}),
      ...(periodTotal ? { dailyTotal: true } : {}),
      ...(total ? { reviewReason: "incomplete-weight-based-dose" as const } : {}),
      requiresPatientWeight: true
    }, total ? { unit: `${scalar.unit}/kg` } : undefined, durationRangeSchedule(duration),
      total ? undefined : WEIGHT_RATE_WARNING), duration?.routes);
  }

  const rateTime = total ? undefined : periodUnit;
  if (rateTime) {
    const duration = durationAfter(context, expression.end);
    if (duration) indices.push(...duration.indices);
    return composeSelectedQuantityRoutes(context,
      clinicalSign(context, "hpsg.lex.clinicalQuantity.weightRate", indices, {
      representation: "rate-quantity",
      status: "resolved",
      numerator,
      denominators: [
        bodyMass,
        { value: periodValue, unit: rateTime, dimension: "time" }
      ],
      administrationDuration: duration && !duration.range ? { value: duration.value, unit: duration.unit,
        ...(duration.comparator ? { comparator: duration.comparator } : {}) } : undefined,
      ...(periodTotal ? { dailyTotal: true } : {}),
      requiresPatientWeight: true
    }, undefined, durationRangeSchedule(duration), WEIGHT_RATE_WARNING), duration?.routes);
  }

  const doseUnit = `${numerator.unit}/kg`;
  const daily = Boolean(suffix);
  if (!daily || perDose) {
    return clinicalSign(context,
      perDose ? "hpsg.lex.clinicalQuantity.weightPerDose" : "hpsg.lex.clinicalQuantity.weightDose",
      indices, {
      representation: "dose",
      status: "resolved",
      numerator,
      denominators: [bodyMass],
      projectedDose: { value, unit: doseUnit },
      requiresPatientWeight: true
    }, { value, unit: doseUnit }, undefined, WEIGHT_WARNING);
  }

  return clinicalSign(context, "hpsg.lex.clinicalQuantity.weightDailyIncomplete", indices, {
    representation: "dose",
    status: "incomplete",
    numerator,
    denominators: [bodyMass, denominator!],
    dailyTotal: true,
    requiresPatientWeight: true,
    reviewReason: "incomplete-weight-based-dose"
  });
}

/** Stock phrases and explicit registrations share the adjacent route constituent.
 * Ordinary annotated single-token routes keep their fast path. */
function rateRouteCode(context: HpsgClauseContext, index: number, before = false): RouteCode | undefined {
  const token = context.tokens[index];
  if (!token || !available(context, index)) return undefined;
  if (!context.options?.routeMap) {
    const code = getRouteMeaning(token)?.code;
    if (code) return code;
  }
  const route = routeLexicalRule(before ? index + 1 : undefined);
  if (!before) return route.match(context, index)[0]?.synsem.head.route?.code;
  // The existing route owner admits at most 24 tokens. Each lookbehind asks
  // for one complete adjacent span, never a second alias lookup or full parse.
  for (let start = Math.max(0, index - 23); start <= index; start++) {
    const match = route.match(context, start)[0]?.synsem.head.route;
    if (match) return match.code;
  }
  return undefined;
}

/** Shared lexical rate-head ownership, including a local route or AT marker. */
export function clinicalRateHeadAt(
  context: HpsgClauseContext, phraseStart: number, end: number, allowPrecedingDose = false, period = 1,
  routeIsRateHead = true
): { licensed: boolean; rateSpecific: boolean; marker: number | undefined } {
  const cueIndex = phraseStart - (context.tokens[phraseStart - 1]?.original === "," ? 2 : 1);
  const cue = context.tokens[cueIndex];
  const marker = separateRateMarker(context, phraseStart);
  const afterIndex = end + (context.tokens[end]?.original === "," ? 1 : 0);
  // A trailing route cannot reinterpret a registered maximum. Independently
  // preceding rate heads retain their existing qualified-flow ownership.
  const maximum = MAXIMUM_COUNT_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[phraseStart])) ||
    cue && MAXIMUM_COUNT_LEAD_TOKENS.has(normalizeTokenLower(cue));
  const markedRate = marker !== undefined || context.tokens[phraseStart].lower.startsWith("@") ||
    routeIsRateHead && !maximum && (rateRouteCode(context, cueIndex, true) === RouteCode["Intravenous route"] &&
      (period <= 1 || allowPrecedingDose || !hasPrecedingMedicationAmount(context, phraseStart)) ||
      !maximumCountLeadAt(context, phraseStart) &&
        rateRouteCode(context, afterIndex) === RouteCode["Intravenous route"]);
  // A unit-denominator maximum can constrain the selected infusion's flow.
  // The dimensional caller excludes authored cumulative windows; only an
  // infusion-specific head may share this constraint with its preceding dose.
  const infusionMaximum = maximum && period === 1;
  const administration = markedRate ? undefined :
    administrationCue(context, phraseStart, allowPrecedingDose && !maximum || infusionMaximum);
  const selectedAdministration = maximum && !administration?.administrationDurationIntroducers?.length
    ? undefined : administration;
  return { marker, licensed: Boolean(markedRate || selectedAdministration),
    rateSpecific: Boolean(markedRate || selectedAdministration?.administrationDurationIntroducers?.length) };
}

/** The same completed dimensional quantity owns its lexical extent
 * and any adjacent rate continuation. */
function publishQuantity(context: HpsgClauseContext, start: number, sign: HpsgSign): HpsgSign[] {
  const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
  for (const token of sign.tokens) owned.add(token.index);
  const signs = [sign];
  (context.clinicalCache.quantityLookahead ??= new Map()).set(start, signs);
  offerRateContinuation(context, sign);
  return signs;
}

/** A rate licenses a following bare rate through a complete sequence
 * connector. Its own marker, route and runtime are already accounted for
 * in the selected constituent, regardless of their token count. The actual
 * sequence mother determines method and route inheritance. */
function offerRateContinuation(context: HpsgClauseContext, sign: HpsgSign): void {
  const quantity = sign.synsem.head.dose?.clinicalQuantity;
  if (!quantity || quantity.representation === "dose" || quantity.status !== "resolved" || quantity.dailyTotal) return;
  let start = sign.span.end;
  if (start >= context.limit) return;
  if (INSTRUCTION_LEADING_SEPARATORS.has(context.tokens[start].original)) start++;
  if (start < context.limit && coordinationConnectorKind(normalizeTokenLower(context.tokens[start])) === "conjunction")
    start++;
  const next = start < context.limit ? sequenceConnectorEnd(context.tokens, start) : undefined;
  if (next === undefined || next >= context.limit) return;
  for (let i = sign.span.end; i < next; i++) if (!available(context, i)) return;
  (context.clinicalCache.continuedRateHeads ??= new Set()).add(next);
}

function fixedTimeQuantity(
  context: HpsgClauseContext,
  start: number,
  value: number,
  expression: UnitExpression,
  phraseStart = start,
  comparator?: HpsgClinicalQuantityFeature["numerator"]["comparator"],
  maximum?: ReturnType<typeof maximumDosePerPeriodAt>,
  range?: HpsgDoseFeature["range"]
) {
  const parts = expression.compact.split("/");
  if (parts.length !== 2) return undefined;
  const scalar = volumeOrMassTerm(value, parts[0]);
  const parsedDenominator = clinicalTimeDenominator(parts[1], surface =>
    !maximum && DAYPART_INTERVAL_TOKENS.has(surface) ? mapIntervalUnit(surface) : doseQuantityPeriodUnit(surface));
  if (!scalar || !parsedDenominator) return undefined;
  const { daypart, ...denominator } = parsedDenominator;
  // Calendar-denominated maximums remain cumulative dose limits, even when
  // an infusion method independently licenses an unqualified daily flow.
  if (maximum && !clinicalRatePeriodUnit(denominator.unit)) return undefined;
  const numerator = range
    ? { range: { ...range }, unit: scalar.unit, dimension: scalar.dimension }
    : scalar;
  // A bare/approximate per-time rate can complete the preceding volume,
  // with or without a comma. A qualified limit still needs its own marker
  // or local head; the earlier volume cannot lend the administration cue.
  const completesVolume = comparator === undefined || comparator === "~";
  const continued = !maximum && completesVolume && clinicalRatePeriodUnit(denominator.unit) &&
    context.clinicalCache.continuedRateHeads?.has(phraseStart);
  const head = continued ? { marker: undefined, licensed: true, rateSpecific: true } :
    clinicalRateHeadAt(context, phraseStart, expression.end, completesVolume, denominator.value);
  // A declared daypart anchors an administration, not an elapsed infusion rate.
  const indices = [
    ...(head.marker !== undefined ? [head.marker] : []),
    ...Array.from({ length: expression.end - start }, (_, offset) => start + offset)
  ];
  // A calendar-period amount belongs to the dose unless an explicit rate
  // marker or the selected method owns an infusion. Keep an authored elapsed
  // 24-hour denominator distinct from a civil day.
  if (!maximum && (daypart || !head.rateSpecific) && (denominator.unit === FhirPeriodUnit.Day ||
      denominator.value === 24 && denominator.unit === FhirPeriodUnit.Hour ||
      denominator.unit === FhirPeriodUnit.Week || denominator.unit === FhirPeriodUnit.Month)) {
    const dose = { ...(range ? { range } : { value }), unit: numerator.unit };
    return clinicalSign(context, "hpsg.lex.clinicalQuantity.dailyDose", indices, range ? undefined : {
      representation: "dose", status: "resolved", numerator, denominators: [], projectedDose: { value, unit: numerator.unit }
    }, dose, { frequency: 1, period: denominator.value, periodUnit: denominator.unit,
      ...(daypart ? { when: [daypart] } : {}) });
  }
  const duration = durationAfter(context, expression.end);
  // A clause-initial rate with its own elapsed duration is a complete typed
  // complement. The selected sequential construction owns its omitted method.
  const completeRateComplement = completesVolume && phraseStart === 0 && duration !== undefined;
  if (!completeRateComplement && !head.licensed) return undefined;
  if (duration) indices.push(...duration.indices);
  return composeSelectedQuantityRoutes(context,
    clinicalSign(context, "hpsg.lex.clinicalQuantity.fixedRate", indices, {
    representation: "rate-quantity",
    status: "resolved",
    numerator,
    denominators: [denominator],
    // The existing total marker licenses explicit division over this typed
    // period. An infusion/AT head retains independent rate ownership.
    ...(!head.rateSpecific && !maximum ? { dailyTotal: true } : {}),
    administrationDuration: duration && !duration.range ? { value: duration.value, unit: duration.unit,
        ...(duration.comparator ? { comparator: duration.comparator } : {}) } : undefined
  }, undefined, durationRangeSchedule(duration)), duration?.routes);
}

/** The registered division argument owns its complete authored extent. */
export function dividedDoseCountAt(context: HpsgClauseContext, start: number) {
  const first = normalizeTokenLower(context.tokens[start]);
  let cursor = start;
  if (DOSE_DIVISION_HEADS.has(first)) {
    cursor += 1;
    const connector = context.tokens[cursor];
    if (!connector || !DOSE_DIVISION_CONNECTORS.has(normalizeTokenLower(connector))) return undefined;
  } else if (!DOSE_DIVISION_CONNECTORS.has(first)) return undefined;
  cursor += 1;
  const ranged = doseRangeNumberAt(context.tokens, cursor, context.limit, false,
    token => FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)]);
  const countToken = context.tokens[cursor];
  if (!countToken || !available(context, cursor)) return undefined;
  const count = ranged?.range.low ?? (countToken.kind === LexKind.Number
    ? countToken.value : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(countToken)]);
  if (count === undefined || !Number.isInteger(count) || count <= 0 ||
      ranged && (!Number.isInteger(ranged.range.high) || ranged.range.high <= 0)) return undefined;
  cursor = (ranged?.numericIndex ?? cursor) + 1;
  const connector = context.tokens[cursor];
  const alternative = !ranged && connector && FREQUENCY_ALTERNATIVE_CONNECTORS.has(normalizeTokenLower(connector));
  if (alternative) {
    const upper = context.tokens[cursor + 1];
    const upperCount = upper?.kind === LexKind.Number ? upper.value : upper && FREQUENCY_NUMBER_WORDS[normalizeTokenLower(upper)];
    if (!available(context, cursor + 1) || upperCount === undefined || !Number.isInteger(upperCount) || upperCount <= 0) return undefined;
    cursor += 2;
  }
  if (context.tokens[cursor] && DOSE_DIVISION_MODIFIERS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  if (context.tokens[cursor] && DOSE_DIVISION_PARTICIPLES.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  const doses = context.tokens[cursor];
  if (!doses || !DOSE_DIVISION_NOUNS.has(normalizeTokenLower(doses))) return undefined;
  for (let at = start; at <= cursor; at++) if (!available(context, at)) return undefined;
  return { end: cursor + 1, count, unresolved: !!(ranged || alternative) };
}

/** A division complement supplies cardinality, never an administered dose. */
function dividedDoseCountSign(context: HpsgClauseContext, start: number) {
  const selected = dividedDoseCountAt(context, start);
  if (!selected) return;
  const tokens = context.tokens.slice(start, selected.end);
  const doses = tokens[tokens.length - 1];
  const text = context.state.input.slice(tokens[0].sourceStart, doses.sourceEnd);
  const divisionInstruction: HpsgInstructionFeature = {
    text, evidence: [{ rule: "hpsg.lex.clinicalQuantity.division", lexicalCategory: "instruction",
      spans: [{ start: tokens[0].sourceStart, end: doses.sourceEnd, text }] }]
  };
  if (selected.unresolved) {
    // A range or disjunction owns its whole cardinality, but supplies no
    // scalar division count. Preserve the source beside the existing dose.
    return lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.clinicalQuantity.unresolvedDivisionCount",
      lexicalCategory: "instruction", tokens,
      synsem: { head: {}, valence: { instructions: [divisionInstruction] }, cont: { clauseKind: "administration" } },
      score: 45
    });
  }
  return lexicalSign({
    type: "dose-sign", rule: "hpsg.lex.clinicalQuantity.divisionCount",
    tokens,
    synsem: { head: { dose: { divisionCount: selected.count, divisionInstruction } }, valence: {}, cont: {} },
    score: 45
  });
}

/** Attach an authored qualifier to the quantity that the numeric head owns.
 * A drug amount in a carrier does not qualify the carrier's volume/rate;
 * a standalone rate qualifier does not qualify an independent drug dose. */
function qualifyClinicalSign(
  context: HpsgClauseContext, phraseStart: number, numericStart: number,
  sign: HpsgSign | undefined,
  comparator: HpsgClinicalQuantityFeature["numerator"]["comparator"]
): HpsgSign | undefined {
  if (!comparator) {
    if (!sign || phraseStart === numericStart) return sign;
    return lexicalSign({ type: sign.type, rule: sign.evidence[0].rule,
      tokens: [...context.tokens.slice(phraseStart, numericStart), ...sign.tokens]
        .sort((a, b) => a.index - b.index),
      synsem: sign.synsem, warnings: sign.warnings,
      score: sign.score + numericStart - phraseStart });
  }
  const dose = sign?.synsem.head.dose;
  const quantity = dose?.clinicalQuantity;
  if (!sign || !dose || !quantity && dose.value === undefined) return undefined;
  const projectedDose = quantity?.projectedDose
    ? { ...quantity.projectedDose, comparator } : undefined;
  const clinicalQuantity = quantity ? {
    ...quantity,
    // Explicit active-in-carrier quantity has a distinct rateNumerator.
    // The leading number belongs only to its projected drug dose.
    numerator: quantity.rateNumerator ? quantity.numerator : { ...quantity.numerator, comparator },
    ...(projectedDose ? { projectedDose } : {})
  } : undefined;
  const tokens = [...context.tokens.slice(phraseStart, numericStart), ...sign.tokens]
    .sort((a, b) => a.index - b.index);
  return lexicalSign({
    type: "dose-sign", rule: sign.evidence[0].rule,
    tokens,
    synsem: { ...sign.synsem, head: {
      ...sign.synsem.head,
      // A ranged runtime leaves its volume as a scalar dose, with no point rate.
      dose: { ...dose, ...(projectedDose || !quantity ? { comparator } : {}),
        ...(clinicalQuantity ? { clinicalQuantity } : {}) }
    } },
    warnings: sign.warnings, score: sign.score + numericStart - phraseStart + 2
  });
}

/** Bounded dimensional quantity construction; unresolved weight amounts
 * remain typed rates instead of fabricated scalar administrations. */
/** Instruction lookahead asks the same typed quantity owner before absorbing
 * a later body token. Each start is matched once in this chart context; the
 * normal lexical enumeration then reuses the sign, without a pre-scan. */
export function clinicalQuantityAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  const matches = context.clinicalCache.quantityLookahead ??= new Map<number, HpsgSign[]>();
  const cached = matches.get(start);
  if (cached) return cached;
  const result = matchClinicalQuantity(context, start);
  matches.set(start, result);
  return result;
}

export function clinicalQuantityLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.clinicalQuantity", (context, start) =>
    context.clinicalCache.quantityLookahead?.get(start) ?? matchClinicalQuantity(context, start));
}

function matchClinicalQuantity(context: HpsgClauseContext, start: number): HpsgSign[] {
  const token = context.tokens[start];
  if (!token || !available(context, start)) return [];
  // A complete numeric or qualified daughter owns its suffix, including an
  // unlicensed rate phrase. Its bare value must not become a competing rate.
  if (context.clinicalCache.quantityTokenIndices?.has(token.index) ||
      context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) return [];
  const division = dividedDoseCountSign(context, start);
  if (division) {
    // Cardinality owns the whole division constituent, including a medial
    // DIVIDED modifier that cannot independently become opaque advice.
    const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
    for (const token of division.tokens) owned.add(token.index);
    const signs = [division];
    (context.clinicalCache.quantityLookahead ??= new Map()).set(start, signs);
    return signs;
  }
  let phraseStart = start;
  let quantityToken = token;
  const lower = token.kind === LexKind.Number ? "" : normalizeTokenLower(token);
  const quantityLower = lower.startsWith("@") && lower.length > 1 ? lower.slice(1) : lower;
  let qualified = token.kind === LexKind.Number ? undefined :
    doseComparatorNumberAt(context.tokens, start, context.limit, quantityLower);
  // AT is a rate head when its following quantity has a per-time unit.
  // Start that constituent at AT, before the generic site rule can claim
  // "at approximately" as an anatomical destination.
  if (!qualified && (lower === "at" || lower === "@")) {
    const next = context.tokens[start + 1];
    if (next && available(context, start + 1)) {
      phraseStart++;
      quantityToken = next;
      qualified = next.kind === LexKind.Number ? undefined :
        doseComparatorNumberAt(context.tokens, phraseStart, context.limit, normalizeTokenLower(next));
    }
  }
  // Read the complete numeric head before an attached unit. A million
  // suffix scales the number, while an attached @ only licenses a rate.
  const attachedLower = !qualified && quantityToken.kind !== LexKind.Number
    ? quantityToken.lower.replace(/^@|[{};]+|\.+$/gu, "") : undefined;
  const compactMillion = attachedLower?.endsWith("m") ? compactMillionDoseNumber(attachedLower) : undefined;
  const markedNumber = quantityToken.lower.startsWith("@") && /^@(?:\d+(?:\.\d+)?|\.\d+)$/u.test(quantityToken.lower)
    ? Number(quantityToken.lower.slice(1)) : undefined;
  const rangedNumber = qualified ? undefined : doseRangeNumberAt(context.tokens, phraseStart, context.limit);
  if (rangedNumber) {
    for (let index = phraseStart; index <= rangedNumber.numericIndex; index++)
      if (!available(context, index)) return [];
  }
  const plainNumber = qualified || rangedNumber ? undefined :
    plainClinicalNumberAt(context, phraseStart, compactMillion ?? markedNumber);
  const numericStart = rangedNumber?.numericIndex ?? qualified?.numericIndex ?? plainNumber?.numericIndex ?? phraseStart;
  if (courseTotalAmountAt(context, phraseStart)) return [];
  // The general lower-case normalizer strips leading punctuation, but a
  // leading dot is a significant decimal point in '.1mcg/kg/min'. Trim
  // trailing sentence punctuation only; never turn .1 into 1.
  const attached = compactMillion === undefined && attachedLower
    ? attachedNumberUnitAt(attachedLower) : undefined;
  const value = rangedNumber?.range.high ?? qualified?.value ?? plainNumber?.value ?? attached?.value;
  // Both a qualified amount ('~0.1mcg/kg per min') and an exact compact
  // amount ('0.1mcg/kg per min') use one bounded dimensional unit grammar.
  const unit = (qualified?.rawUnit ?? attached?.rawUnit)?.replace(/[μµ]/gu, "u");
  if (value === undefined || value <= 0 || (!unit && !available(context, numericStart + 1))) return [];
  // The numeric daughter owns the article/preposition in a fractional unit
  // complement ("half a mL", "three quarters of a mg"). All dimensional
  // constructions start after that complement, keeping its original value.
  let quantityEnd = numericStart;
  if (!unit && (value < 1 || plainNumber?.fractional || qualified &&
      DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[qualified.numericIndex])))) {
    while (available(context, quantityEnd + 1) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[quantityEnd + 1]))) quantityEnd++;
  }
  const comparator = qualified?.comparator;
  // A complete cumulative maximum owns its elapsed period. Its amount must
  // not become a competing volume-over-time administration.
  const maximum = qualified && maximumDosePerPeriodAt(context, phraseStart);
  if (maximum && !maximum.rateDenominator) return [];
  const activeInCarrier = qualifyClinicalSign(context, phraseStart, quantityEnd,
    activeDoseInCarrierOverTime(context, quantityEnd, value, unit, phraseStart, rangedNumber?.range), comparator);
  const volume = activeInCarrier ?? (rangedNumber ? undefined : qualifyClinicalSign(context, phraseStart, quantityEnd,
    fixedVolumeOverTime(context, quantityEnd, value, unit, phraseStart), comparator));
  if (volume) {
    // The volume-over-time construction owns its leading rate marker too.
    const sign = phraseStart > start ? lexicalSign({
      type: volume.type, rule: volume.evidence[0].rule,
      tokens: [token, ...volume.tokens], synsem: volume.synsem,
      warnings: volume.warnings, score: volume.score + 1
    }) : volume;
    return publishQuantity(context, start, sign);
  }
  const accepts = (candidate: string) => {
    const terms = candidate.split("/");
    if (terms[1] === "kg") {
      return Boolean(massTerm(value, terms[0])) &&
        // A pending numeric denominator is not a complete dimensional term.
        // compactUnitExpression must first attach its registered time unit.
        (terms.length === 2 || terms.length === 3 && Boolean(terms[2]) &&
          !Number.isFinite(Number(terms[2])));
    }
    return terms.length === 2 && Boolean(volumeOrMassTerm(value, terms[0])) &&
      Boolean(clinicalTimeDenominator(terms[1]));
  };
  const expression = compactUnitExpression(
    context, quantityEnd + 1, accepts, unit ?? ""
  );
  if (!expression) {
    // Only a scalar unit can finish the additive dose construction. A per-time
    // continuation belongs to the complete mixed numeric daughter above.
    const additive = !rangedNumber && plainNumber?.mixed ? additiveFractionDose(context, phraseStart) : undefined;
    return additive ? [additive] : [];
  }
  const weight = qualifyClinicalSign(context, phraseStart, quantityEnd,
    weightQuantity(context, quantityEnd, value, expression, phraseStart, rangedNumber?.range), comparator);
  if (weight) {
    // Weight rates own the same external AT/@ marker as fixed rates.
    // Publish ownership before the site fallback examines that marker.
    return publishQuantity(context, start, weight);
  }
  const fixed = qualifyClinicalSign(context, phraseStart, quantityEnd,
    fixedTimeQuantity(context, quantityEnd, value, expression, phraseStart, comparator, maximum, rangedNumber?.range), comparator);
  if (fixed) {
    return publishQuantity(context, start, fixed);
  } else if (!rangedNumber || clinicalTimeDenominator(expression.compact.split("/")[1])) {
    // An unsupported rate range still owns both numeric endpoints.
    // Unit morphology already established a per-time quantity. Without a
    // licensed rate head it remains source text; its numeric daughter must
    // not become a separate, unitless administration dose.
    const owned = context.clinicalCache.unlicensedRateTokenIndices ??= new Set<number>();
    for (let index = phraseStart; index < expression.end; index++) {
      owned.add(context.tokens[index].index);
    }
  }
  return [];
}
