import { Token } from "../parser-state";
import { LexKind } from "../lexer/token-types";
import { FREQUENCY_NUMBER_WORDS, mapFrequencyAdverb } from "./timing-lexicon";
import { normalizeTokenLower, INSTRUCTION_LEADING_SEPARATORS, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, coordinationConnectorKind, MAXIMUM_COUNT_LEAD_SEQUENCES, DOSE_COMPARATOR_PREFIXES, MAXIMUM_PERIOD_PREPOSITIONS, OBSERVATION_PERIOD_LEAD, DOSE_FRACTION_ARTICLES, EVENT_ARTICLE_TOKENS, INSTRUCTION_NOMINAL_ARTICLES, OBSERVATION_PERIOD_MODIFIERS, clinicalDurationAt, INSTRUCTION_QUANTITY_UNIT_LABELS, MAXIMUM_PERIOD_MODIFIERS, OCCURRENCE_COUNT_WORDS, DAYPART_INTERVAL_TOKENS, OCCURRENCE_CAP_PERIOD_PHRASES } from "./lexical-classes";
import { type QuantityLexicalContext, quantityTokenAvailable } from "./quantity-lexicon";
import { mapIntervalUnit } from "../timing-period";
import { FhirPeriodUnit } from "../types";


export function maximumTokensAvailable(context: QuantityLexicalContext, start: number, span: number): Token[] | undefined {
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
  const marker = first?.distributivePeriod && quantityTokenAvailable(context, headStart) ? headStart + 1 : headStart;
  const token = context.tokens[marker];
  const lower = marker === start && firstLower !== undefined ? firstLower : token && normalizeTokenLower(token);
  if (!lower || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower)) return undefined;
  for (const parts of MAXIMUM_COUNT_LEAD_SEQUENCES) {
    if (parts[0] !== lower) continue;
    const tokens = maximumTokensAvailable(context, marker, parts.length);
    if (!tokens) continue;
    if (tokens.every((candidate, offset) => offset === 0 || normalizeTokenLower(candidate) === parts[offset])) {
      const comparative = (DOSE_COMPARATOR_PREFIXES.get(lower) ?? []).some(candidate =>
        candidate.comparator === "<=" && candidate.words.length === tokens.length &&
        candidate.words.every((word, index) => normalizeTokenLower(tokens[index]) === word));
      if (marker !== headStart) tokens.unshift(first);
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
  const adverbUnit = lower !== undefined ? mapFrequencyAdverb(lower) : undefined;
  if (adverb && adverbUnit) return { tokens: [adverb], period: 1, periodUnit: adverbUnit,
    ...(adverb.unitDenominator ? { unitDenominator: true } : {}) };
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

export type MaximumDosePeriod = (
  | { tokens: Token[]; period: number; periodUnit: FhirPeriodUnit }
  | { tokens: Token[]; daypart: true }
  | { tokens: Token[]; administration: true }
) & { unitDenominator?: boolean; numericWindow?: true; rolling?: true; observation?: true };


export function maximumDosePeriodAt(
  context: QuantityLexicalContext & { observation?: true },
  start: number
): MaximumDosePeriod | undefined {
  const defined = occurrenceCapPeriodAt(context, start);
  if (defined) return defined;

  const connector = context.tokens[start];
  const first = context.tokens[start + 1];
  if (!connector || !first || context.state?.consumed.has(connector.index) ||
      context.state?.consumed.has(first.index)) return undefined;
  const connectorLower = normalizeTokenLower(connector);
  // The action lexicon can give a period marker a different verbal
  // reading. Its declared preposition is licensed by this denominator.
  const connectorFeatures = MAXIMUM_PERIOD_PREPOSITIONS.get(connectorLower) ??
    MAXIMUM_PERIOD_PREPOSITIONS.get(connector.lower);
  if (!connectorFeatures && !(context.observation && OBSERVATION_PERIOD_LEAD.test(connector.lower))) return undefined;

  let cursor = start + 1;
  const articleLower = normalizeTokenLower(first);
  const article = DOSE_FRACTION_ARTICLES.has(articleLower) || EVENT_ARTICLE_TOKENS.has(articleLower) ||
    INSTRUCTION_NOMINAL_ARTICLES.has(articleLower);
  if (article) cursor++;
  // A retrospective adjunct can modify an observed count. A bare
  // course leader retains its ordinary treatment-duration reading.
  if (context.observation && !connectorFeatures?.unitDenominator) {
    for (const words of OBSERVATION_PERIOD_MODIFIERS) {
      let i = 0;
      while (i < words.length && quantityTokenAvailable(context, cursor + i) &&
          context.tokens[cursor + i].lower === words[i]) i++;
      if (i !== words.length) continue;
      const at = cursor + i;
      const duration = clinicalDurationAt(context, at);
      // A definite retrospective adjunct supplies one named period.
      // Unmarked duration phrases still require their own magnitude.
      if (!duration && article && quantityTokenAvailable(context, at)) {
        const surface = normalizeTokenLower(context.tokens[at]);
        const unit = mapIntervalUnit(surface);
        const labels = unit && INSTRUCTION_QUANTITY_UNIT_LABELS.get(unit)?.locales;
        if (unit && labels) for (const language in labels) {
          if (surface === labels[language].one)
            return { tokens: context.tokens.slice(start, at + 1), period: 1, periodUnit: unit, observation: true };
        }
      }
      if (!duration || duration.comparator || duration.value <= 0) return;
      return { tokens: context.tokens.slice(start, duration.end), period: duration.value, periodUnit: duration.unit,
        observation: true };
    }
  }
  if (!connectorFeatures) return;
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


/** Counts are exact positive integers; unlike durations and frequencies they cannot be ranges. */
export function exactCountCardinalValue(token: Token | undefined): number | undefined {
  if (!token || token.kind === LexKind.NumberRange) return undefined;
  const value = token.kind === LexKind.Number
    ? token.value
    : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)];
  return value !== undefined && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}
