import { LexKind, type LexToken } from "../lexer/token-types";
import lexicalVocabulary from "./lexical-classes.json";
import { getRouteMeaning } from "../lexer/meaning";
import { productRouteHint } from "./rules/product-route";
import { SHORT_DECIMAL } from "../unicode-patterns";
import type { Token } from "../parser-state";
import { resolveActionRelationSurface } from "../relation-terminology";
import { AdviceRelation, type CanonicalDoseRange, type ParseOptions, type RouteCode, type TextRange } from "../types";
import { normalizeUnit } from "../unit-lexicon";
import { isMedicationAdministrationMethod, resolveMedicationAdministrationMethod } from "./method-lexicon";
import type { HpsgSign, HpsgDimensionalQuantityTerm } from "./signature";
import type { HpsgConditionInput } from "./condition-input";
import { SourceCursor, type SourceToken } from "./source-history";
import {
  isPerDoseMarker, parseClockToken, parseClockAt, clockRangeAt, clockOperandStartBefore, CLOCK_LEAD_TOKENS, MERIDIEM_TOKENS,
  DURATION_LEAD_TOKENS, PRN_STANDALONE_REASON_LEADS,
  quantityTokenAvailable, declaredDoseUnitAt, normalizeTokenLower, attachedNumberUnitAt, doseComparatorNumberAt, doseRangeNumberAt,
  additiveDoseNumberAt, fractionalDoseNumberAt, millionDoseNumberAt, compactMillionDoseNumber,
  DOSE_NUMBER_WORDS, DOSE_FRACTION_WORDS, DOSE_FRACTION_DENOMINATOR_WORDS,
  DOSE_DIVISION_LEADS, DOSE_DIVISION_MODIFIERS, DOSE_DIVISION_PARTICIPLES, FREQUENCY_ALTERNATIVE_CONNECTORS, FREQUENCY_NUMBER_WORDS_DATA,
  DOSE_PARTITIVE_CONNECTORS, DOSE_UNIT_CONNECTORS, COMPOUND_DOSE_UNITS,
  EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA,
  ACTION_SEQUENCE_MARKERS, HARD_SEGMENT_BOUNDARY_TOKENS, coordinationConnectorKind, RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS
} from "./lexical-classes";

const DOTTED_DOSE_UNIT_ABBREVIATIONS: Readonly<Record<string, string>> =
  lexicalVocabulary.dottedDoseUnitAbbreviations;

/** Lexical unit punctuation only; the calling constituent licenses continuation. */
export function dottedDoseUnitAt(tokens: readonly LexToken[], index: number): string | undefined {
  const token = tokens[index], dot = tokens[index + 1], quantity = tokens[index - 1];
  if (!token || dot?.lower !== "." || token.sourceEnd !== dot.sourceStart || !quantity) return undefined;
  const canonical = DOTTED_DOSE_UNIT_ABBREVIATIONS[token.dottedCanonical ?? token.lower];
  if (!canonical) return undefined;
  if (quantity.kind === LexKind.Number || quantity.kind === LexKind.NumberRange) return canonical;
  const qualified = doseComparatorNumberAt(tokens, index - 1, index, quantity.canonical ?? quantity.lower);
  return qualified?.numericIndex === index - 1 && !qualified.rawUnit ? canonical : undefined;
}

/** A numeric daughter can include the final punctuation of a registered
 * unit even when its governing argument ends at the unit itself. */
export function selectedUnitPeriod(
  sign: Pick<HpsgConditionInput, "tokens">, unit: string | undefined, end: number, doseEnd: number
): boolean {
  if (!unit || doseEnd !== end + 1) return false;
  const tokens = sign.tokens;
  if (Array.isArray(tokens)) {
    for (let i = 1; i < tokens.length; i++) {
      if (tokens[i].sourceEnd === doseEnd && tokens[i - 1].sourceEnd === end)
        return dottedDoseUnitAt(tokens, i - 1) === unit;
    }
    return false;
  }
  const source = new SourceCursor(tokens);
  let quantity: SourceToken | undefined, previous = source.next();
  for (let token = source.next(); token !== undefined; token = source.next()) {
    if (token.sourceEnd === doseEnd && previous?.sourceEnd === end)
      return !!quantity && dottedDoseUnitAt([quantity, previous, token], 1) === unit;
    quantity = previous;
    previous = token;
  }
  return false;
}

