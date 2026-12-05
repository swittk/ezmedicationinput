import {
  type QuantityLexicalContext, quantityTokenAvailable, plainClinicalNumberAt,
  doseUnitIndexAfter, directDoseUnitAfter, normalizeClinicalDoseUnit, hasPrecedingMedicationAmount
} from "./quantity-lexicon";
export {
  quantityTokenAvailable, doseNumberValue, plainClinicalNumberAt, doseUnitIndexAfter,
  compoundDoseUnitAt, directDoseUnitAfter, medicationAmountAt, hasPrecedingMedicationAmount
} from "./quantity-lexicon";
import { listMedicationInstructionConcepts, medicationInstructionConceptCodings, normalizeConceptSurface, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { EVENT_TIMING_TOKENS } from "../maps";
import { FIXED_TIMING_PERIOD_SECONDS } from "../timing-summary";
import { licensesAdministrationDuration, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { Token, ParserState } from "../parser-state";
import { shouldJoinAdjacentSourceTokens } from "../locale-detection";
import { AdviceArgumentRole, type FhirCoding, AdviceRelation, EventTiming, FhirPeriodUnit, ParseOptions, type CanonicalScheduleExpr, type CanonicalSiteExpr, type MedicationInstructionActionDefinition } from "../types";
import { LexKind, type LexToken } from "../lexer/token-types";
import { MAX_EVENT_TIMING_EXPRESSION_PARTS, resolveEventTimingExpression } from "../event-timing-expression";
import { normalizeUnit } from "../unit-lexicon";
import { FREQUENCY_NUMBER_WORDS, mapFrequencyAdverb, mapIntervalUnit } from "./timing-lexicon";
import type { MedicationDateListMatch } from "../date-interpretation";
import {
  parseMedicationGuard,
  type ParsedMedicationGuard
} from "./constructions";
import {
  ADMINISTRATION_WINDOW_INSTRUCTIONS,
  ANTE_MERIDIEM_TOKENS,
  MERIDIEM_TOKENS,
  POST_MERIDIEM_TOKENS,
  normalizeTokenLower,
  attachedNumberUnitAt,
  doseComparatorNumberAt,
  doseRangeNumberAt,
  RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS, INSTRUCTION_DURATION_UNITS,
  ACTION_SEQUENCE_MARKERS,
  HARD_SEGMENT_BOUNDARY_TOKENS,
  INSTRUCTION_LEADING_SEPARATORS,
  INFUSION_DURATION_LEADS,
  coordinationConnectorKind,
  additiveDoseNumberAt,
  DOSE_NUMBER_WORDS,
  DOSE_FRACTION_WORDS,
  DOSE_FRACTION_DENOMINATOR_WORDS,
  DOSE_UNIT_CONNECTORS,
  DAYPART_INTERVAL_TOKENS,
  DOSE_FRACTION_ARTICLES,
  EVENT_ARTICLE_TOKENS,
  INSTRUCTION_NOMINAL_ARTICLES,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  DOSE_COMPARATOR_PREFIXES,
  MAXIMUM_COUNT_LEAD_SEQUENCES,
  MAXIMUM_PERIOD_PREPOSITIONS,
  MAXIMUM_PERIOD_MODIFIERS,
  OCCURRENCE_CAP_PERIOD_PHRASES,
  OCCURRENCE_COUNT_WORDS,
  parseClockAt,
  RELATIVE_TIME_END_LEADS,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION,
  SLEEP_EVENT_ALIASES,
  NEXT_DAY_MODIFIERS,
  NEXT_DAY_HEADS,
  NEXT_DAY_PREPOSITIONS,
  NEXT_DAY_START_LEADS,
  WORKFLOW_NOUNS,
  WORKFLOW_EVENT_PHASE_VERBS,
  WORKFLOW_EVENT_PHASE_NOMINAL_LEADS
} from "./lexical-classes";
export { normalizeTokenLower, parseClockToken } from "./lexical-classes";
import { HpsgLexicalRule, HpsgSign } from "./signature";
import { HpsgProjectionDeps } from "./projection";
import { HpsgUnificationContext } from "./unification";

export interface HpsgClauseContext {
  state: ParserState;
  tokens: Token[];
  /** Completed lexical tokens for the same clause, before semantic annotation. */
  rawTokens?: LexToken[];
  options?: ParseOptions;
  /** A selected regimen daughter may inherit a proved administration governor. */
  inheritedAdministration?: true;
  /** Selected left anatomy for a licensed coordinated lateral-site daughter. */
  inheritedSite?: CanonicalSiteExpr;
  dateSpans: MedicationDateListMatch[];
  limit: number;
  deps: HpsgProjectionDeps & HpsgUnificationContext;
  clinicalCache: {
    /** Existing lexical matches requested early by instruction body lookahead. */
    quantityLookahead?: Map<number, HpsgSign[]>;
    /** PRN daughters after final conditional-owner admission. */
    prnLookahead?: Map<number, HpsgSign[]>;
    /** Nominal PRN daughters retained independently of final admission. */
    prnNominalLookahead?: Map<number, HpsgSign[]>;
    /** Route ownership is shared by chart admission and adjacent lexical consumers. */
    routeLookahead?: Map<number, HpsgSign[]>;
    /** Product signs requested early by a competing instruction head. */
    productLookahead?: Map<number, HpsgSign[]>;
    /** Complete administration schedules already admitted by the lexical chart.
     * Generic source-tail fallback cannot detach their internal words. */
    scheduleTokenIndices?: Set<number>;
    /** Exact timing daughters owned by a complete, admitted unguarded schedule. */
    ownedScheduleDaughterStarts?: Set<number>;
    /** Typed nominal signs requested before generic instruction fallback. */
    siteLookahead?: Map<number, HpsgSign[]>;
    medicationGuardScanned?: true;
    medicationGuard?: ParsedMedicationGuard;
    /** Tokens owned by a complete medication range, dimensional quantity or cumulative limit.
     * Numeric, site and advice fallbacks must not detach its daughters. */
    quantityTokenIndices?: Set<number>;
    /** A recognized per-time expression still owns its numeral when no rate
     * head licenses it. Scalar-dose fallback must not detach that numeral. */
    unlicensedRateTokenIndices?: Set<number>;
  };
  project?: boolean;
}

export function medicationGuardForContext(
  context: HpsgClauseContext
): ParsedMedicationGuard | undefined {
  if (!context.clinicalCache.medicationGuardScanned) {
    context.clinicalCache.medicationGuard = parseMedicationGuard(context.state.input, context.tokens, undefined, context.options);
    context.clinicalCache.medicationGuardScanned = true;
  }
  return context.clinicalCache.medicationGuard;
}

/** A marker phrase owns each of its lexical tokens, including IF inside
 * ONLY IF. Such a token cannot independently introduce a PRN phrase.
 * @param context Shared cached typed guard producer.
 * @param start Candidate lexical token index.
 */
export function isMedicationGuardMarker(context: HpsgClauseContext, start: number): boolean {
  const token = context.tokens[start];
  if (!token || !medicationConditionLexicalFeatures(context.options?.locale).tokenCue.test(token.sourceText ?? token.original)) return false;
  const guard = medicationGuardForContext(context);
  return Boolean(guard && guard.start <= token.sourceStart && token.sourceStart < guard.markerEnd);
}

export function startsMedicationGuard(
  context: HpsgClauseContext,
  start: number
): boolean {
  const token = context.tokens[start];
  if (!token ||
      !medicationConditionLexicalFeatures(context.options?.locale).tokenCue.test(token.sourceText ?? token.original)) {
    return false;
  }
  const guard = medicationGuardForContext(context);
  return Boolean(
    guard && token.sourceStart <= guard.start && guard.start < token.sourceEnd
  );
}

export function sourceRangeOverlapsContextDate(
  context: HpsgClauseContext,
  start: number,
  end: number
): boolean {
  for (const span of context.dateSpans) {
    if (start < span.end && span.start < end) return true;
  }
  return false;
}

export function isPunctuation(lower: string): boolean {
  return !lower || /^[;:(),.]+$/.test(lower) || lower === "!" || lower === "?";
}

/** Registered, immediate treatment origin following a temporal quantity. */
export function immediateTreatmentOriginAt(context: QuantityLexicalContext, start: number): boolean {
  const members = tokensAvailable(context, start, 2);
  return !!members && NEXT_DAY_START_LEADS.has(normalizeTokenLower(members[0])) &&
    EVENT_TIMING_TOKENS[normalizeTokenLower(members[1])] === EventTiming.Immediate;
}

/** An interval origin cannot displace an explicitly introduced runtime. */
export function treatmentStartOriginAt(context: HpsgClauseContext, start: number, durationStart: number): boolean {
  const introducer = context.tokens[durationStart - 1];
  return !(introducer && INFUSION_DURATION_LEADS.has(normalizeTokenLower(introducer))) &&
    immediateTreatmentOriginAt(context, start);
}

/** Infusion quantities and runtime lookahead share the same elapsed nominal. */
export function infusionDurationAt(context: HpsgClauseContext, start: number, allowRange = false) {
  const duration = clinicalDurationAt(context, start, allowRange);
  if (!duration || duration.unit !== FhirPeriodUnit.Hour && duration.unit !== FhirPeriodUnit.Minute &&
      duration.unit !== FhirPeriodUnit.Second ||
      treatmentStartOriginAt(context, duration.end, start)) return undefined;
  return { ...duration, unit: duration.unit };
}

/** The nearest selected action or clause boundary owns a following complement. */
export function precedingMedicationInstructionAction(context: HpsgClauseContext, start: number) {
  // A complete elapsed onset may intervene regardless of its number of surface tokens.
  for (let index = start - 1; index >= 0; index -= 1) {
    const candidate = context.tokens[index];
    if (!candidate) break;
    const lower = normalizeTokenLower(candidate);
    // A comma can separate complements of the same action; hard punctuation
    // and an explicit phase sequence still close that action's ownership.
    if (lower !== "," && isPunctuation(lower) || ACTION_SEQUENCE_MARKERS.has(lower)) break;
    const definition = resolveMedicationInstructionAction(lower, context.options);
    if (definition) return definition;
  }
  return undefined;
}

/** The selected method contributes the exact elapsed daughter it licenses. */
export function selectedMethodDurationAt(
  context: HpsgClauseContext,
  start: number,
  relation: string,
  definition: MedicationInstructionActionDefinition | undefined,
  recognized?: ClinicalDurationMatch
): ClinicalDurationMatch | undefined {
  if (!definition?.administrationDurationIntroducers?.length) return undefined;
  // An explicit onset head owns its IN/AFTER interval, including a range.
  const onset = context.tokens[start - 1];
  if (onset && NEXT_DAY_START_LEADS.has(normalizeTokenLower(onset))) return undefined;
  const duration = recognized ?? clinicalDurationAt(context, start + 1, true);
  if (!duration || !licensesAdministrationDuration(definition, relation, duration.unit)) return undefined;
  // An ambiguous IN interval remains onset when its next daughter supplies
  // a distinct runtime licensed by this same selected action.
  if (relation === AdviceRelation.In) {
    const runtimeLead = duration.end + (context.tokens[duration.end]?.original === "," ? 1 : 0);
    const following = context.tokens[runtimeLead];
    const next = following && normalizeTokenLower(following);
    const runtime = next && next !== relation && clinicalDurationAt(context, runtimeLead + 1, true);
    if (runtime && licensesAdministrationDuration(definition, next, runtime.unit)) return undefined;
  }
  return duration;
}

export function precedingMethodDurationAt(
  context: HpsgClauseContext, start: number, relation: string, recognized?: ClinicalDurationMatch
): ClinicalDurationMatch | undefined {
  return selectedMethodDurationAt(
    context, start, relation, precedingMedicationInstructionAction(context, start), recognized);
}

export function isClockLikeLower(lower: string): boolean {
  return /^[0-9]{1,2}[:.][0-9]{2}$/.test(lower);
}

export function isAmPmLower(lower: string): boolean {
  return MERIDIEM_TOKENS.has(lower);
}

export function isAnteMeridiemLower(lower: string): boolean {
  return ANTE_MERIDIEM_TOKENS.has(lower);
}

export function isPostMeridiemLower(lower: string): boolean {
  return POST_MERIDIEM_TOKENS.has(lower);
}

export function tokensAvailable(
  context: QuantityLexicalContext,
  start: number,
  span: number
): Token[] | undefined {
  if (start + span > (context.limit ?? context.tokens.length)) {
    return undefined;
  }
  const tokens: Token[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const token = context.tokens[start + offset];
    if (!token || context.state?.consumed.has(token.index)) {
      return undefined;
    }
    tokens.push(token);
  }
  return tokens;
}

const ADMINISTRATION_WINDOWS_BY_FIRST = new Map<string, typeof ADMINISTRATION_WINDOW_INSTRUCTIONS>();
for (const definition of ADMINISTRATION_WINDOW_INSTRUCTIONS) {
  const first = definition.parts[0];
  if (!first) continue;
  const candidates = ADMINISTRATION_WINDOWS_BY_FIRST.get(first);
  if (candidates) candidates.push(definition);
  else ADMINISTRATION_WINDOWS_BY_FIRST.set(first, [definition]);
}

/** Select the longest eligible stock window before its construction takes the tokens. */
export function administrationWindowTemplateAt(
  context: QuantityLexicalContext, start: number, use: "instruction" | "activity" | "offset"
): typeof ADMINISTRATION_WINDOW_INSTRUCTIONS[number] | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const candidates = ADMINISTRATION_WINDOWS_BY_FIRST.get(normalizeTokenLower(context.tokens[start]));
  if (!candidates) return undefined;
  const limit = context.limit ?? context.tokens.length;
  candidate: for (const definition of candidates) {
    if ((use !== "offset" && definition.offsetOnly) ||
        (use !== "instruction" && (!definition.relation || !definition.activity)) ||
        start + definition.parts.length > limit) continue;
    for (let offset = 1; offset < definition.parts.length; offset++) {
      const token = context.tokens[start + offset];
      if (!token || context.state?.consumed.has(token.index) ||
          normalizeTokenLower(token) !== definition.parts[offset]) continue candidate;
    }
    return definition;
  }
  return undefined;
}

const ACTIVITY_NOUN_PREFIXES = new Set<string>();
for (const concept of listMedicationInstructionConcepts()) {
  if (concept.role !== AdviceArgumentRole.Activity) continue;
  const surfaces = [concept.code, concept.display, ...(concept.aliases ?? [])];
  for (const locale of Object.keys(concept.localeAliases ?? {})) {
    surfaces.push(...concept.localeAliases![locale]);
  }
  for (const surface of surfaces) {
    const normalized = normalizeConceptSurface(surface);
    for (let end = 1; end <= normalized.length; end += 1) {
      ACTIVITY_NOUN_PREFIXES.add(normalized.slice(0, end));
    }
  }
}

/** Stop noun matching as soon as neither the built-in nor caller lexicon
 * can extend the observed source prefix.
 * @param surface Source-preserving or canonicalized candidate noun text.
 * @param context Clause containing the optional caller concept dictionary.
 */
function isRegisteredActivityPrefix(surface: string, context: QuantityLexicalContext): boolean {
  const prefix = normalizeConceptSurface(surface);
  if (ACTIVITY_NOUN_PREFIXES.has(prefix)) return true;
  const custom = context.options?.instructionConceptMap;
  for (const key of Object.keys(custom ?? {})) {
    const concept = custom![key];
    if (concept.role !== AdviceArgumentRole.Activity) continue;
    const surfaces = [key, concept.code ?? "", concept.display ?? "", ...(concept.aliases ?? [])];
    for (const locale of Object.keys(concept.localeAliases ?? {})) {
      surfaces.push(...concept.localeAliases![locale]);
    }
    if (surfaces.some(value => normalizeConceptSurface(value).startsWith(prefix))) return true;
  }
  return false;
}

/** Read the longest registered activity noun while retaining original tokens.
 * @param context Shared clause and caller vocabulary.
 * @param start First noun token, after any separate nominal modifier.
 * @param prefixLength Length of a source-attached lexical modifier already interpreted by its construction.
 */
export function activityConceptAt(
  context: QuantityLexicalContext,
  start: number,
  prefixLength = 0
): { length: number; display: string; i18n?: Record<string, string>; coding?: FhirCoding } | undefined {
  let match: { length: number; display: string; i18n?: Record<string, string>; coding?: FhirCoding } | undefined;
  for (let length = 1; start + length <= (context.limit ?? context.tokens.length); length += 1) {
    const tokens = tokensAvailable(context, start, length);
    if (!tokens || tokens[tokens.length - 1].kind === LexKind.Separator) break;
    // Registered nouns may span several Thai lexical tokens without spaces.
    // Reuse the source-aware join instead of translating each morpheme first.
    const sourceSurface = joinTokenText(tokens).slice(prefixLength);
    const canonicalSurface = tokens.map(normalizeTokenLower).join(" ").slice(prefixLength);
    if (!isRegisteredActivityPrefix(sourceSurface, context) &&
        !isRegisteredActivityPrefix(canonicalSurface, context)) break;
    const concept = resolveMedicationInstructionConcept(sourceSurface, context.options)
      ?? resolveMedicationInstructionConcept(canonicalSurface, context.options);
    if (concept?.role !== AdviceArgumentRole.Activity) continue;
    match = {
      length,
      display: concept.display,
      i18n: concept.i18n ? { ...concept.i18n } : undefined,
      // Activity timing carries one concept, so prefer its registered exact
      // external equivalent over the local registry identifier.
      coding: concept.coding ?? concept.externalCodings?.[0] ?? medicationInstructionConceptCodings(concept)[0]
    };
  }
  return match;
}


/** The existing activity noun plus optional event phase is one temporal nominal.
 * Shared with opaque-source admission so a declared event does not lose its owner. */
export function activityEventNominalAt(context: QuantityLexicalContext, start: number) {
  if (quantityTokenAvailable(context, start) && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[start]))) start++;
  let activity = activityConceptAt(context, start);
  let nounStart = start, hasEventPhase = false;
  // A complete selected Activity keeps priority over a compositional phase.
  if (!activity) {
    const first = quantityTokenAvailable(context, start) ? normalizeTokenLower(context.tokens[start]) : undefined;
    for (const lead of WORKFLOW_EVENT_PHASE_NOMINAL_LEADS) {
      if (lead[0] !== first) continue;
      let length = 1;
      while (length < lead.length && quantityTokenAvailable(context, start + length) &&
          normalizeTokenLower(context.tokens[start + length]) === lead[length]) length++;
      if (length !== lead.length) continue;
      nounStart += length;
      activity = activityConceptAt(context, nounStart);
      hasEventPhase = true;
      break;
    }
  }
  let end = nounStart + (activity?.length ?? 0);
  if (!activity) {
    while (quantityTokenAvailable(context, end) && WORKFLOW_NOUNS.has(normalizeTokenLower(context.tokens[end]))) end++;
    if (end === nounStart) return undefined;
  }
  const phase = quantityTokenAvailable(context, end) ? context.tokens[end] : undefined;
  if (phase && WORKFLOW_EVENT_PHASE_VERBS.has(normalizeTokenLower(phase))) {
    hasEventPhase = true;
    end++;
  }
  return { start, activity, hasEventPhase, end };
}


