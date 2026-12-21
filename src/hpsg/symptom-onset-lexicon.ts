import type { LexToken } from "../lexer/token-types";
import { resolveSymptomDefinition } from "../symptom-terminology";
import type { ParseOptions } from "../types";
import { isPunctuation, normalizeTokenLower, PRN_REASON_COORDINATORS, SYMPTOM_ONSET_PREFIX_PATTERNS,
  SYMPTOM_ONSET_SUFFIX_PATTERNS } from "./lexical-classes";

const firstTokens = new Set<string>();
for (const phrase of SYMPTOM_ONSET_PREFIX_PATTERNS) if (phrase.length) firstTokens.add(phrase[0]);
for (const phrase of SYMPTOM_ONSET_SUFFIX_PATTERNS) if (phrase.lead.length) firstTokens.add(phrase.lead[0]);

export function symptomOnsetLead(token?: LexToken): boolean {
  return !!token && firstTokens.has(token.canonical ?? token.lower);
}

/** Source surface selected by the registered onset grammar. The PRN rule
 * sets polarity and the parent Action chooses whether it owns an argument. */
export function selectedSymptomOnset<T extends LexToken>(source: readonly T[], start: number, limit: number,
  input: string, options?: ParseOptions, consumed?: ReadonlySet<number>) {
  if (!symptomOnsetLead(source[start]) || consumed?.has(source[start].index)) return;
  function pattern(at: number, parts: readonly string[]) {
    if (at + parts.length > limit) return false;
    for (let i = 0; i < parts.length; i++) {
      const token = source[at + i];
      if (!token || consumed?.has(token.index) || normalizeTokenLower(token) !== parts[i]) return false;
    }
    return true;
  }
  function symptom(from: number, to: number) {
    for (let end = Math.min(to, from + 6); end > from; end--) {
      // Loose terminology matching ignores a trailing separator, but its
      // independent token still belongs to the authored sentence or linker.
      const last = normalizeTokenLower(source[end - 1]);
      if (isPunctuation(last) || PRN_REASON_COORDINATORS.has(last)) continue;
      const tokens = source.slice(from, end);
      if (consumed && tokens.some(token => consumed.has(token.index))) continue;
      const text = input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd).replace(/\s+/g, " ").trim();
      if (text && resolveSymptomDefinition(text, options?.prnReasonMap, options?.symptomMap)) return { tokens, text, end };
    }
  }
  for (const prefix of SYMPTOM_ONSET_PREFIX_PATTERNS) {
    if (!pattern(start, prefix)) continue;
    const reason = symptom(start + prefix.length, limit);
    if (reason) return { tokens: source.slice(start, reason.end), reasonTokens: reason.tokens, reasonText: reason.text };
  }
  for (const candidate of SYMPTOM_ONSET_SUFFIX_PATTERNS) {
    if (!pattern(start, candidate.lead)) continue;
    const from = start + candidate.lead.length;
    for (let at = from + 1; at < Math.min(limit, from + 7); at++) {
      if (!pattern(at, candidate.suffix)) continue;
      const reason = symptom(from, at);
      if (reason?.end === at)
        return { tokens: source.slice(start, at + candidate.suffix.length), reasonTokens: reason.tokens, reasonText: reason.text };
    }
  }
}