/** Complete amount morphology is available before grammar construction. The
 * optional admitted signs preserve the richer HPSG lookahead's ownership. */
export interface QuantityLexicalContext {
  tokens: readonly Token[];
  options?: ParseOptions;
  limit?: number;
  state?: { consumed: ReadonlySet<number> };
  clinicalCache?: { quantityLookahead?: ReadonlyMap<number, readonly HpsgSign[]> };
}

export { quantityTokenAvailable } from "./lexical-classes";

/** The registered division argument owns its complete authored extent. */
export function dividedDoseCountAt(context: QuantityLexicalContext, start: number) {
  if (!quantityTokenAvailable(context, start)) return;
  const first = normalizeTokenLower(context.tokens[start]);
  const frame = DOSE_DIVISION_LEADS.get(first);
  if (!frame) return;
  let cursor = start;
  if (frame.connectors) {
    cursor += 1;
    const connector = context.tokens[cursor];
    if (!connector || !frame.connectors.has(normalizeTokenLower(connector))) return undefined;
  }
  cursor += 1;
  const ranged = doseRangeNumberAt(context.tokens, cursor, context.limit ?? context.tokens.length, false,
    token => FREQUENCY_NUMBER_WORDS_DATA[normalizeTokenLower(token)]);
  const countToken = context.tokens[cursor];
  if (!countToken || !quantityTokenAvailable(context, cursor)) return undefined;
  const count = ranged?.range.low ?? (countToken.kind === LexKind.Number
    ? countToken.value : FREQUENCY_NUMBER_WORDS_DATA[normalizeTokenLower(countToken)]);
  if (count === undefined || !Number.isInteger(count) || count <= 0 ||
      ranged && (!Number.isInteger(ranged.range.high) || ranged.range.high <= 0)) return undefined;
  cursor = (ranged?.numericIndex ?? cursor) + 1;
  const connector = context.tokens[cursor];
  const alternative = !ranged && connector && FREQUENCY_ALTERNATIVE_CONNECTORS.has(normalizeTokenLower(connector));
  if (alternative) {
    const upper = context.tokens[cursor + 1];
    const upperCount = upper?.kind === LexKind.Number ? upper.value : upper && FREQUENCY_NUMBER_WORDS_DATA[normalizeTokenLower(upper)];
    if (!quantityTokenAvailable(context, cursor + 1) || upperCount === undefined || !Number.isInteger(upperCount) || upperCount <= 0) return undefined;
    cursor += 2;
  }
  if (context.tokens[cursor] && DOSE_DIVISION_MODIFIERS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  if (context.tokens[cursor] && DOSE_DIVISION_PARTICIPLES.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  const doses = context.tokens[cursor];
  if (!doses || !frame.nouns.has(normalizeTokenLower(doses))) return undefined;
  for (let at = start; at <= cursor; at++) if (!quantityTokenAvailable(context, at)) return undefined;
  return { end: cursor + 1, count, unresolved: !!(ranged || alternative), requiresLocalAmount: frame.requiresLocalAmount };
}

export function doseNumberValue(token: Token | undefined): number | undefined {
  if (!token) return undefined;
  return token.kind === LexKind.Number && token.value !== undefined
    ? token.value
    : DOSE_NUMBER_WORDS.get(normalizeTokenLower(token));
}

/** One plain numeric daughter shared by active amounts, carrier volumes and limits. */
export function plainClinicalNumberAt(context: QuantityLexicalContext, start: number, initial?: number) {
  const token = context.tokens[start];
  if (!token || !quantityTokenAvailable(context, start)) return undefined;
  const limit = context.limit ?? context.tokens.length;
  const value = initial ?? doseNumberValue(token) ?? DOSE_FRACTION_WORDS.get(normalizeTokenLower(token));
  if (value === undefined) return undefined;
  const mixed = additiveDoseNumberAt(context.tokens, start, limit, value);
  const fraction = mixed ? undefined : fractionalDoseNumberAt(context.tokens, start, limit, value);
  const complete = mixed ?? fraction ?? millionDoseNumberAt(context.tokens, start, limit, value);
  const numericIndex = complete?.numericIndex ?? start;
  for (let index = start + 1; index <= numericIndex; index++)
    if (!quantityTokenAvailable(context, index)) return undefined;
  return { value: complete?.value ?? value, numericIndex, mixed: Boolean(mixed), fractional: Boolean(mixed || fraction) };
}

// The original token vector is stable for a lexical pass. Suffix endpoints
// depend only on its lexical connector membership, not the current parse
// limit or consumed-token state. Index the vector at most once, on demand.
const doseConnectorEnds=new WeakMap<readonly LexToken[],Uint32Array>();
function afterDoseConnectors(context:QuantityLexicalContext,start:number):number {
  const tokens=context.tokens;
  if(!tokens[start] || !DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(tokens[start])))return start;
  let ends=doseConnectorEnds.get(tokens);
  if(!ends){
    ends=new Uint32Array(tokens.length+1);
    ends[tokens.length]=tokens.length;
    for(let i=tokens.length-1;i>=0;i--)
      ends[i]=DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(tokens[i]))?ends[i+1]:i;
    doseConnectorEnds.set(tokens,ends);
  }
  return ends[start];
}

