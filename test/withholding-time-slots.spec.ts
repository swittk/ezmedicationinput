import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgSelectedScheduleDaughter } from "../src/hpsg/signature";
import { pendingMedicationCalendarTarget } from "../src/hpsg/unification";
import { actionDirectiveDaughters } from "../src/hpsg/action-directives";

const tokens = tokenize("hold mon and take");
const time = { start: 5, end: 8 }, link = { start: 9, end: 12 };
function slot(start: number, end: number, ...tokenIndices: number[]): HpsgSelectedScheduleDaughter {
  return { role: "administration-schedule", span: { start: 1, end: 2 }, sourceRange: { start, end }, tokenIndices };
}
function pair(slots: HpsgSelectedScheduleDaughter[], frames: AdviceFrame[]) {
  const frame: AdviceFrame = { span: { start: 13, end: 17 }, args: [],
    force: AdviceForce.Instruction, sourceText: "take", predicate: { lemma: "take" } };
  const left = lexicalSign({ type: "instruction-sign", rule: "hold", score: 1,
    tokens: [tokens[0], tokens[2]], selectedScheduleDaughters: slots, synsem: {
      head: {}, cont: { coordinationMarker: { coordination: "conjunction", sourceRange: link } },
      valence: { instructionActions: frames,
        instructionDirectives: frames.map(f => ({ head: { start: 0, end: 4 }, frame: f, explicit: true })),
        instructionWithholding: frames.map(f => ({ frame: f, target: { dose: { value: 1 } } })) }
    } });
  const right = lexicalSign({ type: "instruction-sign", rule: "take", score: 1, tokens: [tokens[3]],
    synsem: { head: { method: { verb: "take", sourceRange: frame.span } }, cont: {}, valence: {
      instructionActions: [frame], instructionDirectives: [{ frame, head: frame.span, explicit: true }]
    } } });
  const joined = () => actionDirectiveDaughters(left, right, left.synsem, right.synsem, true,
    { normalizeSiteText: text => text, isCompatibleRouteRefinement: () => false,
      sourceText: (start, end) => "hold mon and take".slice(start, end) });
  return { left, right, joined };
}

function hold(): AdviceFrame {
  return { span: { start: 0, end: 8 }, polarity: AdvicePolarity.Negate,
    args: [{ role: AdviceArgumentRole.Time, text: "mon", span: time }],
    force: AdviceForce.Warning, sourceText: "hold mon", predicate: { lemma: "hold" } };
}

it("keeps the first-token obligation distinct from a complete missing slot", () => {
  for (const [slots, pending, coordinated] of [
    [[slot(6, 8, 1), slot(4, 7, 1)], false, false],
    [[slot(6, 8, 1), slot(4, 8, 1)], true, true],
    [[slot(4, 8, 1), slot(6, 8, 1)], true, true],
    [[slot(5, 8, 0)], false, false],
    [[slot(5, 8, 1, 2)], true, false]
  ] as const) {
    const { left, right, joined } = pair([...slots], [hold()]);
    expect(pendingMedicationCalendarTarget(left)).toBe(false);
    expect(pendingMedicationCalendarTarget(left, right)).toBe(pending);
    expect(Boolean(joined())).toBe(coordinated);
  }
});

it("accepts a qualifying link on either side and checks its full source", () => {
  const { left, right } = pair([slot(5, 8, 1)], [hold()]);
  left.synsem.cont.coordinationMarker = undefined;
  const then = { kind: AdviceRelation.Then, sourceRange: link };
  right.synsem.cont.instructionRelationMarkers = [
    { ...then, sourceRange: { start: 7, end: 9 } }, { ...then, sourceRange: { start: 10, end: 14 } }
  ];
  expect(pendingMedicationCalendarTarget(left, right)).toBe(false);
  right.synsem.cont.instructionRelationMarkers = [then, ...right.synsem.cont.instructionRelationMarkers];
  expect(pendingMedicationCalendarTarget(left, right)).toBe(true);
});

it("tests actual Time incidences once even on complete refusal", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    let reads = 0;
    const frames: AdviceFrame[] = [], slots: HpsgSelectedScheduleDaughter[] = [];
    for (let i = 0; i < n; i++) {
      const f = hold();
      frames.push({ ...f, get args() { reads++; return f.args; } });
      slots.push(slot(6, 8, 1));
    }
    const { left, right, joined } = pair(slots, frames);
    reads = 0;
    expect(pendingMedicationCalendarTarget(left, right)).toBe(false);
    expect(reads).toBeLessThanOrEqual(n);
    reads = 0;
    expect(joined()).toBeUndefined();
    expect(reads).toBeLessThanOrEqual(n);
  }
});
