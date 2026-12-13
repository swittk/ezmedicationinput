import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { emptySynsem, lexicalSign } from "../src/hpsg/signature";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { orderedRightOperands, sharedDaughterViews } from "../src/hpsg/selected-operands";

it("shares a phase reading while retaining rank, distinct times and the actual winning proof", () => {
  const tokens = tokenize("take morning");
  const head = () => lexicalSign({ type: "method-sign", rule: "phase.action",
    tokens: [tokens[0]], synsem: emptySynsem() });
  function time(hour: string, score = 1) {
    const synsem = emptySynsem();
    synsem.head.schedule = { timeOfDay: [hour] };
    return lexicalSign({ type: "schedule-sign", rule: "phase.time", tokens: [tokens[1]], synsem, score });
  }
  for (const width of [1, 2, 4, 8, 16, 32]) {
    const calls: number[] = [], supports = new Set<object>(), readings = new Set<object>();
    const plan = orderedRightOperands({
      id: "test.phase.receipt", admission: "join",
      daughterPorts: () => nativeDaughterPorts(undefined, true),
      daughterRelation: () => ({
        left: s => s.span.end, right: s => s.span.start, admits: (a, b) => a === b
      }),
      combine(_ctx, _left, right, _admit, key) {
        calls.push(right.score);
        supports.add(key!);
        readings.add(key!.meaning!);
        return right;
      }
    }, undefined, "port");
    const left = Array.from({ length: width }, () => ({ sign: head() }));
    const right = Array.from({ length: width }, () => ({ sign: time("08:00:00") }));
    const later = time("20:00:00"), winner = time("08:00:00", 2);
    right.push({ sign: later }, { sign: winner });
    const values = sharedDaughterViews(right.map(row => row.sign), [plan.left, plan.right]);
    expect(values.length).toBe(3);
    expect(values[0]).toBe(right[0].sign);
    expect(values[1]).toBe(later);
    expect(values[2]).toBe(winner);
    for (const a of plan.representatives(left, true)) for (const b of plan(a.sign, right))
      expect(plan.combine(a.sign, b.sign)).toBe(b.sign);
    expect(calls).toEqual([1, 1, 2]);
    expect(supports.size).toBe(3);
    expect(readings.size).toBe(2);
    expect(plan(winner, left, true).map(operand => operand.count)).toEqual([width]);
  }
});