/** The optional article or partitive belongs to the following medication unit. */
export function doseUnitIndexAfter(context: QuantityLexicalContext, start: number): number | undefined {
  let cursor = start;
  // A singular determiner under a partitive realizes the unit of the
  // selected proper fraction. A second measured number is not an article.
  if (quantityTokenAvailable(context, start) && DOSE_PARTITIVE_CONNECTORS.has(normalizeTokenLower(context.tokens[start])) &&
      quantityTokenAvailable(context, start + 1) && doseNumberValue(context.tokens[start + 1]) === 1 &&
      quantityTokenAvailable(context, start - 1)) {
    const denominator = DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[start - 1]));
    const numeral = denominator && quantityTokenAvailable(context, start - 2) &&
      doseNumberValue(context.tokens[start - 2]) !== undefined ? start - 2 : start - 1;
    const fraction = plainClinicalNumberAt(context, numeral);
    if (fraction && fraction.numericIndex === start - 1 && fraction.value > 0 && fraction.value < 1) cursor += 2;
  }
  const end=afterDoseConnectors(context,cursor);
  if(!quantityTokenAvailable(context,end))return undefined;
  // Legacy callers may exclude tokens in the run. Never jump over such a
  // token. The original lexical provider has no consumed state.
  if(context.state?.consumed.size)for(let i=cursor;i<end;i++)
    if(context.state.consumed.has(context.tokens[i].index))return undefined;
  return end;
}

/** Source coverage of a bound Amount and its adjacent lexical introducer.
 * The numeric argument itself keeps its original range. */
export function introducedAmountRange(sign: HpsgSign, amount: TextRange): TextRange {
  for (let i = 1; i < sign.tokens.length; i++) {
    const token = sign.tokens[i];
    if (token.sourceStart > amount.start) break;
    if (token.sourceStart !== amount.start) continue;
    const previous = sign.tokens[i - 1];
    if (previous.index + 1 === token.index && isPerDoseMarker(normalizeTokenLower(previous)) &&
        sign.consumedTokenIndices.indexOf(previous.index) >= 0)
      return { start: previous.sourceStart, end: amount.end };
    break;
  }
  return amount;
}

type OriginalUnitReading = {unit:string;end:number;formRoute?:RouteCode};
const compoundDoseUnitsByHead = new Map<string, typeof COMPOUND_DOSE_UNITS>();
for (const definition of COMPOUND_DOSE_UNITS) {
  const definitions = compoundDoseUnitsByHead.get(definition.head) ?? [];
  definitions.push(definition);
  compoundDoseUnitsByHead.set(definition.head, definitions);
}

/** Bare contextual readings and explicit compounds draw from the same
 * head inventory in declaration order. */
export function compoundDoseUnitsForHead(head: string) {
  return compoundDoseUnitsByHead.get(head);
}

/** Explicit compound medication units share one declared lexical span. Context-
 * licensed bare units remain the responsibility of their admitting construction.
 * A selecting construction may expose the final word before its attached complement. */
