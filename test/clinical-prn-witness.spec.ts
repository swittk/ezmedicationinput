import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { doseLexicalRule, routeLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnAt, prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { countAndDurationRule, separatedIntervalRule, timingLexicalRule } from "../src/hpsg/rules/timing-rules";
import { combineSigns, selectedConditionPredicateSign } from "../src/hpsg/unification";

// Read the same tokens twice without sharing the lexical lookup cache.
// Only the signs change. A reused fact must have exactly the incidence
// of a fresh join on the current pair, in either replacement order.
function check(source: string, select: (context: HpsgClauseContext, start: number) => HpsgSign[],
  inspect: (actual: HpsgSign, right: HpsgSign) => void, timed = false) {
  const tokens = tokenize(source);
  function read() {
    const context: HpsgClauseContext = {
      state: new ParserState(source, tokens), tokens, limit: tokens.length, dateSpans: [], clinicalCache: {},
      deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
    };
    let left = doseLexicalRule().match(context, 0).find(s => s.synsem.head.dose?.unit)!;
    expect(left).toBeDefined();
    if (timed) {
      const cadence = separatedIntervalRule().match(context, left.span.end)[0];
      left = combineSigns(left, cadence, context.deps, "hpsg.phrase.unify-adjacent")!;
      expect(left).toBeDefined();
    }
    const right = select(context, left.span.end).find(s => s.span.end === tokens.length)!;
    expect(right).toBeDefined();
    return { left, right, context };
  }
  const a = read(), b = read();
  const live = nativeUnificationContext({ ...a.context.deps, sourceTokens: tokens });
  expect(a.left.synsem.head.dose).not.toBe(b.left.synsem.head.dose);
  const operation = "hpsg.phrase.unify-adjacent";
  for (const pair of [a, { left: a.left, right: b.right }, b, { left: b.left, right: a.right }, a]) {
    const { left, right } = pair;
    const current = combineSigns(left, right, a.context.deps, operation)!;
    expect(current).toBeDefined();
    inspect(current, right);
    const actual = combineSigns(left, right, live, operation)!;
    expect(actual).toBeDefined();
    expect(actual.synsem).toEqual(current.synsem);
    inspect(actual, right);
    if (timed) expect(actual.synsem.valence.temporal?.recurrenceRanges?.[0] ===
      left.synsem.valence.temporal?.recurrenceRanges?.[0], "inherited interval").toBe(true);
    expect(actual.synsem.head.dose === left.synsem.head.dose, "current Dose").toBe(true);
    expect(actual.synsem.valence.temporal?.doseRanges?.[0] === left.synsem.valence.temporal?.doseRanges?.[0],
      "current Dose range").toBe(true);
  }
}

it.each(["if nausea persists", "if fever or dizziness", "if nausea and vomiting", "ถ้ายังมีไข้",
  "if vomiting 3 times in the past 24 hours"])("retains the current intrinsic indication for %s", reason => {
  check("1 tablet " + reason, prnAt, (result, right) => {
    const prn = right.synsem.valence.prn!;
    expect(prn.lookupRequest ?? prn.lookupRequests?.[0]).toBeDefined();
    expect(result.synsem.valence.prn === prn, "current indication with its exact requests").toBe(true);
  });
});

it.each(["1 tablet every 6 hours", "1 เม็ด ทุก 6 ชั่วโมง"])("retains the current interval in %s", source => {
  check(source, (context, start) => separatedIntervalRule().match(context, start), (result, right) => {
    const range = right.synsem.valence.temporal?.recurrenceRanges?.[0];
    expect(range).toBeDefined();
    expect(result.synsem.valence.temporal?.recurrenceRanges?.[0] === range, "current interval range").toBe(true);
    expect(result.synsem.head.schedule === right.synsem.head.schedule, "current schedule").toBe(true);
  });
});

it.each([
  { source: "1 tablet if nausea and vomiting", fronted: false },
  { source: "1 เม็ด ถ้ามีไข้", fronted: false },
  { source: "if fever 1 tablet daily", fronted: true },
  { source: "ถ้ามีไข้ 1 เม็ด วันละครั้ง", fronted: true }
])("keeps the winning predicate sign when its rank changes in $source", ({ source, fronted }) => {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const first = fronted ? prnLexicalRule().match(context, 0)[0] : undefined;
  const dose = doseLexicalRule().match(context, first?.span.end ?? 0).find(s => s.synsem.head.dose?.unit)!;
  const original = first ?? prnLexicalRule().match(context, dose.span.end)[0];
  const winner = { ...original, score: original.score + 1 };
  const daily = fronted ? timingLexicalRule().match(context, dose.span.end)[0] : undefined;
  if (fronted) expect(daily).toBeDefined();
  const live = nativeUnificationContext({ ...context.deps, sourceTokens: tokens });
  const operation = "hpsg.phrase.unify-adjacent";
  function join(guard: HpsgSign, deps: typeof context.deps) {
    const target = combineSigns(fronted ? guard : dose, fronted ? dose : guard, deps, operation)!;
    return daily ? combineSigns(target, daily, deps, operation)! : target;
  }
  function predicate(sign: HpsgSign) {
    const condition = sign.synsem.valence.instructionConditionAntecedents![0];
    return selectedConditionPredicateSign(condition);
  }
  const prior = join(original, live);
  const result = join(winner, live), fresh = join(winner, context.deps);
  expect(result.score).toBe(fresh.score);
  expect(result.synsem).toEqual(fresh.synsem);
  expect(predicate(fresh) === winner).toBe(true);
  expect(predicate(result) === winner).toBe(true);
  expect(predicate(prior) === original).toBe(true);
  expect(predicate(join(original, live)) === original).toBe(true);
  expect(predicate(result) === winner).toBe(true);
});

it("keeps the selected site on the current amount", () => {
  check("1 drop in left eye", (context, start) => siteLexicalRule().match(context, start), (result, right) => {
    expect(right.synsem.valence.site).toBeDefined();
    expect(result.synsem.valence.site === right.synsem.valence.site, "current Site").toBe(true);
  });
});

it("keeps the current route", () => {
  check("1 tablet by mouth", (context, start) => routeLexicalRule().match(context, start), (result, right) => {
    expect(right.synsem.head.route).toBeDefined();
    expect(result.synsem.head.route === right.synsem.head.route, "current Route").toBe(true);
  });
});

it("preserves the separate interval and the course duration", () => {
  check("1 tablet every 6 hours for 3 days", (context, start) => countAndDurationRule().match(context, start),
    (result, right) => {
      const duration = right.synsem.valence.temporal?.durations?.[0];
      expect(duration).toBeDefined();
      expect(result.synsem.valence.temporal?.durations?.[0] === duration, "current duration").toBe(true);
    }, true);
});

it("preserves the current source of a counted cadence", () => {
  check("1 tablet daily", (context, start) => timingLexicalRule().match(context, start), (result, right) => {
    const count = right.synsem.valence.temporal?.countCadences?.[0];
    expect(count).toBeDefined();
    expect(result.synsem.valence.temporal?.countCadences?.[0] === count, "current count").toBe(true);
  });
});