export function rangeFromTokens(tokens: Token[]): { start: number; end: number } | undefined {
  if (!tokens.length) {
    return undefined;
  }
  return {
    start: tokens[0].sourceStart,
    end: tokens[tokens.length - 1].sourceEnd
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitByLexicalSeparators(text: string, separators: ReadonlySet<string>): string[] {
  const activeSeparators = Array.from(separators).filter((separator) => separator.length > 0);
  if (!activeSeparators.length) {
    return [text];
  }
  const separatorPattern = new RegExp(activeSeparators.map(escapeRegExp).join("|"), "g");
  return text.split(separatorPattern);
}

export function hasLexicalSeparator(text: string, separators: ReadonlySet<string>): boolean {
  return splitByLexicalSeparators(text, separators).length > 1;
}

export function joinTokenText(tokens: Token[]): string {
  let text = "";
  let previous: Token | undefined;
  for (const current of tokens) {
    if (previous) {
      const sourceAdjacent = previous.sourceEnd === current.sourceStart;
      const unspacedBoundary = shouldJoinAdjacentSourceTokens(previous.original, current.original);
      if (!(sourceAdjacent && unspacedBoundary)) {
        text += " ";
      }
    }
    text += current.original;
    previous = current;
  }
  return text.replace(/\s+/g, " ").trim();
}

export function lexicalRule(
  id: string,
  match: HpsgLexicalRule<HpsgClauseContext>["match"]
): HpsgLexicalRule<HpsgClauseContext> {
  return { id, type: "word-sign", match };
}


/** Shared numeric-word inventory: clinical quantities and ordinary timing
 * interpret the same lexical number daughters, without string special cases. */
export function clinicalDurationNumber(token: Token | undefined): number | undefined {
  if (!token) return undefined;
  if (token.kind === LexKind.Number) return token.value !== undefined && token.value > 0 ? token.value : undefined;
  const word = normalizeTokenLower(token);
  const value = DOSE_NUMBER_WORDS.get(word) ?? FREQUENCY_NUMBER_WORDS[word] ?? DOSE_FRACTION_WORDS.get(word);
  return value !== undefined && value > 0 ? value : undefined;
}

/** Seconds are an existing action duration, without broadening cadence units. */
function clinicalDurationUnit(surface: string): FhirPeriodUnit | undefined {
  return mapIntervalUnit(surface) ??
    (INSTRUCTION_DURATION_UNITS.get(surface) === FhirPeriodUnit.Second ? FhirPeriodUnit.Second : undefined);
}

export interface ClinicalDurationMatch {
  value: number;
  maximum?: number;
  unit: FhirPeriodUnit;
  unitSurface: string;
  comparator?: CanonicalScheduleExpr["administrationDurationComparator"];
  range?: CanonicalScheduleExpr["administrationDurationRange"];
  end: number;
}

/** One elapsed-duration daughter shared by infusion amounts and dose-limit periods. */
export function clinicalDurationAt(
  context: QuantityLexicalContext, start: number, allowRange = false,
  unitForSurface = clinicalDurationUnit
): ClinicalDurationMatch | undefined {
  let token = context.tokens[start];
  if (!token || !quantityTokenAvailable(context, start)) return undefined;
  const pairedConnector = allowRange ? RANGE_HEAD_CONNECTORS.get(normalizeTokenLower(token)) : undefined;
  // Runtime ranges select the same complete numeric daughter as medication
  // amounts. Denominators and limit periods continue to request a scalar.
  const ranged = allowRange && doseRangeNumberAt(context.tokens, start,
    context.limit ?? context.tokens.length, false, clinicalDurationNumber);
  if (ranged) {
    let unitIndex = ranged.numericIndex + 1;
    // The upper fractional endpoint selects the same unit complement as a scalar.
    if (DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[ranged.numericIndex]))) {
      while (quantityTokenAvailable(context, unitIndex) &&
          DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[unitIndex]))) unitIndex++;
    }
    for (let index = start + 1; index <= unitIndex; index++) {
      if (!quantityTokenAvailable(context, index)) return undefined;
    }
    const unitSurface = normalizeTokenLower(context.tokens[unitIndex]);
    const unit = unitForSurface(unitSurface);
    if (!unit) return undefined;
    return { value: ranged.range.low, maximum: ranged.range.high, unit, unitSurface,
      range: { low: { value: ranged.range.low, unit }, high: { value: ranged.range.high, unit } },
      end: unitIndex + 1 };
  }
  if (pairedConnector) {
    start++;
    token = context.tokens[start];
    if (!token || !quantityTokenAvailable(context, start)) return undefined;
  }
  const qualified = token.kind === LexKind.Number ? undefined :
    doseComparatorNumberAt(context.tokens, start, context.limit ?? context.tokens.length, normalizeTokenLower(token), false);
  const articleFraction = !qualified && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(token)) &&
    quantityTokenAvailable(context, start + 1)
    ? DOSE_FRACTION_WORDS.get(normalizeTokenLower(context.tokens[start + 1])) : undefined;
  const attached = !qualified && token.kind !== LexKind.Number
    ? attachedNumberUnitAt((token.canonical ?? token.lower).replace(/[{};]+|\.+$/gu, "")) : undefined;
  const cardinal = articleFraction ?? attached?.value ?? (qualified ? undefined : clinicalDurationNumber(token));
  const denominator = articleFraction === undefined && cardinal !== undefined && quantityTokenAvailable(context, start + 1)
    ? DOSE_FRACTION_DENOMINATOR_WORDS.get(normalizeTokenLower(context.tokens[start + 1])) : undefined;
  const exact = cardinal === undefined ? undefined : denominator === undefined ? cardinal : cardinal * denominator;
  const mixed = exact === undefined || denominator !== undefined ? undefined :
    additiveDoseNumberAt(context.tokens, start, context.limit ?? context.tokens.length, exact, false);
  let unitIndex = (qualified?.numericIndex ?? mixed?.numericIndex ??
    (articleFraction === undefined && denominator === undefined ? start : start + 1)) + 1;
  const value = qualified?.value ?? mixed?.value ?? exact;
  if (value === undefined) return undefined;
  const rawUnit = qualified?.rawUnit ?? attached?.rawUnit;
  // The fraction selects its unit complement, including "of an hour".
  // Whole duration numbers retain their direct unit boundary.
  if (!rawUnit && value > 0 &&
      (value < 1 || mixed !== undefined || denominator !== undefined || qualified &&
        DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[qualified.numericIndex])))) {
    while (quantityTokenAvailable(context, unitIndex) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[unitIndex]))) unitIndex++;
  }
  const unitToken = context.tokens[unitIndex];
  const unitSurface = rawUnit ?? (unitToken && quantityTokenAvailable(context, unitIndex) ? normalizeTokenLower(unitToken) : undefined);
  const unit = unitSurface && unitForSurface(unitSurface);
  if (!unit || !unitSurface) return undefined;
  const end = unitIndex + (rawUnit ? 0 : 1);
  const lower = { value, unit, unitSurface, comparator: qualified?.comparator, end };
  const range = allowRange ? clinicalDurationRangeAfter(context, lower, unitForSurface, pairedConnector) : undefined;
  return range ?? (pairedConnector ? undefined : lower);
}