export function compoundDoseUnitAt(
  context: QuantityLexicalContext, start: number,
  terminalUnit?: (index: number, surface: string) => string | undefined
): OriginalUnitReading | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  if (context.options?.unitMap) {
    const declared = declaredDoseUnitAt(context, start, false);
    if (declared) return declared;
  }
  const definitions = compoundDoseUnitsForHead(normalizeTokenLower(context.tokens[start]));
  if (!definitions) return undefined;
  for (const definition of definitions) {
    // A unit homograph can close a method's numeric argument. Its verb
    // remains available with its own Object, Site or Duration.
    const form = definition.numberedForm;
    if (form) {
      const { tokens, options } = context;
      const word = tokens[start], number = tokens[start - 1];
      if (word.lower !== form.surface || !number ||
          number.kind !== LexKind.Number && number.kind !== LexKind.NumberRange) continue;
      const previous = tokens[start - 2];
      const governor = previous && normalizeTokenLower(previous) === "per-dose" ? tokens[start - 3] : previous;
      const method = governor && resolveMedicationAdministrationMethod(normalizeTokenLower(governor), options);
      if (!method?.definesDose || !method.acceptsAmount || form.methods.indexOf(method.code) < 0) continue;
      const following = tokens[start + 1];
      if (following && following.kind !== LexKind.Punctuation && !following.unitDenominator &&
          !EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(following)) &&
          !FREQUENCY_ADVERB_UNITS_DATA.has(normalizeTokenLower(following)) &&
          !ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(following))) continue;
      const override = options?.unitMap && (normalizeUnit(normalizeTokenLower(word), options) ||
        normalizeUnit(word.lower, options));
      return { unit: override || definition.unit, end: start + 1 };
    }
    for (const sequence of definition.tailSequences ?? []) {
      let end = start + 1;
      for (const word of sequence) {
        if (!quantityTokenAvailable(context, end)) break;
        const surface = normalizeTokenLower(context.tokens[end]);
        const selected = end === start + sequence.length ? terminalUnit?.(end, surface) ?? surface : surface;
        if (selected !== word) break;
        end++;
      }
      if (end === start + 1 + sequence.length) return { unit: definition.unit, end };
    }
    const next = start + 1;
    if (quantityTokenAvailable(context, next)) {
      const surface = normalizeTokenLower(context.tokens[next]);
      if (definition.tails.indexOf(terminalUnit?.(next, surface) ?? surface) !== -1) {
        const key=definition.head+" "+surface;
        if(context.options?.unitMap?.[key])return {unit:normalizeUnit(key,context.options)??definition.unit,end:next+1};
        // A selected compound retains its registered dosage-form route. The
        // same bare counting unit is not evidence of this qualified form.
        const qualifier=context.options?.routeMap?.[definition.head]??getRouteMeaning(context.tokens[start])?.code;
        const formRoute=qualifier&&productRouteHint(definition.head+" "+definition.unit)===qualifier?qualifier:undefined;
        return {unit:definition.unit,end:next+1,formRoute};
      }
    }
  }
  return undefined;
}

export function clinicalMassTerm(value: number, raw: string): HpsgDimensionalQuantityTerm | undefined {
  const normalized = raw.toLowerCase().replace(/[μµ]/gu, "u");
  if (normalized === "mcg" || normalized === "ug") {
    return { value, unit: "ug", dimension: "mass" };
  }
  if (normalized === "mg" || normalized === "g") {
    return { value, unit: normalized, dimension: "mass" };
  }
  if (/^(?:u|iu|\[iu\]|unit|units)$/u.test(normalized)) {
    return { value, unit: "[iU]", dimension: "biologic-activity" };
  }
  return undefined;
}

/** The same patient-mass denominator qualifies administered amounts and
 * quantity ceilings. Cadence remains owned by the selecting construction. */
export function normalizeClinicalDoseUnit(raw: string, options?: ParseOptions): string | undefined {
  if (raw.indexOf("/") >= 0) {
    const parts = raw.toLowerCase().replace(/[μµ]/gu, "u").split("/");
    if (parts[1] === "kg" && (parts.length === 2 || parts.length === 3 && parts[2] === "dose")) {
      const numerator = clinicalMassTerm(1, parts[0]);
      if (numerator) return numerator.unit + "/kg";
    }
  }
  return normalizeUnit(raw, options);
}

export function directDoseUnitAfter(
  context: QuantityLexicalContext, start: number,
  terminalUnit?: (index: number, surface: string) => string | undefined
): { unit: string; end: number } | undefined {
  const cursor = doseUnitIndexAfter(context, start);
  return cursor===undefined?undefined:directDoseUnitAt(context,cursor,terminalUnit);
}

