import { canonicalSource } from "../src/hpsg/source-history";
import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { deferProcedurePair, hasProcedureSpan, procedureRun, resolveProcedurePairs,
  type ProcedureSpans } from "../src/hpsg/procedure-spans";
function run(count: number, mode: "none" | "unrelated" | "demanded") {
  const tokens = tokenize("head body gap ".repeat(count));
  type Context = {tokens: typeof tokens};
  const created: number[] = [], selected: number[] = [];
  const rule: HpsgPhraseRule<Context> = {
    admission: "exhaustive" as const,
    id: "pair", left: "method-sign", right: "event-modifier-sign",
    outside: () => () => false,
    combine(_ctx, left, right) {
      created.push(left.span.start);
      return lexicalSign({ type: "dose-sign", tokens: [left.tokens[0], right.tokens[0]], rule: "pair",
        synsem: { ...emptySynsem(), head: { dose: {value: 2, unit: "tab"} } } });
    }
  };
  const request: HpsgPhraseRule<Context> = {
    admission: "exhaustive" as const,
    id: "exact", left: "method-sign", right: "dose-sign",
    selectedDaughters(_ctx, left) {
      const start = mode === "demanded" ? (count - 1) * 3 - left.span.start : left.span.start;
      return [{start, end: start + (mode === "demanded" ? 2 : 3)}];
    },
    combine(_ctx, left, right) {
      if (right.type === "dose-sign") selected.push(left.span.start);
      return undefined;
    }
  };
  const result = parseHpsgChart({tokens},{
    lexicalRules: [{ id: "leaves", type: "sign", match(context, index) {
      return index % 3 === 2 ? [] : [lexicalSign({type: index % 3 === 0 ? "method-sign" : "event-modifier-sign",
        tokens: [context.tokens[index]], rule: "leaf", synsem: emptySynsem()})];
    }}],
    phraseRules: mode === "none" ? [rule] : [rule, request]
  }, {bestOnly: true}, {rule, apply() {}, resolve: () => false}, true);
  return {created, selected, best: result.best?.synsem};
}

it("releases each held interval once and honors exact live daughter demand", () => {
  for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const chronological = Array.from({length: n}, (_, i) => i * 3);
    const ordinary = run(n, "none");
    const unrelated = run(n, "unrelated");
    const demanded = run(n, "demanded");
    expect(ordinary.created).toEqual(chronological);
    expect(unrelated.created).toEqual(chronological);
    expect(unrelated.selected).toEqual([]);
    expect(demanded.created).toEqual(chronological.slice().reverse());
    expect(demanded.selected).toEqual(chronological);
    expect(demanded.best?.head.dose).toEqual({ value: 2, unit: "tab" });
  }
});

it("consumes a declined procedure link once and keeps its replacement distinct", () => {
  const tokens = tokenize("wash hands boundary rinse mouth");
  const span = (i: number, j = i) => ({ start: tokens[i].sourceStart, end: tokens[j].sourceEnd });
  const action = (i: number): AdviceFrame => ({
    force: AdviceForce.Sequence, predicate: { lemma: tokens[i].original },
    args: [{ role: AdviceArgumentRole.Object, text: tokens[i + 1].original,
      conceptId: tokens[i + 1].original, span: span(i + 1) }],
    sourceText: tokens[i].original + " " + tokens[i + 1].original, span: span(i, i + 1)
  });
  function step(i: number) {
    const frame = action(i);
    return lexicalSign({ type: "instruction-sign", tokens: tokens.slice(i, i + 2), rule: "step",
      synsem: { head: {}, cont: { clauseKind: "administration" },
        valence: { instructionActions: [frame], instructionDirectives: [{ frame, head: span(i) }] } } });
  }
  const bare = step(0), old = step(3), live = { ...old, score: old.score + 1 };
  const marker = { kind: AdviceRelation.Then, implicit: true as const, sourceRange: span(2) };
  const link = lexicalSign({ type: "connector-sign", tokens: [tokens[2]], rule: "boundary",
    synsem: { head: {}, valence: {}, cont: { instructionRelationMarkers: [marker] } } });
  const synsem = { ...bare.synsem, cont: { ...bare.synsem.cont, instructionRelationMarkers: [marker] } };
  const fs = combineSignFeatureStructures(bare.fs, link.fs, "head-marker-phrase", "left", synsem);
  if (!fs) throw new Error("Could not mark the procedure daughter");
  const consumedTokenIndices = [...bare.consumedTokenIndices, ...link.consumedTokenIndices];
  const marked = { type: "head-marker-phrase" as const, synsem, fs, tokens: [...bare.tokens, ...link.tokens],
    span: { start: bare.span.start, end: link.span.end }, consumedTokenIndices, score: bare.score + link.score + 1,
    evidence: [...bare.evidence, ...link.evidence, { rule: "marked", tokenIndices: consumedTokenIndices }] };
  const table: ProcedureSpans = { accept: () => true, source: canonicalSource(tokens), pending: [], runs: new Map(),
    admitted: new Map(), tails: new Map() };
  expect(hasProcedureSpan(procedureRun(table, bare)!, procedureRun(table, link)!,
    procedureRun(table, marked)!)).toBe(true);
  expect(deferProcedurePair(table, marked, old)).toBe(true);
  expect(deferProcedurePair(table, marked, live)).toBe(true);
  const starts = [[{ sign: bare }, { sign: marked }], [], [{ sign: link }], [{}, { sign: live }]];
  const ends = [[], [], [{ sign: bare }], [{ sign: marked }, { sign: link }], [], [{ sign: live }]];
  const offered: number[] = [];
  // The saturated proof reaches the live terminal, but its native join fails.
  // Recovery must neither retry it nor consume its retired predecessor.
  expect(resolveProcedurePairs(table, 5, starts, ends, () => true, () => false, () => false,
    (_, right) => { offered.push(right.score); return undefined; })).toBe(false);
  expect(offered).toEqual([live.score]);
});