/** Compare fixed elapsed measures without replacing the authored unit. */
export function elapsedDurationInUnit(value: number, from: FhirPeriodUnit, to: FhirPeriodUnit): number | undefined {
  if (from === to) return value;
  const fromSeconds = FIXED_TIMING_PERIOD_SECONDS[from];
  const toSeconds = FIXED_TIMING_PERIOD_SECONDS[to];
  return fromSeconds && toSeconds ? value * fromSeconds / toSeconds : undefined;
}

/** Read the upper duration only. Compare compatible units and keep both authored endpoints. */
export function clinicalDurationRangeAfter(
  context: QuantityLexicalContext, lower: ClinicalDurationMatch,
  unitForSurface = clinicalDurationUnit, pairedConnector?: string
) {
  const { value, unit, unitSurface, end } = lower;
  if (lower.comparator || lower.range || !quantityTokenAvailable(context, end)) return undefined;
  const connector = normalizeTokenLower(context.tokens[end]);
  if (pairedConnector ? connector !== pairedConnector : !RANGE_CONNECTORS.has(connector)) return undefined;
  const upper = clinicalDurationAt(context, end + 1, false, unitForSurface);
  if (!upper || upper.comparator) return undefined;
  const maximum = elapsedDurationInUnit(upper.value, upper.unit, unit);
  if (maximum === undefined || maximum < value) return undefined;
  return { value, maximum, unit, unitSurface,
    range: { low: { value, unit }, high: { value: upper.value, unit: upper.unit } }, end: upper.end };
}

