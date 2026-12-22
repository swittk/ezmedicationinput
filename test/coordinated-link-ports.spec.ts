import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { selectedUtteranceSourceMembers } from "../src/hpsg/utterance-model";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function setup(word: string) {
  const source = "Take 1 tablet in the morning " + word + " 2 tablets and 3 tablets";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens } as HpsgClauseContext["deps"])
  };
  const rule = utterancePhraseRule();
  const cut = tokens.findIndex(t => t.sourceStart === source.indexOf(" " + word + " ") + 1);
  const last = tokens.findIndex(t => t.sourceStart === source.lastIndexOf("and"));
  const prefix = parseHpsgClause({ ...context, limit: cut });
  if (!prefix) throw new Error("Missing measured prefix");
  function slot(start: number, end: number) {
    const heads = connectorLexicalRule().match(context, start);
    const amounts = doseLexicalRule().match(context, start + 1);
    for (const head of heads) for (const amount of amounts) {
      if (amount.span.end !== end) continue;
      const sign = rule.combine(context, head, amount);
      if (sign?.synsem.cont.utterance?.pending) return { head, amount };
    }
    throw new Error("Missing measured constituent");
  }
  const first = slot(cut, last), second = slot(last, tokens.length);
  function mark({ head, amount }: typeof first, changed = false) {
    const daughter = changed ? { ...head, warnings: ["review"] } : { ...head };
    return rule.combine(context, daughter, amount)!;
  }
  const index = () => new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  return { source, context, rule, first, second, mark, index, last };
}

it("factors equivalent completed and pending coordination witnesses on both sides", () => {
  const { source, context, rule, last, second, mark, index } = setup("and");
  // A real completed coordination is produced by the native parser.
  // Independently produced equivalent witnesses confront the two indices.
  const completed = parseHpsgClause({ ...context, limit: last });
  const repeated = parseHpsgClause({ ...context, limit: last });
  if (!completed || !repeated) throw new Error("Missing the complete original two-member coordination");
  const finished = rule.combine(context, completed, mark(second));
  expect(finished?.span.end).toBe(context.limit);
  expect(selectedUtteranceSourceMembers(finished)?.map(member => member.synsem.head.dose?.value))
    .toEqual([1, 2, 3]);
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const r6 = clone(parsed.fhirNext);
  for (const form of [clone(parsed.meta.canonical.course!), clone(parsed.fhir), r6, clone(toFhirR5Dosages(r6))]) {
    const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.map(amount => [amount.quantity.value, amount.quantity.unit])))
      .toEqual([[[1, "tab"]], [[2, "tab"]], [[3, "tab"]]]);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], undefined, undefined]);
    expect(members.some(member => member.choice)).toBe(false);
    expect(() => calculateTotalUnits({ dosage: form, orderedAt: "2027-01-04T00:00:00Z",
      from: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
  function receivingCounts(a: { sign: HpsgSign }[], b: { sign: HpsgSign }[]) {
    const rows = index();
    let ordinary = 0, inverse = 0;
    for (const entry of rows.operands(a, true))
      rows.select(entry.sign, false, b, group => { ordinary += group.length; });
    for (const entry of rows.operands(b, false))
      rows.select(entry.sign, true, a, group => { inverse += group.length; });
    return [ordinary, inverse];
  }
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const a = Array.from({ length: n }, () => ({ sign: { ...completed } }));
    const b = Array.from({ length: n }, () => ({ sign: mark(second) }));
    expect(a[0].sign.synsem.cont.utterance!.links[0].kind).toBe("coordination");
    expect(b[0].sign.synsem.cont.utterance!.pending!.kind).toBe("coordination");
    expect(receivingCounts(a, b)).toEqual([1, 1]);
    // Independent publications need not share proof identity. At most
    // two original completed sources can be requested in each direction.
    const distinct = a.map((row, i) => i % 2 ? { sign: { ...repeated } } : row);
    for (const count of receivingCounts(distinct, b)) {
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(2);
    }
  }
});

it("retains the explicit sequence identity and the actual live marker watch", () => {
  const { context, mark, first, second, index } = setup("then");
  const sequence = [{ sign: mark(first) }, { sign: mark(first) }];
  expect(sequence[0].sign.synsem.cont.utterance!.pending!.kind).toBe("sequence");
  expect(index().operands(sequence, false)).toHaveLength(2);
  const copies = [{ sign: mark(second) }, { sign: mark(second) }];
  expect(index().operands(copies, false)).toHaveLength(1);
  expect(index().operands([copies[0], { sign: mark(second, true) }], false)).toHaveLength(2);
  context.clinicalCache.coveredTransfer = () => false;
  expect(index().operands(copies, false)).toHaveLength(2);
});
