import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceArgument } from "../src/types";
import { selectedInstructionCondition } from "../src/hpsg/action-scope";
import { nonlocalConditionTarget, selectedFinalArgumentPeriod } from "../src/hpsg/condition-source";
import { lexicalSign } from "../src/hpsg/signature";

it("shares delimiter ownership between admission and actual condition selection", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const source = "If fever take " + "08:00 น. ".repeat(n) + "daily";
    const all = tokenize(source), tokens = all.slice(2);
    const guard = lexicalSign({ type: "instruction-sign", rule: "guard", tokens: all.slice(0, 2),
      synsem: { head: {}, cont: {}, valence: { instructionCondition: {
        relation: AdviceRelation.If, text: "fever", sourceStart: 0, sourceEnd: all[1].sourceEnd,
        predicate: { role: AdviceArgumentRole.Condition, text: "fever" }
      } } } });
    let reads = 0;
    const ranges = [];
    for (let i = 2; i < tokens.length; i++) if (tokens[i].original === ".") {
      const start = tokens[i - 2].sourceStart;
      ranges.push({ get start() { reads++; return start; }, end: tokens[i].sourceEnd });
    }
    expect(ranges).toHaveLength(n);
    const clocks = ranges.map(sourceRange => ({ sourceRange, values: ["08:00:00"] })).reverse();
    for (const missing of [false, true]) {
      const sign = lexicalSign({ type: "schedule-sign", rule: "clock", tokens,
        synsem: { head: {}, cont: {}, valence: { temporal: { clocks: missing ? clocks.slice(1) : clocks } } } });
      reads = 0;
      expect(nonlocalConditionTarget(sign)).toBe(missing);
      expect(reads).toBeLessThanOrEqual(2 * n);
    }
    const args: AdviceArgument[] = ranges.map(span => ({
      role: AdviceArgumentRole.Time, text: "08:00 น.", authoredPhrase: true, span
    }));
    const sign = lexicalSign({ type: "instruction-sign", rule: "action", tokens,
      synsem: { head: {}, cont: {}, valence: { instructionActions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "take", semanticClass: "administration" },
        sourceText: source.slice(tokens[0].sourceStart), args, span: { start: tokens[0].sourceStart, end: source.length }
      }] } } });
    reads = 0;
    expect(nonlocalConditionTarget(sign)).toBe(false);
    expect(selectedInstructionCondition(guard, sign, undefined, all)?.targetEnd).toBe(source.length);
    expect(reads).toBeLessThanOrEqual(3 * n);
  }
});

it("keeps action-final amount permission distinct from ordinary interior and temporal coverage", () => {
  const tokens = tokenize("take 5 mL. daily"), dot = tokens.findIndex(t => t.original === ".");
  const end = tokens[dot].sourceEnd, stop = tokens[dot + 1].sourceEnd;
  function dose(unit: string, actionEnd: number) {
    return lexicalSign({ type: "instruction-sign", rule: "amount", tokens,
      synsem: { head: {}, cont: {}, valence: { instructionActions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "take" }, sourceText: "take 5 mL.",
        span: { start: 0, end: actionEnd }, args: [{ role: AdviceArgumentRole.Amount, text: "5 mL.",
          quantity: { unit }, span: { start: tokens[1].sourceStart, end } }]
      }] } } });
  }
  const amount = dose("mL", end);
  expect(nonlocalConditionTarget(amount)).toBe(false);
  expect(nonlocalConditionTarget(amount, stop, false)).toBe(true);
  expect(nonlocalConditionTarget(amount, end, false)).toBe(false);
  expect(nonlocalConditionTarget(dose("mL", stop), stop, false)).toBe(false);
  expect(nonlocalConditionTarget(dose("mg", stop))).toBe(true);
  const temporal = lexicalSign({ type: "dose-sign", rule: "dose", tokens: tokens.slice(0, dot + 1),
    synsem: { head: {}, cont: {}, valence: { temporal: { doseRanges: [{ start: 0, end }] } } } });
  expect(selectedFinalArgumentPeriod(temporal)).toBe(false);
});