function maximumTokensAvailable(context: QuantityLexicalContext, start: number, span: number): Token[] | undefined {
  if (start + span > (context.limit ?? context.tokens.length)) return undefined;
  const tokens: Token[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const token = context.tokens[start + offset];
    if (!quantityTokenAvailable(context, start + offset)) return undefined;
    tokens.push(token);
  }
  return tokens;
}

/** A maximum head owns its leading separators and coordinated attachment. */
export function maximumCountLeadAt(
  context: QuantityLexicalContext, start: number, firstLower?: string
): { tokens: Token[]; headStart: number; comparative: boolean } | undefined {
  let headStart = start;
  while (context.tokens[headStart]) {
    const token = context.tokens[headStart], following = context.tokens[headStart + 1];
    if (!INSTRUCTION_LEADING_SEPARATORS.has(token.original) && !(following &&
        MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(following)) &&
        coordinationConnectorKind(token.original) === "conjunction")) break;
    headStart++;
  }
  const first = context.tokens[headStart];
  const lower = headStart === start && firstLower !== undefined ? firstLower
    : first && normalizeTokenLower(first);
  if (!lower || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower)) return undefined;
  for (const parts of MAXIMUM_COUNT_LEAD_SEQUENCES) {
    if (parts[0] !== lower) continue;
    const tokens = maximumTokensAvailable(context, headStart, parts.length);
    if (!tokens) continue;
    if (tokens.every((candidate, offset) => offset === 0 || normalizeTokenLower(candidate) === parts[offset])) {
      const comparative = (DOSE_COMPARATOR_PREFIXES.get(lower) ?? []).some(candidate =>
        candidate.comparator === "<=" && candidate.words.length === tokens.length &&
        candidate.words.every((word, index) => normalizeTokenLower(tokens[index]) === word));
      return { tokens, headStart, comparative };
    }
  }
  return undefined;
}

