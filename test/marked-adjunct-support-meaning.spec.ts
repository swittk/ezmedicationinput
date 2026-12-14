import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { compileDaughterPlan, DaughterRelationIndex, retireDaughter } from "../src/hpsg/daughter-relation";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule } from "../src/hpsg/utterance";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";

it("shares the native marked scope decision but separately publishes each actual ranked support", () => {
  const source = ", as needed";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const rule = markedAdjunctRule();
  const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  let pair: [HpsgSign, HpsgSign] | undefined;
  for (const marker of connectorLexicalRule().match(context, 0)) {
    for (const indication of prnLexicalRule().match(context, 1)) {
      if (indication.span.end === tokens.length && rule.combine(context, marker, indication))
        pair = [marker, indication];
    }
  }
  if (!pair) throw new Error("Expected the original comma + as-needed construction");
  const [marker, a] = pair;
  const b = { ...a, score: a.score + 2 };
  const x = index.deduction(marker, a), y = index.deduction(marker, b);
  expect(x).not.toBe(y);
  expect(x.meaning).toBeDefined();
  expect(x.meaning).toBe(y.meaning);
  const first = rule.combine(context, marker, a, undefined, x);
  const second = rule.combine(context, marker, b, undefined, y);
  expect(first?.span).toEqual({ start: 0, end: tokens.length });
  expect(second?.score).toBe((first?.score ?? 0) + 2);
  expect(second?.synsem.valence.prn).toEqual(first?.synsem.valence.prn);
  // The actual punctuation daughter has no marked-adjunct slot on the
  // right. Its retained proof payload cannot introduce a grammatical state.
  for (const width of [1, 2, 4, 8, 16, 32]) {
    const native = rule.daughterPorts(context);
    let observations = 0;
    const declared = { ...rule, daughterPorts: () => ({ ...native,
      right(sign: HpsgSign) { observations++; return native.right(sign); }
    }) };
    const empty = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(declared, context));
    const closed: { sign: HpsgSign }[] = [], retained: { sign: HpsgSign }[] = [];
    for (let i = 0; i < width; i++) {
      closed.push({ sign: { ...marker, score: marker.score + i, warnings: ["closed " + i] } });
      retained.push({ sign: { ...a, warnings: ["retained " + i] } });
    }
    expect(empty.operands(closed, false)).toHaveLength(1);
    let attempted = 0;
    empty.select(marker, false, closed, group => { attempted += group.length; });
    expect(attempted).toBe(0);
    expect(observations).toBe(0);
    expect(empty.operands(retained, false)).toHaveLength(width);
    expect(observations).toBe(width);
  }
});

function markedFixture() {
  const source = ", as needed", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const rule = markedAdjunctRule();
  for (const left of connectorLexicalRule().match(context, 0))
    for (const right of prnLexicalRule().match(context, 1))
      if (left.synsem.cont.instructionRelationMarkers?.length === 1 &&
          right.span.end === tokens.length && rule.combine(context, left, right))
        return { context, rule, left, right };
  throw new Error("Missing original implicit marker and complete indication");
}

function closedMarkerPayload(sign: HpsgSign, value: number): HpsgSign {
  const synsem = { ...sign.synsem, head: { ...sign.synsem.head, dose: { value } } };
  return { ...sign, synsem, fs: { ...sign.fs,
    features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}

it("does not multiply an erased marker payload with independently retained adjunct values", () => {
  const { context, rule, left, right } = markedFixture();
  for (const width of [1, 2, 4, 8, 16, 32]) {
    const index = new DaughterRelationIndex<{ sign: HpsgSign; live: boolean }>(compileDaughterPlan(rule, context));
    const lefts: { sign: HpsgSign; live: boolean }[] = [];
    const rights: { sign: HpsgSign; live: boolean }[] = [];
    for (let i = 0; i < width; i++) {
      lefts.push({ sign: closedMarkerPayload(left, i + 1), live: true });
      rights.push({ sign: { ...right, warnings: ["retained " + i] }, live: true });
    }
    const retainedLeft = index.operands(lefts, true), retainedRight = index.operands(rights, false);
    expect(retainedLeft).toHaveLength(1);
    expect(retainedRight).toHaveLength(width);
    let attempts = 0;
    for (const actual of retainedLeft)
      index.select(actual.sign, false, rights, group => {
        for (const next of group) {
          attempts++;
          const mother = rule.combine(context, actual.sign, next.sign, undefined,
            index.deduction(actual.sign, next.sign))!;
          expect(mother.synsem).toBe(next.sign.synsem);
          expect(mother.warnings).toBe(next.sign.warnings);
          expect(mother.fs.features.LEFT_DTR).toBe(actual.sign.fs);
          expect(mother.fs.features.RIGHT_DTR).toBe(next.sign.fs);
        }
      });
    expect(attempts).toBe(width);
    // The inverse lookup uses the same classes before any construction.
    for (const actual of retainedRight) {
      let inverse = 0;
      index.select(actual.sign, true, lefts, group => { inverse += group.length; });
      expect(inverse).toBe(1);
    }
    if (width > 1) {
      lefts[0].live = false;
      retireDaughter(lefts[0]);
      const replacement = index.operands(lefts, true)[0].sign;
      expect(replacement).toBe(lefts[1].sign);
      const mother = rule.combine(context, replacement, rights[0].sign, undefined,
        index.deduction(replacement, rights[0].sign))!;
      expect(mother.fs.features.LEFT_DTR).toBe(replacement.fs);
      expect(mother.fs.features.RIGHT_DTR).toBe(rights[0].sign.fs);
    }
  }
});

it("retains the actual selected marker, rank and source while erasing closed connector payload", () => {
  const { context, rule, left, right } = markedFixture();
  const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  const a = closedMarkerPayload(left, 1), b = closedMarkerPayload(left, 2);
  const p = index.port(a, true);
  expect(index.port(b, true)).toBe(p);
  const markers = a.synsem.cont.instructionRelationMarkers!;
  const newMarker = { ...a, synsem: { ...a.synsem, cont: {
    ...a.synsem.cont, instructionRelationMarkers: [{ ...markers[0] }]
  } } };
  expect(index.port(newMarker, true)).not.toBe(p);
  const ranked = { ...b, score: b.score + 3 };
  expect(index.port(ranked, true)).not.toBe(p);
  const first = index.deduction(a, right), next = index.deduction(ranked, right);
  expect(first.meaning).toBe(next.meaning);
  const one = rule.combine(context, a, right, undefined, first)!;
  const two = rule.combine(context, ranked, right, undefined, next)!;
  expect(two.score).toBe(one.score + 3);
  expect(two.fs.features.LEFT_DTR).toBe(ranked.fs);
  const moved = { ...b, tokens: b.tokens.map(token => ({ ...token })) };
  expect(index.port(moved, true)).not.toBe(p);
  context.clinicalCache.coveredTransfer = () => false;
  const live = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  expect(live.port(a, true)).toBe(live.port(b, true));
});
