import { THAI_LEXEME_ALIASES, DECLARATIVE_THAI_CANONICAL } from "./th-lexical-tables";
import { getRelationLocalePhrases, resolveActionRelationSurface } from "../../relation-terminology";
import type { ParseOptions } from "../../types";
import { normalizeUnit } from "../../unit-lexicon";
import { SHORT_DECIMAL } from "../../unicode-patterns";
import { ACTION_COORDINATION_CONNECTORS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA,
  CLOCK_LEAD_TOKENS, EVENT_PREPOSITIONS, INSTRUCTION_NOMINAL_ARTICLES, parseClockToken } from "../../hpsg/lexical-classes";
import { classifyLexKind, mergeLexicalSourceSpan } from "../surface";
import { LexKind, type LexToken } from "../token-types";

export const englishScriptBoundary = /[A-Za-z]/u;

const COMPACT_MERIDIEM = /^@?([0-9]{1,2})(?:[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?)?\s*([ap])\.?m\.?$/iu;

const NAMED_CLOCKS = new Map([["midnight", "00:00"]]);

/** English named and compact meridiem lexemes contribute a canonical clock.
 * Numeric validation and conversion remain in the shared clock grammar. */
export function englishCompactClockLexeme(value: string, next?: LexToken): string | undefined {
  const named = NAMED_CLOCKS.get(value);
  if (named) {
    // A named time may instead modify an open-class noun. Preserve
    // that nominal intact for the selecting preposition.
    const word = next?.canonical ?? next?.lower;
    if (next?.kind === LexKind.Word && word && !ACTION_COORDINATION_CONNECTORS.has(word) &&
        !EVERY_INTERVAL_TOKENS_DATA.has(word) && !FREQUENCY_ADVERB_UNITS_DATA.has(word) &&
        !resolveActionRelationSurface(word)) return;
    return named;
  }
  const match = COMPACT_MERIDIEM.exec(value);
  return match ? `${match[1]}:${match[2] ?? "00"}${match[3] === undefined ? "" : ":" + match[3]} ${match[4].toLowerCase()}m` : undefined;
}

/** An attached dash can occur inside a clock pair or between a
 * meridiem and the next hour. Expose the same three lexical pieces
 * as a spaced pair only after a complete clock. The next numeral
 * can belong to another clock or an independent measured dose. */
export function compactClockLink(
  tokens: readonly LexToken[], index: number, input: string, options?: ParseOptions
): LexToken[] | undefined {
  const token = tokens[index];
  if (token.canonical || token.kind !== LexKind.Word && token.kind !== LexKind.NumberRange) return;
  const dash = token.original.search(/[-–—]/u);
  if (dash <= 0 || dash === token.original.length - 1) return;
  const body = input.slice(token.sourceStart, token.sourceEnd);
  const boundary = token.sourceStart + body.indexOf(token.original[dash]);
  if (boundary < token.sourceStart) return;
  const leftEnd = token.sourceStart + dash, rightStart = token.sourceEnd - (token.original.length - dash - 1);
  if (leftEnd > boundary || rightStart <= boundary) return;
  const part = (sourceStart: number, sourceEnd: number): LexToken => {
    const original = input.slice(sourceStart, sourceEnd), lower = original.toLowerCase();
    const canonical = englishCompactClockLexeme(lower);
    return { original, lower, sourceStart, sourceEnd, canonical, sourceText: original,
      index: -1, derived: true, surfaceIndices: token.surfaceIndices,
      ...(canonical ? { kind: LexKind.TimeLike } : classifyLexKind(original)) };
  };
  const left = part(token.sourceStart, leftEnd);
  const right = part(rightStart, token.sourceEnd);
  const next = tokens[index + 1];
  // A range with one terminal meridiem exposes two possible hours.
  // This is a lexical boundary only. No meridiem is copied to the left.
  if (token.kind === LexKind.NumberRange) {
    if (!next || normalizeUnit(next.original, options) ||
        parseClockToken(left, next)?.tokens.length !== 2 || parseClockToken(right, next)?.tokens.length !== 2) return;
  } else if (!parseClockToken(left) && parseClockToken(tokens[index - 1], left)?.tokens.length !== 2) return;
  // Expose a bare hour as an operand, leaving both clock and amount
  // licensing to the same rules that apply to a separate dash.
  if (!parseClockToken(right, next) && !(right.kind === LexKind.Number &&
      (SHORT_DECIMAL.test(right.lower) || next &&
        (normalizeUnit(next.original, options) || CLOCK_LEAD_TOKENS.has(next.canonical ?? next.lower))))) return;
  return [left, part(boundary, boundary + 1), right];
}

const RELATION_PHRASES = new Map<string, ReturnType<typeof getRelationLocalePhrases>>();
for (const phrase of getRelationLocalePhrases("en")) {
  const entries = RELATION_PHRASES.get(phrase.parts[0]);
  if (entries) entries.push(phrase);
  else RELATION_PHRASES.set(phrase.parts[0], [phrase]);
}

/** Match registered phrases and English grammar particles at the provider
 * cursor. Particles keep their literal spelling, including authored labels;
 * selected canonical members retain precedence and source spans. */
export function englishRelationPhraseAt(
  tokens: readonly LexToken[], cursor: number, input: string
): { token: LexToken; length: number } | undefined {
  const token = tokens[cursor];
  const phrase = RELATION_PHRASES.get(token.canonical ?? token.lower)?.find(candidate =>
    (!candidate.onlyBefore || candidate.onlyBefore.indexOf(tokens[cursor + candidate.parts.length]?.lower ?? "") !== -1) &&
    candidate.parts.every((part, offset) => {
      const member = tokens[cursor + offset];
      return member?.kind === LexKind.Word && (member.canonical ?? member.lower) === part;
    }));
  if (!phrase) {
    if (token.canonical || !EVENT_PREPOSITIONS.has(token.lower) && !INSTRUCTION_NOMINAL_ARTICLES.has(token.lower)) return undefined;
    return { token: { ...token, eventAdjunctParticle: true }, length: 1 };
  }
  return {
    token: mergeLexicalSourceSpan(tokens, cursor, cursor + phrase.parts.length - 1, input, phrase.canonical),
    length: phrase.parts.length
  };
}

export function applyEnglishLocaleLexicon(tokens: readonly LexToken[], input: string, options?: ParseOptions): LexToken[] {
  const result: LexToken[] = [];
  for (let cursor = 0; cursor < tokens.length; cursor++) {
    const token = tokens[cursor];
    const phrase = englishRelationPhraseAt(tokens, cursor, input);
    if (phrase) {
      result.push({ ...phrase.token, index: result.length });
      cursor += phrase.length - 1;
      continue;
    }
    const pair = compactClockLink(tokens, cursor, input, options);
    if (pair) {
      for (const part of pair) result.push({ ...part, index: result.length });
      continue;
    }
    const clock = token.canonical ? undefined : englishCompactClockLexeme(token.lower, tokens[cursor + 1]);
    // The stock bilingual form register licenses an exact local occurrence,
    // not a different tokenizer, calendar, language pack, or grammar.
    const shared=!token.canonical && token.kind===LexKind.Word && /[\u0e00-\u0e7f]/u.test(token.lower) && !/\s/u.test(token.lower)
      ? THAI_LEXEME_ALIASES[token.lower] ?? DECLARATIVE_THAI_CANONICAL[token.lower] : undefined;
    result.push(clock ? { ...token, canonical: clock, kind: LexKind.TimeLike, index: result.length }
      : shared ? { ...token,canonical:shared,index:result.length } : { ...token,index:result.length });
  }
  return result;
}