/** Maximum abbreviations share one optional trailing punctuation token. */
export function maximumCountValueIndex(
  context: QuantityLexicalContext, lead: NonNullable<ReturnType<typeof maximumCountLeadAt>>
): number {
  const index = lead.headStart + lead.tokens.length;
  return context.tokens[index]?.original === "." && quantityTokenAvailable(context, index) ? index + 1 : index;
}

export function occurrenceCapPeriodAt(
  context: QuantityLexicalContext,
  start: number
): { tokens: Token[]; period: number; periodUnit: FhirPeriodUnit; unitDenominator?: boolean } | undefined {
  const adverb = maximumTokensAvailable(context, start, 1)?.[0];
  const lower = adverb ? normalizeTokenLower(adverb) : undefined;
  // A normalized frequency adverb can retain an explicitly authored denominator.
  // Read its registered complete lexical identity before the cadence fallback.
  const authored = adverb && adverb.lower !== lower
    ? OCCURRENCE_CAP_PERIOD_PHRASES.find(definition =>
      definition.parts.length === 1 && definition.parts[0] === adverb.lower)
    : undefined;
  const authoredUnit = authored && mapIntervalUnit(authored.periodUnit);
  if (adverb && authored && authoredUnit) return {
    tokens: [adverb], period: authored.period, periodUnit: authoredUnit,
    ...(authored.unitDenominator ? { unitDenominator: true } : {})
  };
  const adverbUnit = lower !== undefined ? mapFrequencyAdverb(lower) : undefined;
  if (adverb && adverbUnit) return { tokens: [adverb], period: 1, periodUnit: adverbUnit };
  for (const definition of OCCURRENCE_CAP_PERIOD_PHRASES) {
    if (definition.parts[0] !== lower) continue;
    const tokens = maximumTokensAvailable(context, start, definition.parts.length);
    if (!tokens) continue;
    if (!tokens.every((candidate, offset) => offset === 0 || normalizeTokenLower(candidate) === definition.parts[offset])) continue;
    const periodUnit = mapIntervalUnit(definition.periodUnit);
    if (!periodUnit) continue;
    return { tokens, period: definition.period, periodUnit,
      ...(definition.unitDenominator ? { unitDenominator: true } : {}) };
  }
  return undefined;
}

