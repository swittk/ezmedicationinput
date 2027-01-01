import { eventOffsetOperatorNames, getRelationLocalePhrases } from "../../relation-terminology";
import { DOSE_NUMBER_WORDS, OPEN_ENDED_COURSE_END_LEADS, EVENT_PREPOSITIONS, INSTRUCTION_NOMINAL_ARTICLES, NEXT_DAY_START_LEADS, TEMPORAL_RELATION_LEAD_WORDS } from "../../hpsg/lexical-classes";
import { getQuantityDurationUnit } from "../../unit-lexicon";
import lexicalSource from "../../hpsg/lexical-classes.json";
import { mergeLexicalSourceSpan } from "../surface";
import { LexKind, type LexToken } from "../token-types";

export const englishScriptBoundary = /[A-Za-z]/u;

/** Only an identified offset can replace a number in the source label.
 * Preserve the rest when it identifies a particular event occurrence. */
export function englishRelativeEventDescription(
  description: string, event: string, measured: boolean
): { occurrence?: string } | undefined {
  if (measured) description = description.replace(/^(\d+(?:\.\d+)?)\s*[-–—]\s*(?=\d)/u, "$1 to ");
  const text = description.trim().replace(/[.!?]+$/u, "").toLowerCase();
  event = event.trim().replace(/[.!?]+$/u, "");
  if (!text.endsWith(event.toLowerCase())) return undefined;
  const lead = text.slice(0, -event.length).trim();
  if (!measured && OPEN_ENDED_COURSE_END_LEADS.has(lead)) return {};
  const parts = lead.split(/\s+/u);
  if (NEXT_DAY_START_LEADS.has(parts[0]) &&
      (parts.length === 1 || parts.length === 2 && EVENT_PREPOSITIONS.has(parts[1]))) return {};
  const range = measured && parts[1] === "to" && Number.isFinite(Number(parts[0])) && Number.isFinite(Number(parts[2]));
  if (range) parts.splice(0, 2);
  if (measured && parts.length >= 3 && (Number.isFinite(Number(parts[0])) || /^\d+\/[1-9]\d*$/u.test(parts[0]) || DOSE_NUMBER_WORDS.has(parts[0])) &&
      getQuantityDurationUnit({ unit: parts[1] }) && TEMPORAL_RELATION_LEAD_WORDS.has(parts[2])) {
    // The registered relation may occupy more than its leading word.
    const phrase = RELATION_PHRASES.get(parts[2])?.find(candidate =>
      candidate.parts.every((part, i) => parts[2 + i] === part));
    const start = 2 + (phrase?.parts.length ?? 1);
    return parts.length === start ? {} : { occurrence: description.split(/\s+/u).slice(start + (range ? 2 : 0)).join(" ") };
  }
  return undefined;
}

