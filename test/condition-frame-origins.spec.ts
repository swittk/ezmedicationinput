import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { emptySynsem, lexicalSign, type HpsgConditionFeature } from "../src/hpsg/signature";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { combineSigns } from "../src/hpsg/unification";
import { selectHpsgConstruction } from "../src/hpsg/constructions";

function selectedCondition(count: number, alternatives = false) {
  const prefix = "if irritation, ", words = "wash small bottle";
  const source = prefix + new Array<string>(count).fill(words).join(" and ");
  const original: AdviceFrame[] = [], current: AdviceFrame[] = [], frames: AdviceFrame[] = [];
  for (let i = 0; i < count; i++) {
    const start = prefix.length + i * (words.length + 5), end = start + words.length;
    const frame: AdviceFrame = {
      force: AdviceForce.Instruction, predicate: { lemma: "wash", semanticClass: "procedure" },
      span: { start, end }, sourceText: words,
      args: [{ role: AdviceArgumentRole.Object, text: "small bottle", span: { start: start + 5, end } }]
    };
    original.push(frame);
    const selected = preserveSelectedActionOrigin(frame, {
      ...frame, args: [{ ...frame.args[0], normalized: "small bottle" }]
    });
    current.push(selected);
    frames.push(selected);
    if (alternatives) frames.push(preserveSelectedActionOrigin(frame, {
      ...frame, args: [{ ...frame.args[0], normalized: "bottle" }]
    }));
  }
  const condition: HpsgConditionFeature = {
    relation: AdviceRelation.If, text: "irritation", fullText: "if irritation",
    sourceStart: 0, sourceEnd: 13, targetStart: prefix.length, targetEnd: source.length,
    safety: false, frames
  };
  const tokens = tokenize(source), conditionSynsem = emptySynsem(), targetSynsem = emptySynsem();
  conditionSynsem.cont.condition = condition;
  targetSynsem.valence.instructionActions = original;
  targetSynsem.nonlocal!.scopeRequirements = [condition];
  const left = lexicalSign({ type: "conditional-sign", rule: "hpsg.lex.condition",
    tokens: tokens.filter(token => token.sourceEnd <= condition.sourceEnd), synsem: conditionSynsem });
  const right = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction",
    tokens: tokens.filter(token => token.sourceStart >= condition.targetStart), synsem: targetSynsem });
  const context = nativeUnificationContext({
    sourceTokens: tokens, sourceText: (start: number, end: number) => source.slice(start, end),
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
  });
  return { current, frames, left, right, context };
}

it("carries each condition's selected reading through the actual scope construction", () => {
  for (const count of [1, 2, 4, 8, 16, 32]) {
    const { current, left, right, context } = selectedCondition(count);
    const result = combineSigns(left, right, context, "hpsg.cx.condition.scope");
    const condition = result?.synsem.cont.scopedAdministrations?.[0].condition;
    expect(condition?.frames).toHaveLength(count);
    for (let i = 0; i < count; i++) expect(condition!.frames[i]).toBe(current[i]);
    expect(result!.fs.features.LEFT_DTR).toBe(left.fs);
    expect(result!.fs.features.RIGHT_DTR).toBe(right.fs);
  }
});

it("keeps the existing first-reading order when an origin has multiple selected readings", () => {
  const { current, frames, left, right, context } = selectedCondition(16, true);
  const result = combineSigns(left, right, context, "hpsg.cx.condition.scope");
  const condition = result?.synsem.cont.scopedAdministrations?.[0].condition;
  expect(condition?.frames).toHaveLength(frames.length);
  for (let i = 0; i < frames.length; i++) expect(condition!.frames[i]).toBe(current[Math.floor(i / 2)]);
});


it("requires an owned inner antecedent to contain each complete outside token", () => {
  const source = "if stable, if awake, wash bottle";
  const tokens = tokenize(source), targetStart = source.indexOf("wash"), innerStart = source.indexOf("if awake");
  const frame: AdviceFrame = {
    force: AdviceForce.Instruction, predicate: { lemma: "wash", semanticClass: "procedure" },
    span: { start: targetStart, end: source.length }, sourceText: "wash bottle", args: []
  };
  const selected = preserveSelectedActionOrigin(frame, { ...frame, sourceText: "wash the bottle" });
  const condition: HpsgConditionFeature = {
    relation: AdviceRelation.If, text: "stable", fullText: "if stable",
    sourceStart: 0, sourceEnd: source.indexOf(","), targetStart, targetEnd: source.length,
    safety: false, frames: [selected]
  };
  const inner: HpsgConditionFeature = { ...condition, text: "awake", fullText: "if awake",
    sourceStart: innerStart, sourceEnd: source.lastIndexOf(","), frames: [frame] };
  const conditionSynsem = emptySynsem();
  conditionSynsem.cont.condition = condition;
  const left = lexicalSign({ type: "conditional-sign", rule: "hpsg.lex.condition",
    tokens: tokens.filter(token => token.sourceEnd <= condition.sourceEnd), synsem: conditionSynsem });
  const unrelated = { ...frame };
  const split = source.indexOf("awake") + 2;
  const cases: { scopes: HpsgConditionFeature[]; actions: AdviceFrame[]; accepted: boolean }[] = [
    { scopes: [inner], actions: [frame], accepted: true },
    { scopes: [inner, inner], actions: [selected], accepted: true },
    { scopes: [], actions: [frame], accepted: false },
    { scopes: [{ ...inner, frames: [] }], actions: [frame], accepted: false },
    { scopes: [{ ...inner, frames: [unrelated] }], actions: [frame], accepted: false },
    { scopes: [inner], actions: [unrelated], accepted: false },
    { scopes: [{ ...inner, targetStart: targetStart - 1 }], actions: [frame], accepted: false },
    { scopes: [{ ...inner, sourceEnd: split }, { ...inner, sourceStart: split }],
      actions: [frame], accepted: false }
  ];
  for (const { scopes, actions, accepted } of cases) {
    const target = emptySynsem();
    target.valence.instructionActions = actions;
    target.cont.scopedAdministrations = scopes.map(condition => ({ condition, head: {} }));
    const right = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction",
      tokens: tokens.filter(token => token.sourceStart >= innerStart), synsem: target });
    expect(selectHpsgConstruction(left, right)?.construction.operation === "scope").toBe(accepted);
  }
});