/** A genuine Unit noun begins here, not at a preceding article/partitive. */
export function directDoseUnitAt(context:QuantityLexicalContext,cursor:number,
 terminalUnit?:(index:number,surface:string)=>string|undefined):OriginalUnitReading|undefined{
  if(!quantityTokenAvailable(context,cursor))return;
  const compound = compoundDoseUnitAt(context, cursor, terminalUnit);
  if (compound) return compound;
  const lower = normalizeTokenLower(context.tokens[cursor]);
  const unit = normalizeClinicalDoseUnit(terminalUnit?.(cursor, lower) ?? lower, context.options);
  if (unit && quantityTokenAvailable(context, cursor + 1) && quantityTokenAvailable(context, cursor + 2) &&
      (context.tokens[cursor + 1].original === "/" || normalizeTokenLower(context.tokens[cursor + 1]) === "per")) {
    const denominator = normalizeTokenLower(context.tokens[cursor + 2]);
    const selected = terminalUnit?.(cursor + 2, denominator) ?? denominator;
    const numerator = selected === "kg" ? clinicalMassTerm(1, unit) : undefined;
    if (numerator) return { unit: numerator.unit + "/kg", end: cursor + 3 };
  }
  return unit ? { unit, end: cursor + 1 } : undefined;
}

/** A complete medication amount owns its numeric daughters, connectors and unit.
 * Consumers use the same bounded end before considering another constituent. */
export function medicationAmountAt(
  context: QuantityLexicalContext, index: number
): { end: number; unit?: string; range?: CanonicalDoseRange; rangeConnectorIndex?: number } | undefined {
  const token = context.tokens[index];
  if (!token || !quantityTokenAvailable(context, index)) return undefined;
  // Reuse an admitted dimensional daughter before ordinary amount morphology.
  const quantities = context.clinicalCache?.quantityLookahead?.get(index);
  if (quantities) for (const sign of quantities)
    if (sign.synsem.head.dose?.clinicalQuantity?.representation === "dose") return { end: sign.span.end };
  const limit = context.limit ?? context.tokens.length;
  const range = doseRangeNumberAt(context.tokens, index, limit);
  const pairedConnector = range ? undefined : RANGE_HEAD_CONNECTORS.get(normalizeTokenLower(token));
  const number = range ? undefined : plainClinicalNumberAt(context, pairedConnector ? index + 1 : index);
  if (range || number) {
    const numericIndex = range?.numericIndex ?? number!.numericIndex;
    for (let cursor = index + 1; cursor <= numericIndex; cursor++)
      if (!quantityTokenAvailable(context, cursor)) return undefined;
    const unit = directDoseUnitAfter(context, numericIndex + 1);
    if (!unit) return undefined;
    if (range) return { end: unit.end, unit: unit.unit, range: range.range };
    // Both unit-bearing daughters belong to one range NP. Only matching
    // registered units license its shared unit; unequal authored units remain
    // source-backed instead of being converted or silently rewritten.
    const connector = context.tokens[unit.end];
    if (connector && quantityTokenAvailable(context, unit.end) && (pairedConnector
        ? normalizeTokenLower(connector) === pairedConnector
        : RANGE_CONNECTORS.has(normalizeTokenLower(connector)))) {
      const high = plainClinicalNumberAt(context, unit.end + 1);
      const highUnit = high && directDoseUnitAfter(context, high.numericIndex + 1);
      if (high && highUnit && highUnit.unit === unit.unit && high.value >= number!.value) {
        return { end: highUnit.end, unit: unit.unit, range: { low: number!.value, high: high.value },
          rangeConnectorIndex: unit.end };
      }
    }
    return pairedConnector ? undefined : unit;
  }
  if (token.kind !== LexKind.Word) return undefined;
  const lower = normalizeTokenLower(token);
  if (compactMillionDoseNumber(lower) !== undefined) return directDoseUnitAfter(context, index + 1);
  const qualified = doseComparatorNumberAt(context.tokens, index, limit, lower);
  const attached = qualified ? undefined : attachedNumberUnitAt(lower);
  const rawUnit = qualified?.rawUnit ?? attached?.rawUnit;
  if (rawUnit) return normalizeClinicalDoseUnit(rawUnit, context.options)
    ? { end: (qualified?.numericIndex ?? index) + 1 } : undefined;
  return qualified ? directDoseUnitAfter(context, qualified.numericIndex + 1) : undefined;
}

const unconsumedClockTokens = new Set<number>();

