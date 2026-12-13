import { expect, it } from "vitest";
import { AdviceArgumentRole as Role, AdviceForce, AdvicePolarity, AdviceRelation, FhirDayOfWeek,
  type AdviceFrame } from "../src/types";
import { tokenize } from "../src/parser";
import { displacedProcedureSchedule } from "../src/hpsg/unification";
import type { HpsgClosedInstructionCondition, HpsgInstructionCoordination, HpsgScheduleConstraintDaughter,
  HpsgSynsem } from "../src/hpsg/signature";

const empty = { tokens: [] };
function observe(end: number): AdviceFrame {
  const span = { start: end - 1, end };
  return { span, predicate: { lemma: "observe", semanticClass: "observe" }, force: AdviceForce.Sequence,
    args: [{ role: Role.Object, text: "fever", span }], sourceText: "observe" };
}
function guard(frame: AdviceFrame, start: number): HpsgClosedInstructionCondition {
  return { text: "if needed", relation: AdviceRelation.If, sourceStart: start, sourceEnd: start + 1,
    frames: [frame], targetStart: frame.span.start, targetEnd: frame.span.end };
}

it("does not chain need markers or skip intervening text to bind a procedure count", () => {
  const action = observe(1);
  const count = { value: { count: 1 }, sourceRange: { start: 4, end: 5 } };
  function applies(text: string, ...positions: number[]) {
    const row: HpsgSynsem = { head: { schedule: count.value }, cont: {}, valence: {
      instructionActions: [action], temporal: { constraints: [count] },
      instructionConditionAntecedents: positions.map(p => guard(action, p))
    } };
    return displacedProcedureSchedule(empty, empty, row, { sourceText: (a, b) => text.slice(a, b) });
  }
  expect(applies("a   b")).toBe(true);
  expect(applies("a x b", 2)).toBe(true);
  expect(applies("a,x b", 2)).toBe(false);
  expect(applies("axy b", 1, 2)).toBe(false);
});

it.each([1, 2, 4, 8, 16, 32])("indexes disjoint count, guard and weekday sources of width %d", n => {
  let reads = 0, gaps = 0, edges = 0;
  const actions: AdviceFrame[] = [], guards: HpsgClosedInstructionCondition[] = [];
  const constraints: HpsgScheduleConstraintDaughter[] = [], links: HpsgInstructionCoordination[] = [];
  const row: HpsgSynsem = { head: { schedule: {} }, cont: {}, valence: { instructionActions: actions,
    temporal: { constraints }, instructionConditionAntecedents: guards, instructionCoordinations: links } };
  const text = "x".repeat(12 * n);
  for (let i = 0; i < n; i++) {
    const frame = observe(2 * i + 1), start = 2 * n + 2 * i;
    actions.push(frame);
    guards.push({ ...guard(frame, start), get sourceStart() { reads++; return start; } });
    constraints.push({ value: { count: 1 }, sourceRange: { start: 5 * n + i, end: 5 * n + i + 1 } });
    const span = { start: 3 * n + i, end: 3 * n + i + 1 };
    const stop: AdviceFrame = { span, predicate: { lemma: "take" }, sourceText: "hold",
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      args: [{ role: Role.Time, text: "daily", authoredPhrase: true, span }] };
    actions.push(stop);
    links.push({ get left() { edges++; return stop; }, right: frame, coordination: "conjunction",
      sourceRange: { start: span.end, end: span.end + 1 } });
    constraints.push({ value: { dayOfWeek: [FhirDayOfWeek.Friday] },
      sourceRange: { start: 7 * n + i, end: 7 * n + i + 1 } });
  }
  const blocker = { tokens: [{ ...tokenize("and")[0], sourceStart: 6 * n, sourceEnd: 6 * n + 1 }] };
  expect(displacedProcedureSchedule(empty, blocker, row, {
    sourceText(a, b) { gaps += b - a; return text.slice(a, b); }
  })).toBe(false);
  expect(reads).toBeLessThanOrEqual(n);
  expect(gaps).toBeLessThanOrEqual(text.length);
  expect(edges).toBeGreaterThanOrEqual(n);
  expect(edges).toBeLessThanOrEqual(3 * n);
  expect(displacedProcedureSchedule(empty, empty, row, {})).toBe(true);
  links[0].sourceRange = { start: 10 * n, end: 10 * n + 1 };
  expect(displacedProcedureSchedule(empty, blocker, row, {})).toBe(true);
});
