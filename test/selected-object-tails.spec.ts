import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import { emptySynsem, type HpsgInstructionFeature, type HpsgClockDaughter } from "../src/hpsg/signature";
import { unifySynsem, type HpsgUnificationContext } from "../src/hpsg/unification";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";

function selectedObjects(count: number) {
  const actions: AdviceFrame[] = [], rows: HpsgInstructionFeature[] = [];
  const words = "wash small bottle";
  for (let i = 0; i < count; i++) {
    const start = i * (words.length + 2), end = start + words.length;
    actions.push({ force: AdviceForce.Instruction, predicate: { lemma: "wash", semanticClass: "procedure" },
      sourceText: words, span: { start, end },
      args: [{ role: AdviceArgumentRole.Object, text: "small bottle", span: { start: start + 5, end } }] });
    rows.push({ text: "bottle", attachment: "administration", frames: [],
      evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        spans: [{ start: start + 11, end, text: "bottle" }] }] });
  }
  return { actions, rows };
}

function combine(actions: AdviceFrame[], rows: HpsgInstructionFeature[], clocks?: HpsgClockDaughter[]) {
  const left = emptySynsem(), right = emptySynsem();
  left.valence.instructionActions = actions;
  right.valence.instructions = rows;
  if (clocks) right.valence.temporal = { clocks };
  const context: HpsgUnificationContext = nativeUnificationContext({
    normalizeSiteText: (text: string) => text,
    isCompatibleRouteRefinement: () => false
  });
  const result = unifySynsem(left, right, context);
  if (!result) throw new Error("selected Object and its lexical tail must compose");
  return result;
}

describe("selected Object tail attachment", () => {
  it("retains each selected Object without duplicating its lexical tail as another instruction", () => {
    for (const count of [1, 2, 4, 8, 16, 32, 64]) {
      const { actions, rows } = selectedObjects(count);
      const result = combine(actions, rows);
      expect(result.valence.instructions).toBeUndefined();
      expect(result.valence.instructionActions).toHaveLength(count);
      for (let i = 0; i < count; i++) expect(result.valence.instructionActions![i]).toBe(actions[i]);
    }
  });

  it("retains a separate sourced instruction after the selected Object", () => {
    const { actions, rows } = selectedObjects(1);
    const independent: HpsgInstructionFeature = {
      text: "keep dry", attachment: "administration", frames: [],
      evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        spans: [{ start: 19, end: 27, text: "keep dry" }] }]
    };
    const result = combine(actions, [...rows, independent]);
    expect(result.valence.instructions).toHaveLength(1);
    expect(result.valence.instructions![0]).toBe(independent);
  });
  it("keeps a lexical tail separate when a selected Clock occupies the provisional Object", () => {
    const action: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "take", semanticClass: "administration" },
      sourceText: "take at 08:00 with water", span: { start: 0, end: 24 },
      args: [{ role: AdviceArgumentRole.Object, text: "at 08:00 with water", span: { start: 5, end: 24 } }] };
    const row: HpsgInstructionFeature = { text: "water", attachment: "administration", frames: [],
      evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        spans: [{ start: 19, end: 24, text: "water" }] }] };
    const clock: HpsgClockDaughter = { sourceRange: { start: 5, end: 13 }, values: ["08:00"], owner: action };
    expect(combine([action], [row], [clock]).valence.instructions).toEqual([row]);
  });

  it("requires the Clock's actual owner or an unowned selected Clock", () => {
    const action: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "take", semanticClass: "administration" },
      sourceText: "take at 08:00 with water", span: { start: 0, end: 24 },
      args: [{ role: AdviceArgumentRole.Object, text: "at 08:00 with water", span: { start: 5, end: 24 } }] };
    const separate = selectedObjects(1).actions[0];
    const row: HpsgInstructionFeature = { text: "water", attachment: "administration", frames: [],
      evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        spans: [{ start: 19, end: 24, text: "water" }] }] };
    const clock: HpsgClockDaughter = { sourceRange: { start: 5, end: 13 }, values: ["08:00"] };
    expect(combine([action], [row], [clock]).valence.instructions).toEqual([row]);
    expect(combine([action], [row], [{ ...clock, owner: separate }]).valence.instructions).toBeUndefined();
  });

});
