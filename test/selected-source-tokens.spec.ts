import { expect, it } from "vitest";
import { selectedSourceTokens } from "../src/hpsg/source-ranges";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSynsem } from "../src/hpsg/signature";
import { selectedProcedurePrnDaughtersCompatible } from "../src/hpsg/action-scope";
import { registerIntrinsicActionDirective } from "../src/hpsg/action-binding";
import { AdviceForce, AdviceArgumentRole as Role, AdviceRelation, type AdviceFrame } from "../src/types";

it("checks each source token once for independent authored procedure extents", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const source = "rinse 1 1; ".repeat(n) + "if itchy then spit";
    let reads = 0;
    const plain = tokenize(source);
    const tokens = plain.map(token => ({ ...token,
      get sourceStart() { reads++; return token.sourceStart; },
      get sourceEnd() { reads++; return token.sourceEnd; }
    }));
    const boundary = tokens.findIndex(t => t.original === "if");
    const left = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(0, boundary), rule: "procedures",
      synsem: { head: {}, valence: {}, cont: {} } });
    const right = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(boundary), rule: "guard",
      synsem: { head: {}, valence: {}, cont: {} } });
    const actions: AdviceFrame[] = [];
    for (let i = 0; i < boundary; i += 4) {
      const span = (at: number) => ({ start: tokens[at].sourceStart, end: tokens[at].sourceEnd });
      const frame: AdviceFrame = { span: { start: tokens[i].sourceStart, end: tokens[i + 2].sourceEnd },
        sourceText: "rinse 1 1", force: AdviceForce.Instruction,
        predicate: { lemma: "rinse", semanticClass: "cleanse" },
        args: [{ role: Role.Amount, text: "1", quantity: { value: 1 }, span: span(i + 1) },
          { role: Role.Duration, text: "1", quantity: { value: 1 }, span: span(i + 2) }] };
      registerIntrinsicActionDirective(frame, { head: span(i), explicit: true });
      actions.push(frame);
    }
    const discard: AdviceFrame = { sourceText: "spit", force: AdviceForce.Instruction, args: [],
      span: { start: tokens[boundary + 3].sourceStart, end: source.length },
      predicate: { lemma: "spit", semanticClass: "expel" } };
    const mother: HpsgSynsem = { head: {}, cont: {}, valence: {
      instructionActions: actions, instructionConditionAntecedents: [{
        relation: AdviceRelation.If, text: "if itchy",
        sourceStart: tokens[boundary].sourceStart, sourceEnd: tokens[boundary + 1].sourceEnd,
        targetStart: discard.span.start, targetEnd: source.length, frames: [discard],
        consequentMarker: { kind: AdviceRelation.Then,
          sourceRange: { start: tokens[boundary + 2].sourceStart, end: tokens[boundary + 2].sourceEnd } }
      }]
    } };
    reads = 0;
    expect(selectedProcedurePrnDaughtersCompatible(mother, left, right, (start, end) => source.slice(start, end))).toBe(true);
    expect(reads).toBeLessThanOrEqual(4 * tokens.length);
  }
});

it("preserves exact coverage with repeated, crossing, missing and reordered tokens", () => {
  const source = tokenize("rinse a wound slowly").map(t => ({ ...t }));
  type Daughter = Pick<import("../src/hpsg/signature").HpsgSign, "tokens" | "consumedTokenIndices">;
  function direct(daughters: Daughter[], range: { start: number; end: number }) {
    let starts = false, ends = false;
    for (const d of daughters) for (const t of d.tokens) {
      if (range.start <= t.sourceStart && t.sourceEnd <= range.end) {
        if (d.consumedTokenIndices.indexOf(t.index) < 0) return false;
        starts ||= range.start === t.sourceStart;
        ends ||= range.end === t.sourceEnd;
      }
    }
    return starts && ends;
  }
  let seed = 17171;
  const rand = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let k = 0; k < 120; k++) {
    const daughters: Daughter[] = [];
    for (let i = 0; i < 2; i++) {
      const tokens = source.map(t => ({ ...t, sourceStart: rand(12), sourceEnd: 12 + rand(12) }));
      if (k % 3 === 0) tokens.reverse();
      if (k % 4 === 0) tokens.push({ ...tokens[0] });
      daughters.push({ tokens, consumedTokenIndices: tokens.filter(() => rand(3) > 0).map(t => t.index) });
    }
    const selected = selectedSourceTokens(daughters);
    for (let start = 0; start < 13; start++) for (let end = 12; end < 25; end++)
      expect(selected({ start, end })).toBe(direct(daughters, { start, end }));
  }
});