const COMPACT_MERIDIEM = /^@?([0-9]{1,2})(?:[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?)?\s*(a\.?m\.?|p\.?m\.?)$/iu;

/** English compact meridiem spellings contribute an explicit canonical clock.
 * Numeric validation and conversion remain in the shared clock grammar. */
export function englishCompactClockLexeme(value: string): string | undefined {
  const match = COMPACT_MERIDIEM.exec(value);
  return match ? `${match[1]}:${match[2] ?? "00"}${match[3] === undefined ? "" : ":" + match[3]} ${match[4].replace(/\./g, "").toLowerCase()}` : undefined;
}

const RELATION_PHRASES = new Map<string, Array<{ parts: string[]; canonical: string }>>();
for (const phrase of getRelationLocalePhrases("en")) {
  const entries = RELATION_PHRASES.get(phrase.parts[0]);
  if (entries) entries.push(phrase);
  else RELATION_PHRASES.set(phrase.parts[0], [phrase]);
}
for (const word of eventOffsetOperatorNames())
  RELATION_PHRASES.set(word, [{ parts: [word], canonical: word }]);
// These English event spellings use the same provider cursor and source-span
// projection as other registered phrases; shared grammar sees canonical codes.
for (const [surface, canonical] of [
  ["before-breakfast", "acm"], ["after-breakfast", "pcm"],
  ["before-lunch", "acd"], ["after-lunch", "pcd"],
  ["before-dinner", "acv"], ["after-dinner", "pcv"]
]) RELATION_PHRASES.set(surface, [{ parts: [surface], canonical }]);

// Phase words and connectors use the same provider cursor and canonical-token projection.
// A complete registered Activity still takes precedence in shared composition.
for (const inventory of [lexicalSource.workflowEventPhaseVerbs, lexicalSource.workflowEventPhaseConnectors,
    lexicalSource.actionCoordinationConnectors]) {
  for (const word of inventory) if (!RELATION_PHRASES.has(word))
    RELATION_PHRASES.set(word, [{ parts: [word], canonical: word }]);
}

// Window vocabulary uses this same registered cursor. Shared window
// composition requires canonical daughters and never recognizes raw words.
for (const definition of lexicalSource.administrationWindowInstructions) {
  for (const word of definition.parts) if (!RELATION_PHRASES.has(word))
    RELATION_PHRASES.set(word, [{ parts: [word], canonical: word }]);
}

// "Hours" and "during" stay ordinary words everywhere else.
RELATION_PHRASES.set("during", [{ parts: ["during", "waking", "hours"], canonical: "during-waking-hours" },
  ...(RELATION_PHRASES.get("during") ?? [])]);

/** Match registered phrases and English grammar particles at the provider
 * cursor. Particles keep their literal spelling, including authored labels;
 * selected canonical members retain precedence and source spans. */
export function englishRelationPhraseAt(
  tokens: readonly LexToken[], cursor: number, input: string
): { token: LexToken; length: number } | undefined {
  const token = tokens[cursor];
  const phrase = RELATION_PHRASES.get(token.canonical ?? token.lower)?.find(candidate =>
    candidate.parts.every((part, offset) => {
      const member = tokens[cursor + offset];
      return member?.kind === LexKind.Word && (member.canonical ?? member.lower) === part;
    }));
  if (!phrase) {
    if (token.canonical || !EVENT_PREPOSITIONS.has(token.lower) && !INSTRUCTION_NOMINAL_ARTICLES.has(token.lower)) return undefined;
    return { token: { ...token, eventAdjunctParticle: true }, length: 1 };
  }
  if (phrase.parts.length === 1) {
    // An external pack can supply a different analysis of the same source word.
    const { sourceStart, sourceEnd, surfaceIndices } = token;
    const sourceText = input.slice(sourceStart, sourceEnd);
    return { token: {
      original: sourceText, lower: sourceText.toLowerCase(), canonical: phrase.canonical,
      index: -1, kind: LexKind.Word, sourceStart, sourceEnd, surfaceIndices, sourceText, derived: true
    }, length: 1 };
  }
  return {
    token: mergeLexicalSourceSpan(tokens, cursor, cursor + phrase.parts.length - 1, input, phrase.canonical),
    length: phrase.parts.length
  };
}

export function applyEnglishLocaleLexicon(tokens: readonly LexToken[], input: string): LexToken[] {
  const result: LexToken[] = [];
  for (let cursor = 0; cursor < tokens.length; cursor++) {
    const token = tokens[cursor];
    const phrase = englishRelationPhraseAt(tokens, cursor, input);
    if (phrase) {
      // Phrase projection owns its token, including single-word particles.
      phrase.token.index = result.length;
      result.push(phrase.token);
      cursor += phrase.length - 1;
      continue;
    }
    const clock = token.canonical ? undefined : englishCompactClockLexeme(token.lower);
    const next = { ...token };
    if (clock) {
      next.canonical = clock;
      next.kind = LexKind.TimeLike;
    }
    next.index = result.length;
    result.push(next);
  }
  return result;
}
