import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { composeInstructionRelations, prepareInstructionRelationView } from "../src/hpsg/instruction-relations";
import { lexicalSign, type HpsgSynsem, type HpsgInstructionRelationMarker } from "../src/hpsg/signature";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";

function fixture() {
  const source = "rinse then apply at bedtime";
  const tokens = tokenize(source);
  const rinse: AdviceFrame = {
    predicate: { lemma: "rinse", semanticClass: "wash" }, args: [],
    force: AdviceForce.Sequence, sourceText: "rinse", span: { start: 0, end: 5 }
  };
  const apply: AdviceFrame = {
    predicate: { lemma: "apply", semanticClass: "apply" }, args: [],
    force: AdviceForce.Sequence, sourceText: "apply", span: { start: 11, end: 16 }
  };
  const marker: HpsgInstructionRelationMarker = {
    kind: AdviceRelation.Then, sourceRange: { start: 6, end: 10 }
  };
  const complete = (frame: AdviceFrame) => preserveSelectedActionOrigin(frame, {
    ...frame, sourceText: source.slice(frame.span.start),
    span: { start: frame.span.start, end: source.length },
    args: [{ role: AdviceArgumentRole.Time, text: "bedtime", span: { start: 19, end: 26 } }]
  });
  const sign = (frame: AdviceFrame, first: boolean) => lexicalSign({
    type: "instruction-sign", rule: "hpsg.lex.instruction",
    tokens: first ? tokens.slice(0, 2) : tokens.slice(2),
    synsem: { head: {}, valence: { instructionActions: [frame] }, cont: first ? { instructionRelationMarkers: [marker] } : {} }
  });
  return { rinse, apply, marker, complete, sign };
}

for (const native of [false, true]) {
  const publish = (f: ReturnType<typeof fixture>, from: AdviceFrame, to: AdviceFrame, actions: AdviceFrame[]) => {
    const left = f.sign(from, true), right = f.sign(to, false);
    const inherited = { instructionRelationMarkers: [f.marker] };
    const synsem: HpsgSynsem = { head: {}, valence: { instructionActions: actions }, cont: inherited };
    const view = native ? prepareInstructionRelationView(left, right, synsem, inherited) : undefined;
    if (native) expect(view).toBeTruthy();
    const output = native ? view!.materialize(synsem) : composeInstructionRelations(left, right, synsem, inherited)!;
    expect(output.cont.instructionRelationMarkers).toBeUndefined();
    expect(output.cont.instructionRelations).toHaveLength(1);
    return output.cont.instructionRelations![0];
  };

  it("publishes both actual completed Action endpoints while retaining authored ranges (native " + native + ")", () => {
    const f = fixture();
    const currentRinse = preserveSelectedActionOrigin(f.rinse, { ...f.rinse });
    const currentApply = f.complete(f.apply);
    const edge = publish(f, f.rinse, f.apply, [currentRinse, currentApply]);
    expect(edge.from.action).toBe(currentRinse);
    expect(edge.to.action).toBe(currentApply);
    expect(edge.from.sourceRange).toBe(f.rinse.span);
    expect(edge.to.sourceRange).toBe(f.apply.span);
    expect(edge.sourceRange).toBe(f.marker.sourceRange);
    expect(edge.kind).toBe(AdviceRelation.Then);
  });

  it("keeps an independent sibling reading despite its shared origin (native " + native + ")", () => {
    const f = fixture(), daughter = f.complete(f.apply);
    const independent = preserveSelectedActionOrigin(f.apply, { ...f.apply, args: [] });
    const edge = publish(f, f.rinse, daughter, [f.rinse, independent]);
    expect(edge.to.action).toBe(daughter);
    expect(edge.to.sourceRange).toBe(f.apply.span);
  });

  it("does not choose between two actual descendants of an endpoint (native " + native + ")", () => {
    const f = fixture(), first = f.complete(f.apply), second = f.complete(f.apply);
    const edge = publish(f, f.rinse, f.apply, [f.rinse, first, second]);
    expect(edge.to.action).toBe(f.apply);
    expect(edge.to.sourceRange).toBe(f.apply.span);
  });

  it("gives an explicitly retained endpoint precedence over its descendants (native " + native + ")", () => {
    const f = fixture(), descendant = f.complete(f.apply);
    const edge = publish(f, f.rinse, f.apply, [f.rinse, descendant, f.apply]);
    expect(edge.to.action).toBe(f.apply);
  });
}

it("keeps shared endpoint aliases for the existing overt-sequencer refusal", () => {
  const source = "rinse after breakfast then apply at bedtime", tokens = tokenize(source);
  const rinse: AdviceFrame = { predicate: { lemma: "rinse", semanticClass: "wash" }, args: [],
    force: AdviceForce.Sequence, sourceText: "rinse", span: { start: 0, end: 5 } };
  const apply: AdviceFrame = { predicate: { lemma: "apply", semanticClass: "apply" }, args: [],
    force: AdviceForce.Sequence, sourceText: "apply", span: { start: 27, end: 32 } };
  const current = preserveSelectedActionOrigin(apply, { ...apply,
    span: { start: 27, end: 43 }, sourceText: source.slice(27),
    args: [{ role: AdviceArgumentRole.Time, text: "bedtime", span: { start: 36, end: 43 } }] });
  const inherited = { instructionRelationMarkers: [
    { kind: AdviceRelation.After, sourceRange: { start: 6, end: 11 } },
    { kind: AdviceRelation.Then, sourceRange: { start: 22, end: 26 } }
  ] };
  const left = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction", tokens: tokens.slice(0, 4),
    synsem: { head: {}, valence: { instructionActions: [rinse] }, cont: inherited } });
  const right = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction", tokens: tokens.slice(4),
    synsem: { head: {}, valence: { instructionActions: [apply] }, cont: {} } });
  const synsem: HpsgSynsem = { head: {}, valence: { instructionActions: [rinse, current] }, cont: inherited };
  // Both unresolved markers cannot select this same following Action.
  expect(composeInstructionRelations(left, right, synsem, inherited)).toBeUndefined();
});
