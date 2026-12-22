import { expect, it, vi } from "vitest";
import "../src/index";
import { selectedActionDescendsFrom, selectedActionOrigin } from "../src/action-origin";
import * as chart from "../src/hpsg/chart";
import { parseHpsgClause, UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { realizesClinicalAmount } from "../src/hpsg/clinical-daughter-domains";
import { registeredNativeDaughter } from "../src/hpsg/daughter-relation";
import type { HpsgDoseFeature, HpsgSign } from "../src/hpsg/signature";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { AdvicePolarity } from "../src/types";
import { eventContext } from "./helpers/event-chart";

it("does not realize an Amount through an independently selected signed or timed sibling", () => {
  const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily after 8 am on Mondays if dizzy.";
  const context = eventContext(tokenize(source), undefined, { locale: "en" }, source);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  type Starts = Parameters<NonNullable<chart.HpsgLexicalClosure<typeof context>["closedCoverage"]>>[1];
  let captured: Starts | undefined;
  const parse = chart.parseHpsgChart;
  const observer = vi.spyOn(chart, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    parse(ctx, grammar, options, { ...closure, closedCoverage(actual, starts, coverage) {
      closure?.closedCoverage?.(actual, starts, coverage);
      if (actual === context) captured = starts.map(row => row?.slice());
    } }, ranks));
  try { parseHpsgClause(context); } finally { observer.mockRestore(); }
  expect(captured).toBeDefined();
  const from = context.tokens.findIndex(t => t.sourceStart === source.indexOf("No alcohol"));
  const until = context.tokens.findIndex(t => t.sourceStart === source.indexOf("on Mondays"));
  expect(from).toBeGreaterThanOrEqual(0); expect(until).toBeGreaterThan(from);
  // Only the actual local negative and competing relative-Clock operands are
  // needed. Every mother below is accepted by the original and compiled rule.
  const cells = new Map<string, HpsgSign[]>();
  const cell = (start: number, end: number) => cells.get(start + ":" + end) ?? [];
  function add(sign: HpsgSign) {
    if (sign.span.start < from || sign.span.end > until) return;
    const key = sign.span.start + ":" + sign.span.end, previous = cells.get(key);
    if (previous) { if (!previous.includes(sign)) previous.push(sign); }
    else cells.set(key, [sign]);
  }
  for (let start = from; start < until; start++) for (const { sign } of captured![start] ?? [])
    if (sign) add(sign);
  const raw: HpsgDoseFeature[] = [], compiled: HpsgDoseFeature[] = [];
  for (let width = 2; width <= until - from; width++) for (let start = from; start + width <= until; start++) {
    const end = start + width;
    for (let cut = start + 1; cut < end; cut++) for (const left of cell(start, cut)) for (const right of cell(cut, end)) {
      const a = UNIFY_ADJACENT.combine(context, left, right);
      const b = registeredNativeDaughter(UNIFY_ADJACENT, context, left, right);
      if (!a || !b) continue;
      add(a); add(b);
      if (a.synsem.head.dose?.actionBinding) raw.push(a.synsem.head.dose);
      if (b.synsem.head.dose?.actionBinding) compiled.push(b.synsem.head.dose);
    }
  }
  for (const doses of [raw, compiled]) {
    let negative: HpsgDoseFeature | undefined, timed: HpsgDoseFeature | undefined;
    for (const a of doses) for (const b of doses) {
      const first = a.actionBinding!, second = b.actionBinding!;
      if (first.frame.polarity !== AdvicePolarity.Negate || second.frame.polarity ||
          first.argument !== second.argument || selectedActionOrigin(first.frame) !== selectedActionOrigin(second.frame) ||
          selectedActionDescendsFrom(first.frame, second.frame) || selectedActionDescendsFrom(second.frame, first.frame)) continue;
      negative = a; timed = b;
    }
    expect(negative).toBeDefined(); expect(timed).toBeDefined();
    // A registered binding for a real opposite reading is not transferable
    // simply because its original argument and numeric quantity are equal.
    expect(realizesClinicalAmount(negative!, { ...negative! })).toBe(true);
    expect(realizesClinicalAmount(timed!, { ...timed! })).toBe(true);
    expect(realizesClinicalAmount(negative!, { ...negative!, actionBinding: timed!.actionBinding })).toBe(false);
    expect(realizesClinicalAmount(timed!, { ...timed!, actionBinding: negative!.actionBinding })).toBe(false);
  }
});