/** A range marker after a measured Clock can instead lead the next Amount.
 * A conjunction can follow the original exact unresolved point. In either
 * case the right measure must have its own governed Clock, not an interval
 * endpoint. Return the first Time's start so it closes before the marker. */
export function clockSeparatedMeasuredTimeStart(
  context: QuantityLexicalContext, marker: number, firstAmountEnd?: number, unresolvedLeft?: TextRange
): number | undefined {
  const { tokens, limit = tokens.length } = context;
  if (marker + 3 >= limit || !quantityTokenAvailable(context, marker)) return;
  const connector = normalizeTokenLower(tokens[marker]);
  const unresolved = unresolvedLeft?.end === marker && unresolvedLeft.start === firstAmountEnd;
  if (!RANGE_CONNECTORS.has(connector) &&
      !(unresolved && coordinationConnectorKind(connector) === "conjunction")) return;
  const right = marker + 1;
  const measure = medicationAmountAt(context, right);
  const scalar = measure ? undefined : plainClinicalNumberAt(context, right);
  const clockLead = measure?.unit ? measure.end : scalar && scalar.numericIndex + 1;
  if (clockLead === undefined || clockLead + 1 >= limit || !quantityTokenAvailable(context, clockLead) ||
      !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[clockLead])) ||
      !parseClockAt(tokens, clockLead + 1, limit, context.state?.consumed)) return;
  if (unresolved) return firstAmountEnd;
  const clockStart = clockOperandStartBefore(tokens, marker, context.state?.consumed ?? unconsumedClockTokens);
  if (clockStart === undefined) return;
  let timeStart = clockStart;
  if (clockStart > 0 && quantityTokenAvailable(context, clockStart - 1)) {
    const lead = normalizeTokenLower(tokens[clockStart - 1]);
    const relative = resolveActionRelationSurface(lead);
    if (CLOCK_LEAD_TOKENS.has(lead) || relative === AdviceRelation.Before || relative === AdviceRelation.After)
      timeStart--;
  }
  return (firstAmountEnd ?? precedingMedicationAmountEnd(context, timeStart)) === timeStart ? timeStart : undefined;
}

/** A bare second hour closes an incomplete interval. Keep a measured
 * quantity or an independently timed operand available to its own head. */
function unresolvedHourEnd(
  context: QuantityLexicalContext, right: number, doseNominal: boolean, boundedByFrame = false
): boolean {
  const { tokens } = context, number = tokens[right], next = tokens[right + 1];
  if (number.kind !== LexKind.Number || !SHORT_DECIMAL.test(normalizeTokenLower(number)) ||
      parseClockAt(tokens, right)) return false;
  const unit = directDoseUnitAfter(context, right + 1);
  // Only a determiner selecting the actual medication-dose noun can
  // read its modifier as a Clock. The quantity reading remains independent.
  if (unit) return doseNominal && unit.unit === "dose" && unit.end === right + 2 &&
    !context.options?.unitMap?.[normalizeTokenLower(next)];
  if (!next || next.kind === LexKind.Separator || next.kind === LexKind.Punctuation) return true;
  const after = normalizeTokenLower(next);
  if (FREQUENCY_ADVERB_UNITS_DATA.has(after)) {
    const timing = tokens[right + 2];
    return !timing || !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(timing));
  }
  return ACTION_SEQUENCE_MARKERS.has(after) || DURATION_LEAD_TOKENS.has(after) ||
    lexicalVocabulary.nextDayPrepositions.indexOf(after) >= 0 ||
    boundedByFrame && PRN_STANDALONE_REASON_LEADS.has(after);
}

/** Retain both authored numeric operands without copying one meridiem.
 * An independently declared dose unit still owns its range. */
