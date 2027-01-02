import { LexKind } from "../lexer/token-types";
import lexicalVocabulary from "./lexical-classes.json";
import type { Token } from "../parser-state";
import type { CanonicalDoseRange, ParseOptions } from "../types";
import { getDoseUnitTerminologyEntry, normalizeUnit } from "../unit-lexicon";
import { getStandardDoseUnitCoding } from "../maps";
import { isMedicationAdministrationMethod } from "./method-lexicon";
import type { HpsgSign, HpsgDimensionalQuantityTerm } from "./signature";
import {
  quantityTokenAvailable, normalizeTokenLower, attachedNumberUnitAt, doseComparatorNumberAt, doseRangeNumberAt,
  additiveDoseNumberAt, fractionalDoseNumberAt, millionDoseNumberAt, compactMillionDoseNumber,
  DOSE_NUMBER_WORDS, DOSE_FRACTION_WORDS, DOSE_UNIT_CONNECTORS, type COMPOUND_DOSE_UNITS,
  DOSE_DIVISION_HEADS, DOSE_DIVISION_CONNECTORS, DOSE_DIVISION_MODIFIERS,
  DOSE_DIVISION_PARTICIPLES, DOSE_DIVISION_NOUNS, FREQUENCY_ALTERNATIVE_CONNECTORS, FREQUENCY_NUMBER_WORDS_DATA,
  ACTION_SEQUENCE_MARKERS, HARD_SEGMENT_BOUNDARY_TOKENS, coordinationConnectorKind, RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS
} from "./lexical-classes";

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

/** "Into 2 equal doses": the connector, cardinality and dose noun of one division complement. */
export function doseDivisionAt(context: QuantityLexicalContext, start: number) {
  if (!context.tokens[start]) return undefined;
  const first = normalizeTokenLower(context.tokens[start]);
  let cursor = start;
  if (DOSE_DIVISION_HEADS.has(first)) {
    cursor += 1;
    const connector = context.tokens[cursor];
    if (!connector || !DOSE_DIVISION_CONNECTORS.has(normalizeTokenLower(connector))) return undefined;
  } else if (!DOSE_DIVISION_CONNECTORS.has(first)) return undefined;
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
  if (!doses || !quantityTokenAvailable(context, cursor) || !DOSE_DIVISION_NOUNS.has(normalizeTokenLower(doses))) return undefined;
  return { cursor, doses, count, ranged, alternative };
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

/** The optional article or partitive belongs to the following medication unit. */
export function doseUnitIndexAfter(context: QuantityLexicalContext, start: number): number | undefined {
  let cursor = start;
  while (quantityTokenAvailable(context, cursor) &&
      DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
  return quantityTokenAvailable(context, cursor) ? cursor : undefined;
}

/** A partitive or article may precede the attributive strength that
 * describes a counted presentation; the count still ends at that strength. */
export function attributiveStrengthAfter(context: QuantityLexicalContext, numberEnd: number): number {
  const past = doseUnitIndexAfter(context, numberEnd);
  return past !== undefined && context.tokens[past].productStrength === "attributive" ? past : numberEnd;
}

const compoundDoseUnitsByHead = new Map<string, typeof COMPOUND_DOSE_UNITS>();
// Build this data index without depending on the grammar module's initialization.
for (const definition of lexicalVocabulary.compoundDoseUnits) {
  const definitions = compoundDoseUnitsByHead.get(definition.head) ?? [];
  definitions.push(definition);
  compoundDoseUnitsByHead.set(definition.head, definitions);
}

/** Reuse the declared head index before entering context-dependent compound matching. */
export function hasCompoundDoseUnitHead(lower: string): boolean {
  return compoundDoseUnitsByHead.has(lower);
}

/** Explicit compound medication units share one declared lexical span. Context-
 * licensed bare units remain the responsibility of their admitting construction.
 * A selecting construction may expose the final word before its attached complement. */
export function compoundDoseUnitAt(
  context: QuantityLexicalContext, start: number,
  terminalUnit?: (index: number, surface: string) => string | undefined
): { unit: string; end: number } | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const definitions = compoundDoseUnitsByHead.get(normalizeTokenLower(context.tokens[start]));
  if (!definitions) return undefined;
  for (const definition of definitions) {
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
      if (definition.tails.indexOf(terminalUnit?.(next, surface) ?? surface) !== -1)
        return { unit: definition.unit, end: next + 1 };
    }
  }
  return undefined;
}

export function clinicalMassTerm(value: number, raw: string): HpsgDimensionalQuantityTerm | undefined {
  const normalized = raw.toLowerCase().replace(/[μµ]/gu, "u");
  const lexical = normalizeUnit(normalized) ?? raw;
  const semantics = getDoseUnitTerminologyEntry(lexical);
  const coding = getStandardDoseUnitCoding(semantics?.unit ?? lexical);
  if (coding?.system !== "http://unitsofmeasure.org") return undefined;
  if (semantics?.kind === "biologic_unit") {
    return { value, unit: coding.code, dimension: "biologic-activity" };
  }
  // The dimensional clinical-amount construction licenses these mass
  // numerators (not arbitrary patient-weight or volume terms).
  if (coding.code === "ug" || coding.code === "mg" || coding.code === "g") {
    return { value, unit: coding.code, dimension: "mass" };
  }
  return undefined;
}

/** The same patient-mass denominator qualifies administered amounts and
 * quantity ceilings. Cadence remains owned by the selecting construction. */
export function normalizeClinicalDoseUnit(raw: string, options?: ParseOptions): string | undefined {
  if (raw.indexOf("/") >= 0) {
    const parts = raw.toLowerCase().replace(/[μµ]/gu, "u").split("/");
    if (parts.length === 2 && parts[1] === "kg") {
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
  if (cursor === undefined) return undefined;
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
): { end: number; unit?: string; range?: CanonicalDoseRange; rangeConnectorIndex?: number; strengthQualified?: true } | undefined {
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
    // Admit the full presentation as an amount boundary. Leave projection
    // of both count and strength to the strength-qualified dose rule, even
    // for a range, so a plain range sign cannot discard the strength.
    const presentation = attributiveStrengthAfter(context, numericIndex + 1);
    if (!pairedConnector && context.tokens[presentation]?.productStrength === "attributive" &&
        quantityTokenAvailable(context, presentation)) {
      const unit = directDoseUnitAfter(context, presentation + 1);
      return unit && range ? { ...unit, range: range.range, strengthQualified: true } : unit;
    }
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

export function hasPrecedingMedicationAmount(context: QuantityLexicalContext, before: number): boolean {
  for (let index = before - 1; index >= 0; index--) {
    const lower = normalizeTokenLower(context.tokens[index]);
    if (ACTION_SEQUENCE_MARKERS.has(lower) || HARD_SEGMENT_BOUNDARY_TOKENS.has(lower) ||
        coordinationConnectorKind(lower) === "disjunction" ||
        isMedicationAdministrationMethod(lower, context.options)) return false;
    // A quantity extending through this position still owns the word; it
    // cannot license a new constituent inside its own qualifier or nominal.
    const amount = medicationAmountAt(context, index);
    if (amount) return amount.end <= before;
  }
  return false;
}