type MaximumDosePeriod = (
  | { tokens: Token[]; period: number; periodUnit: FhirPeriodUnit }
  | { tokens: Token[]; daypart: true }
  | { tokens: Token[]; administration: true }
) & { unitDenominator?: boolean; numericWindow?: true; rolling?: true };

/** The existing compact maximum denominator is shared by quantity and count nouns. */
export function compactMaximumPeriodAt(
  context: QuantityLexicalContext, unitIndex: number, unitSurface: string
): { unitSurface: string; period: MaximumDosePeriod } | undefined {
  const compactUnitPeriod = unitSurface.match(/^(.+?)\/([^/]+)$/u);
  if (compactUnitPeriod && OCCURRENCE_COUNT_WORDS.has(compactUnitPeriod[2]))
    return { unitSurface: compactUnitPeriod[1], period: { tokens: [], administration: true, unitDenominator: true } };
  const compactAmount = compactUnitPeriod ? attachedNumberUnitAt(compactUnitPeriod[2]) : undefined;
  const hybridValue = compactUnitPeriod && /^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(compactUnitPeriod[2])
    ? Number(compactUnitPeriod[2]) : undefined;
  const followingUnit = hybridValue !== undefined && hybridValue > 0 && quantityTokenAvailable(context, unitIndex + 1)
    ? context.tokens[unitIndex + 1] : undefined;
  const hybridUnit = followingUnit && !context.state?.consumed.has(followingUnit.index)
    ? mapIntervalUnit(normalizeTokenLower(followingUnit)) : undefined;
  const compactPeriodSurface = compactAmount?.rawUnit ?? (hybridUnit ? normalizeTokenLower(followingUnit!) : compactUnitPeriod?.[2]);
  const compactPeriodUnit = compactPeriodSurface ? mapIntervalUnit(compactPeriodSurface) : undefined;
  const compactPeriod: MaximumDosePeriod | undefined = compactPeriodUnit
    ? DAYPART_INTERVAL_TOKENS.has(compactPeriodSurface!)
      ? { tokens: hybridUnit ? [followingUnit!] : [], daypart: true, unitDenominator: true }
      : { tokens: hybridUnit ? [followingUnit!] : [], period: compactAmount?.value ?? (hybridUnit ? hybridValue! : 1), periodUnit: compactPeriodUnit, unitDenominator: true,
          ...(compactAmount || hybridUnit ? { numericWindow: true as const } : {}) }
    : undefined;
  return compactPeriod ? { unitSurface: compactUnitPeriod![1], period: compactPeriod } : undefined;
}

