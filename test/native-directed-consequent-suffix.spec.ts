import { expect, it } from "vitest";
import { ACTION_DIRECTIVE_PREFIXES, ACTION_DIRECTIVE_SUBJECTS, ACTION_SEQUENCE_MARKERS,
  guardConsequentPrefixAt, normalizeTokenLower } from "../src/hpsg/lexical-classes";
import { LexKind, type LexToken } from "../src/lexer/token-types";

it("preserves the original registered prefix precedence across every token cut and source boundary", () => {
  const fixtures: string[][] = [[], ["none"], ["then", "unknown"]];
  const subject = ACTION_DIRECTIVE_SUBJECTS.values().next().value!;
  const sequence = ACTION_SEQUENCE_MARKERS.values().next().value!;
  for (const { parts } of ACTION_DIRECTIVE_PREFIXES) fixtures.push(Array.from(parts), [sequence, subject, ...parts]);
  let comparisons = 0;
  for (const words of fixtures) {
    const tokens: LexToken[] = [...words, "head"].map((word, index) => ({
      original: word, lower: "localized-surface", canonical: `{${word};}`, index, kind: LexKind.Word,
      sourceStart: index * 3, sourceEnd: index * 3 + 2, surfaceIndices: [index]
    }));
    const head = words.length;
    for (let minimum = 0; minimum <= head + 1; minimum++) {
      const minimumSource = minimum * 3;
      const prefix = ACTION_DIRECTIVE_PREFIXES.find(candidate => {
        const start = head - candidate.parts.length;
        return start >= 0 && tokens[start].sourceStart >= minimumSource &&
          candidate.parts.every((part, offset) => normalizeTokenLower(tokens[start + offset]) === part);
      });
      let start = head - (prefix?.parts.length ?? 0);
      if (start && tokens[start - 1].sourceStart >= minimumSource &&
          ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(tokens[start - 1]))) start--;
      if (start && tokens[start - 1].sourceStart >= minimumSource &&
          ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(tokens[start - 1]))) start--;
      const explicitConsequent = Boolean(prefix && !prefix.polarity && !prefix.modality && !prefix.force);
      expect(guardConsequentPrefixAt(tokens, head, minimumSource)).toEqual({ start, prefix, explicitConsequent });
      for (let cut = 0; cut <= tokens.length; cut++) {
        const result = guardConsequentPrefixAt(tokens.slice(0, cut), head, minimumSource, tokens.slice(cut));
        expect(result.start).toBe(start);
        expect(result.prefix).toBe(prefix);
        expect(result.explicitConsequent).toBe(explicitConsequent);
        comparisons++;
      }
    }
  }
  expect(comparisons).toBeGreaterThan(1000);
});
