import type { ParseOptions } from "../../src/types";
import type { LexToken } from "../../src/lexer/token-types";
import { annotateLexTokens } from "../../src/lexer/meaning";
import { ParserState } from "../../src/parser-state";
import { parseHpsgChart } from "../../src/hpsg/chart";
import { eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE } from "../../src/hpsg/event-constituents";
import type { HpsgClauseContext } from "../../src/hpsg/rule-context";

/** Exercise the same lexical and phrase rules as the main chart, with explicit
 * token availability. This test probe never installs a source ownership map. */
export function eventContext(
  tokens: readonly LexToken[], consumed?: ReadonlySet<number>, options?: ParseOptions, source?: string
) {
  const text = source ?? tokens.reduce((input, token) =>
    input + " ".repeat(Math.max(0, token.sourceStart - input.length)) + token.original, "");
  const state = new ParserState(text, annotateLexTokens([...tokens]));
  if (consumed) state.consumed = new Set(consumed);
  const context: HpsgClauseContext = {
    state, tokens: state.tokens, rawTokens: [...tokens], options, limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => text.slice(start, end) } as HpsgClauseContext["deps"]
  };
  return context;
}

export function eventChart(
  tokens: readonly LexToken[], consumed?: ReadonlySet<number>, options?: ParseOptions, source?: string
) {
  const context = eventContext(tokens, consumed, options, source);
  return parseHpsgChart(context, {
    lexicalRules: [eventConstituentLexicalRule()], phraseRules: [EVENT_CONSTITUENT_PHRASE_RULE]
  });
}
export function isNegatedEventComplement(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, source?: string
) {
  return eventChart(tokens, consumed, options, source).best?.synsem.cont.eventSelections?.some(selection =>
    selection.daughters.some(daughter => daughter.relation === "without" &&
      daughter.nominal.start <= index && index < daughter.nominal.end)) ?? false;
}
export function isNegatedEventListSeparator(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, source?: string
) {
  return tokens[index]?.original === "," &&
    (eventChart(tokens, consumed, options, source).best?.synsem.cont.eventSelections?.some(selection =>
      selection.start <= index && index < selection.end && selection.daughters.length > 1 &&
      selection.daughters.every(daughter => daughter.relation === "without")) ?? false);
}