export function maximumDosePeriodAt(
  context: QuantityLexicalContext,
  start: number
): MaximumDosePeriod | undefined {
  const defined = occurrenceCapPeriodAt(context, start);
  if (defined) return defined;

  const connector = context.tokens[start];
  const first = context.tokens[start + 1];
  if (!connector || !first || context.state?.consumed.has(connector.index) ||
      context.state?.consumed.has(first.index)) return undefined;
  const connectorLower = normalizeTokenLower(connector);
  const connectorFeatures = MAXIMUM_PERIOD_PREPOSITIONS.get(connectorLower);
  if (!connectorFeatures) return undefined;

  let cursor = start + 1;
  const articleLower = normalizeTokenLower(first);
  const article = DOSE_FRACTION_ARTICLES.has(articleLower) || EVENT_ARTICLE_TOKENS.has(articleLower) ||
    INSTRUCTION_NOMINAL_ARTICLES.has(articleLower);
  if (article) cursor++;
  const modifier = context.tokens[cursor];
  const rollingModifier = modifier && !context.state?.consumed.has(modifier.index) &&
    MAXIMUM_PERIOD_MODIFIERS.has(normalizeTokenLower(modifier));
  if (rollingModifier) cursor++;
  // A nominal article can also own rolling scope in a maximum-period phrase.
  const rolling = connectorFeatures.rolling || rollingModifier ||
    article && MAXIMUM_PERIOD_MODIFIERS.has(articleLower);
  const value = context.tokens[cursor];
  if (!quantityTokenAvailable(context, cursor)) return undefined;
  const lower = normalizeTokenLower(value);
  const bareUnit = mapIntervalUnit(lower);
  const unitDenominator = Boolean(connectorFeatures.unitDenominator);
  if (unitDenominator && OCCURRENCE_COUNT_WORDS.has(lower))
    return { tokens: context.tokens.slice(start, cursor + 1), administration: true, unitDenominator };
  // An article supplies the same one-unit interval as PER, A or /.
  // Explicit numeric periods use the single number/unit reader below.
  if (bareUnit && (article || unitDenominator)) {
    const tokens = context.tokens.slice(start, cursor + 1);
    return DAYPART_INTERVAL_TOKENS.has(lower)
      ? { tokens, daypart: true, unitDenominator } : { tokens, period: 1, periodUnit: bareUnit, unitDenominator, ...(rolling ? { rolling: true as const } : {}) };
  }
  const duration = clinicalDurationAt(context, cursor);
  if (!duration || duration.value <= 0 || duration.comparator) return undefined;
  const tokens = context.tokens.slice(start, duration.end);
  return DAYPART_INTERVAL_TOKENS.has(duration.unitSurface!)
    ? { tokens, daypart: true, unitDenominator }
    : { tokens, period: duration.value, periodUnit: duration.unit, unitDenominator, numericWindow: true,
        ...(rolling ? { rolling: true as const } : {}) };

}

/** Shared lexical constituent: a dose limit owns both its amount and period. */
export function maximumDosePerPeriodAt(
  context: QuantityLexicalContext, start: number, maximumHead = maximumCountLeadAt(context, start)
): {
  tokens: Token[];
  amount: number;
  unit: string;
  period: MaximumDosePeriod;
  headStart: number;
  comparative: boolean;
  rateDenominator: boolean;
} | undefined {
  if (!maximumHead) return undefined;
  const { headStart, comparative } = maximumHead;

  let cursor = maximumCountValueIndex(context, maximumHead);
  const matched = context.tokens.slice(headStart, cursor);

  const leadingPeriod = occurrenceCapPeriodAt(context, cursor);
  const periodFirst = leadingPeriod?.tokens.length === 1
    ? leadingPeriod
    : undefined;
  if (periodFirst) {
    matched.push(...periodFirst.tokens);
    cursor += periodFirst.tokens.length;
  }

  const valueToken = context.tokens[cursor];
  const initial = valueToken?.kind === LexKind.Number ? valueToken.value
    : valueToken ? FREQUENCY_NUMBER_WORDS[normalizeTokenLower(valueToken)] : undefined;
  const attached = valueToken && valueToken.kind !== LexKind.Number
    ? attachedNumberUnitAt((valueToken.canonical ?? valueToken.lower).replace(/[{};]+|\.+$/gu, "")) : undefined;
  const number = attached ? undefined : plainClinicalNumberAt(context, cursor, initial);
  const amount = attached?.value ?? number?.value;
  const unitIndex = attached ? cursor : number ? doseUnitIndexAfter(context, number.numericIndex + 1) : undefined;
  const unitToken = unitIndex === undefined ? undefined : context.tokens[unitIndex];
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0 ||
      unitIndex === undefined || !unitToken) return undefined;
  const unitSurface = attached?.rawUnit ?? normalizeTokenLower(unitToken);
  let compact = compactMaximumPeriodAt(context, unitIndex, unitSurface);
  const completeUnit = !attached && !compact ? directDoseUnitAfter(context, unitIndex,
    (index, surface) => compactMaximumPeriodAt(context, index, surface)?.unitSurface) : undefined;
  const unitEnd = completeUnit?.end ?? unitIndex + 1;
  if (completeUnit && unitEnd > unitIndex + 1) {
    // The declared complete unit owns the terminal word; the existing compact
    // period reader owns only its attached denominator.
    compact = compactMaximumPeriodAt(context, unitEnd - 1, normalizeTokenLower(context.tokens[unitEnd - 1]));
  }
  const quantityTokens = maximumTokensAvailable(context, cursor, unitEnd - cursor);
  if (!quantityTokens) return undefined;
  // Occurrence nouns keep their own count and period constituent, including
  // daypart maxima that remain complete authored instructions.
  if (OCCURRENCE_COUNT_WORDS.has(compact?.unitSurface ?? unitSurface)) return undefined;
  const unit = completeUnit?.unit ?? normalizeClinicalDoseUnit(compact?.unitSurface ?? unitSurface, context.options);
  if (!unit) return undefined;
  matched.push(...quantityTokens);
  cursor = unitEnd;

  const period: MaximumDosePeriod | undefined = periodFirst ?? compact?.period ?? maximumDosePeriodAt(context, cursor);
  if (!period) return undefined;
  // A comparative quantity followed by a bare cadence is an administered dose
  // ("at most 2 tablets daily"). A preceding medication amount makes that
  // same phrase a cumulative adjunct; a new administration head or sequence
  // stops that attachment. Explicit maxima/periods need no omitted head.
  if (comparative && !periodFirst && !period.unitDenominator && period.tokens.length <= 1 &&
      !hasPrecedingMedicationAmount(context, headStart)) return undefined;
  if (!periodFirst) matched.push(...period.tokens);
  // Explicit noncomparative numeric windows are cumulative maxima. A bare
  // unit denominator or comparative flow constraint retains rate admission.
  const rateDenominator = Boolean(!("administration" in period) && period.unitDenominator && (comparative || !period.numericWindow));
  return { tokens: matched, amount, unit, period, headStart, comparative, rateDenominator };
}

