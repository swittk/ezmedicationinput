import type { MedicationDateListMatch } from "../date-interpretation";
import type { LexToken } from "../lexer/token-types";
import type { ParserState, Token } from "../parser-state";
import type { ParseOptions } from "../types";

/** Original local source and provider options. No chart, admission cache, or predecessor grammar. */
export interface CompositionSourceContext {
  state: ParserState;
  tokens: Token[];
  rawTokens?: LexToken[];
  options?: ParseOptions;
  /** Ignored historical test-fixture field. No parser candidate is sourced here. */
  dateSpans?: MedicationDateListMatch[];
  limit: number;
}