export function incompleteClockRangeAt(
  context: QuantityLexicalContext, start: number, doseNominal = false
): number | undefined {
  const { tokens, limit = tokens.length } = context;
  if (start < 0 || start + 2 >= limit) return;
  const word = normalizeTokenLower(tokens[start]);
  const frame = tokens[start].kind !== LexKind.Number &&
    lexicalVocabulary.clockWindowFrames.some(([head]) => head === word);
  // BEFORE or AFTER with an interval has two Clock operands, but no
  // selected reference point. Keep the whole qualifier unresolved.
  const first = tokens[start + 1];
  const relation = !frame && (first.kind === LexKind.Number || first.kind === LexKind.TimeLike) &&
    resolveActionRelationSurface(word);
  const relative = relation === AdviceRelation.Before || relation === AdviceRelation.After;
  const left = start + (relative || frame || CLOCK_LEAD_TOKENS.has(word) ? 1 : 0);
  if (left + 2 >= limit || tokens[left].kind !== LexKind.Number && tokens[left].kind !== LexKind.TimeLike) return;
  if (relative) {
    const interval = clockRangeAt(tokens, left, limit, context.state?.consumed);
    if (interval) {
      const right = left + interval.left.tokens.length + 1;
      if (tokens[left].kind === LexKind.Number && directDoseUnitAfter(context, left + 1) ||
          tokens[right].kind === LexKind.Number && directDoseUnitAfter(context, right + 1)) return;
      for (let i = start; i < interval.end; i++) if (!quantityTokenAvailable(context, i)) return;
      return interval.end;
    }
  }
  const marker = normalizeTokenLower(tokens[left + 1]);
  // A dotted numeric operand before the link still has unresolved
  // meridiem when the terminal marker belongs only to the second clock.
  const clock = tokens[left].kind === LexKind.TimeLike || MERIDIEM_TOKENS.has(marker)
    ? parseClockAt(tokens, left, limit) : undefined;
  const seam = left + (clock?.tokens.length ?? 1);
  if (seam + 1 >= limit) return;
  const join = normalizeTokenLower(tokens[seam]);
  if (frame || !RANGE_CONNECTORS.has(join)) {
    if (!left || !lexicalVocabulary.clockWindowFrames.some(([head, link]) =>
        head === normalizeTokenLower(tokens[left - 1]) &&
        (link === join || RANGE_CONNECTORS.has(join)))) return;
  }
  let end = seam + 2;
  if (clock) {
    if (!unresolvedHourEnd(context, seam + 1, doseNominal)) return;
  } else if (frame && SHORT_DECIMAL.test(normalizeTokenLower(tokens[left])) &&
      unresolvedHourEnd(context, seam + 1, false, true) && hasPrecedingMedicationAmount(context, start)) {
    // A closed amount followed by a framed pair of bare endpoints has an
    // unresolved restriction. Neither endpoint supplies a new dose. The
    // terminal nominal check above leaves actual measured ranges independent.
  } else {
    const suffix = tokens[end];
    if (end >= limit || !MERIDIEM_TOKENS.has(normalizeTokenLower(suffix)) ||
        parseClockToken(tokens[left + 2], suffix)?.tokens.length !== 2 ||
        parseClockToken(tokens[left], suffix)?.tokens.length !== 2 ||
        directDoseUnitAfter(context, end)) return;
    end++;
  }
  for (let i = start; i < end; i++) if (!quantityTokenAvailable(context, i)) return;
  return end;
}

export function hasPrecedingMedicationAmount(context: QuantityLexicalContext, before: number): boolean {
  return precedingMedicationAmountEnd(context, before) !== undefined;
}

export function precedingMedicationAmountEnd(context: QuantityLexicalContext, before: number): number | undefined {
  return precedingAmountBoundary(context, before, "end");
}

/** A following modifier requires an immediately adjacent amount, rather
 * than the looser preceding-amount evidence used by free instructions. */
export function adjacentMedicationAmountStart(context: QuantityLexicalContext, before: number): number | undefined {
  return precedingAmountBoundary(context, before, "adjacent-start");
}

function precedingAmountBoundary(
  context: QuantityLexicalContext, before: number, boundary: "end" | "adjacent-start"
): number | undefined {
  for (let index = before - 1; index >= 0; index--) {
    const lower = normalizeTokenLower(context.tokens[index]);
    if (ACTION_SEQUENCE_MARKERS.has(lower) || HARD_SEGMENT_BOUNDARY_TOKENS.has(lower) ||
        coordinationConnectorKind(lower) === "disjunction" ||
        isMedicationAdministrationMethod(lower, context.options)) return undefined;
    // A quantity extending through this position still owns the word; it
    // cannot license a new constituent inside its own qualifier or nominal.
    const amount = medicationAmountAt(context, index);
    if (amount) {
      if (boundary === "adjacent-start") return amount.end === before ? index : undefined;
      return amount.end <= before ? amount.end : undefined;
    }
  }
  return undefined;
}

