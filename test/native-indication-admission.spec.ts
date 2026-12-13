import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { parseHpsgChart } from "../src/hpsg/chart";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { indicationMember, coordinatedIndication, prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { conditionLexicalRule } from "../src/hpsg/rules/condition-rules";
import { countAndDurationRule } from "../src/hpsg/rules/timing-rules";
import { postposedNeed } from "../src/hpsg/utterance";
import { lexicalSign, type HpsgSign, type HpsgSynsem, type HpsgNativePhraseRule } from "../src/hpsg/signature";

it.each(["type", "construction", "warning"])("retains an eligible marked PRN despite a competing %s", mode => {
  const source = "Take PRN pain and PRN fever";
  const tokens = tokenize(source);
  expect(tokens).toHaveLength(6);
  const context = { tokens, limit: tokens.length, state: new ParserState(source, tokens), clinicalCache: {},
    deps: nativeUnificationContext({} as HpsgClauseContext["deps"]) } as HpsgClauseContext;
  function range(a: number, b: number) {
    return { start: tokens[a].sourceStart, end: tokens[b].sourceEnd };
  }
  function prn(start: number, text: string) {
    const lookupRequest = { originalText: text, text, canonical: text, normalized: text, isProbe: false,
      inputText: source, sourceText: text, range: range(start + 1, start + 1) };
    return { enabled: true, reasonText: text, lookupRequest, reasons: [{ text, lookupRequest }],
      sourceRange: range(start, start + 1) };
  }
  const first = lexicalSign({ type: "prn-sign", rule: "first", tokens: tokens.slice(1, 3),
    synsem: { head: {}, valence: { prn: prn(1, "pain") }, cont: {} } as HpsgSynsem });
  const synsem = { head: {}, valence: { prn: prn(4, "fever") }, cont: {
    coordinationMarker: { coordination: "conjunction", sourceRange: range(3, 3) }
  } } as HpsgSynsem;
  const marker = lexicalSign({ type: "connector-sign", rule: "link", tokens: tokens.slice(3, 4),
    synsem: { head: {}, valence: {}, cont: synsem.cont } });

  // Same value, source, links and rank inputs. Only a clean marker selecting
  // the PRN can supply the second finding of the joint indication.
  function marked(change: string, score: number): HpsgSign {
    const type = change === "type" ? "head-adjunct-phrase" : "head-marker-phrase";
    const atom = lexicalSign({ type: change === "construction" ? "instruction-sign" : "prn-sign",
      rule: "second", tokens: tokens.slice(4), synsem: { head: {}, valence: synsem.valence, cont: {} } });
    const fs = combineSignFeatureStructures(marker.fs, atom.fs, type, "right", synsem);
    if (!fs) throw new Error("Expected a typed phrase");
    return { type, synsem, fs, score, tokens: tokens.slice(3), span: { start: 3, end: 6 },
      warnings: change === "warning" ? ["unresolved"] : undefined,
      evidence: [...marker.evidence, ...atom.evidence, { rule: "marked", tokenIndices: [3, 4, 5] }],
      consumedTokenIndices: [3, 4, 5], construction: {
        kind: change === "type" ? "head-adjunct" : "head-marker", headSide: "right",
        leftType: marker.type, rightType: atom.type } };
  }
  const ports = nativeDaughterPorts();
  const rule: HpsgNativePhraseRule<HpsgClauseContext> = {
    id: "test.indication", left: "prn-sign", admission: "join", daughterPorts: () => ports,
    daughterRelation: () => ({
      left: sign => indicationMember(sign)?.key ?? 0,
      right: sign => indicationMember(sign)?.key ?? 0,
      admits: (x, y) => !!x && x === y
    }),
    combine: coordinatedIndication
  };
  function run(choices: HpsgSign[]) {
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test", type: "word-sign", match: (_, i) => i === 1 ? [first] : i === 3 ? choices : [] }],
      phraseRules: [rule]
    }, { limit: tokens.length }, undefined, true);
    return result.signs.some(s => s.synsem.valence.prn?.reasons?.[0].conjuncts?.length === 2);
  }

  const good = marked("eligible", 1), wrong = marked(mode, 1), higher = marked(mode, 2);
  expect(ports.right(good)).not.toBe(ports.right(wrong));
  expect(coordinatedIndication(context, first, wrong)).toBeUndefined();
  expect(run([good])).toBe(true);
  expect(run([wrong])).toBe(false);
  expect(run([good, wrong])).toBe(true);
  expect([[wrong, good], [good, higher], [higher, good]].map(run)).toEqual([true, true, true]);
});

it.each([
  ["Take by mouth every morning if pain up to 2 times", "if", "pain", true],
  ["Take by mouth every morning if pain up to 2 doses", "if", "pain", false],
  ["กินทางปากทุกเช้าเมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", "เมื่อ", "คลื่นไส้", true]
] as const)("selects the adjacent signed maximum across competing predicates in %s", (source, marker, reason, opaque) => {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = { state: new ParserState(source, tokens), tokens, limit: tokens.length,
    dateSpans: [], clinicalCache: {}, deps: nativeUnificationContext({} as HpsgClauseContext["deps"]) };
  const start = tokens.findIndex(t => t.original === marker);
  const guards = conditionLexicalRule().match(context, start);
  const [need] = prnLexicalRule().match(context, start);
  expect(need.synsem.valence.instructionCondition?.prnReading?.reasonText).toBe(reason);
  expect(guards.some(g => g.span.end === tokens.length && !g.synsem.valence.instructionCondition?.prnReading)).toBe(opaque);
  const end = need.span.end;
  const cap = countAndDurationRule().match(context, end).find(g => g.synsem.head.schedule?.countMax === 2)!;
  expect(cap.span.end).toBe(tokens.length);
  const starts: { sign: HpsgSign }[][] = [];
  starts[start] = [...guards, need].map(sign => ({ sign }));
  starts[end] = [{ sign: cap }];
  // The explicit medication noun already closes the lexical predicate.
  expect(postposedNeed(starts, start)).toBe(opaque ? undefined : need);
  expect(postposedNeed(starts, start, false, { ...cap })).toBeUndefined();
  expect(postposedNeed(starts, start, false, cap)).toBe(need);

  // The amount alone cannot stand in for the complete Time constraint.
  const detached = { ...cap, synsem: { ...cap.synsem, valence: {} } };
  starts[end] = [{ sign: detached }];
  expect(postposedNeed(starts, start, false, detached)).toBeUndefined();
});