/** Numeric and locale-licensed named clocks share one end complement owner. */
export function courseEndClockAt(tokens: readonly Token[], start: number, limit = tokens.length,
  endLead = tokens[start - 1]):
  { tokens: Token[]; value?: string; event?: EventTiming; relation?: ReturnType<typeof MEAL_RELATION_BY_TOKEN.get> } | undefined {
  const first = start < limit ? tokens[start] : undefined;
  if (!first) return undefined;
  const numeric = parseClockAt(tokens, start, limit);
  if (numeric) return numeric;
  const relation = MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(first));
  if (relation && endLead && RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(endLead))) {
    const eventParts: string[] = [];
    for (let index = start + 1; index < limit && eventParts.length < MAX_EVENT_TIMING_EXPRESSION_PARTS; index++)
      eventParts.push(normalizeTokenLower(tokens[index]));
    const event = resolveEventTimingExpression(eventParts);
    const timing = event && MEAL_TIMING_BY_RELATION.get(relation)?.get(event.timing);
    if (event && timing) return { tokens: tokens.slice(start, start + 1 + event.length), event: timing, relation };
  }
  const parts: string[] = [];
  for (let index = start; index < limit && parts.length < MAX_EVENT_TIMING_EXPRESSION_PARTS; index++)
    parts.push(normalizeTokenLower(tokens[index]));
  const named = resolveEventTimingExpression(parts);
  const governor = tokens[start - 1];
  const mealRelation = governor && MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(governor));
  // A licensed event relation owns administration timing, including BEFORE
  // SLEEP. Its event is not an end-clock complement; the NEXT nominal remains
  // available to the onset construction.
  if (named && mealRelation && (MEAL_TIMING_BY_RELATION.get(mealRelation)?.has(named.timing) ||
      mealRelation === "before" && SLEEP_EVENT_ALIASES.has(normalizeTokenLower(first)))) return undefined;
  return named ? { tokens: tokens.slice(start, start + named.length), event: named.timing } : undefined;
}

function hasRelativeTimeEndGovernor(tokens: readonly Token[], start: number): boolean {
  let before = start - 1;
  let previous = tokens[before];
  if (previous && EVENT_ARTICLE_TOKENS.has(previous.canonical ?? previous.lower))
    previous = tokens[--before];
  if (previous && NEXT_DAY_PREPOSITIONS.has(previous.canonical ?? previous.lower))
    previous = tokens[--before];
  // The same complete clock complement belongs to the end construction,
  // whether it was authored numerically or as a licensed event name.
  const clockEnd = before + 1;
  for (let clockStart = Math.max(0, clockEnd - Math.max(2, 1 + MAX_EVENT_TIMING_EXPRESSION_PARTS)); clockStart < clockEnd; clockStart++) {
    const clock = courseEndClockAt(tokens, clockStart, clockEnd);
    if (clock && clockStart + clock.tokens.length === clockEnd) {
      before = clockStart - 1;
      break;
    }
  }
  const governor = tokens[before];
  return Boolean(governor && RELATIVE_TIME_END_LEADS.has(governor.canonical ?? governor.lower));
}
/** A daypart inside UNTIL + NEXT is an end complement, not a recurring event. */
export function isEndBoundDaypartAt(tokens: readonly Token[], head: number): boolean {
  const modifier = tokens[head - 1];
  return Boolean(modifier && NEXT_DAY_MODIFIERS.has(modifier.canonical ?? modifier.lower) &&
    hasRelativeTimeEndGovernor(tokens, head - 1));
}
/** Bounded NEXT + day/daypart nominal, with an optional locale article. */
export function nextDayOnsetAt(tokens: readonly Token[], start: number, limit: number):
  { headIndex: number; tokenEnd: number; explicitStart: boolean } | undefined {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  const explicitStart = NEXT_DAY_START_LEADS.has(first.canonical ?? first.lower);
  let cursor = start + (explicitStart ? 1 : 0);
  const preposition = tokens[cursor];
  if (explicitStart && preposition && NEXT_DAY_PREPOSITIONS.has(preposition.canonical ?? preposition.lower)) cursor++;
  const article = tokens[cursor];
  if (article && EVENT_ARTICLE_TOKENS.has(article.canonical ?? article.lower)) cursor++;
  const modifier = tokens[cursor];
  if (!modifier || !NEXT_DAY_MODIFIERS.has(modifier.canonical ?? modifier.lower)) return undefined;
  const headIndex = cursor + 1;
  const head = headIndex < limit ? tokens[headIndex] : undefined;
  if (!head || !NEXT_DAY_HEADS.has(head.canonical ?? head.lower)) return undefined;
  // An end governor owns this nominal, including a cover starting at NEXT
  // rather than its article. Ordinary non-NEXT tokens never inspect it.
  if (hasRelativeTimeEndGovernor(tokens, start)) return undefined;
  return { headIndex, tokenEnd: headIndex + 1, explicitStart };
}
