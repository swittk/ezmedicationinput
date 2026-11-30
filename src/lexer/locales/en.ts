import { LexKind, type LexToken } from "../token-types";

const COMPACT_MERIDIEM = /^@?([0-9]{1,2})(?:[:.]([0-9]{2}))?\s*(am|pm)$/iu;

/** English compact meridiem spellings contribute an explicit canonical clock.
 * Numeric validation and conversion remain in the shared clock grammar. */
export function englishCompactClockLexeme(value: string): string | undefined {
  const match = COMPACT_MERIDIEM.exec(value);
  return match ? `${match[1]}:${match[2] ?? "00"} ${match[3].toLowerCase()}` : undefined;
}

export function applyEnglishLocaleLexicon(tokens: readonly LexToken[]): LexToken[] {
  return tokens.map((token, index) => {
    const clock = token.canonical ? undefined : englishCompactClockLexeme(token.lower);
    return clock ? { ...token, canonical: clock, kind: LexKind.TimeLike, index } : { ...token, index };
  });
}
