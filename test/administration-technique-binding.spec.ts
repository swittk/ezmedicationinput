import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { composeAdministrationTechnique, composeIndependentActionTechnique,
  composeIndependentActionTechniquePayload, independentActionTechnique,
  independentActionTechniqueBinding } from "../src/hpsg/administration-technique";

// These are native technique primitive operands. The registered complete
// producer/current-query regression lives in native-independent-technique-current.
function operands(leftWords: string[], rightWords: string[]) {
  const words = leftWords.concat(rightWords), tokens = tokenize(words.join(" and "));
  const leaves: HpsgSign[] = [];
  for (let i = 0; i < words.length; i++) {
    const token = tokens[2 * i];
    const frame: AdviceFrame = { predicate: { lemma: words[i] }, args: [], force: AdviceForce.Sequence,
      span: { start: token.sourceStart, end: token.sourceEnd }, sourceText: words[i] };
    leaves.push(lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction", tokens: [token],
      synsem: { head: {}, valence: { instructionActions: [frame], instructionDirectives: [{ frame, head: frame.span }] },
        cont: { clauseKind: "administration" } } }));
  }
  function group(start: number, end: number): HpsgSign {
    let left = leaves[start];
    for (let i = start + 1; i < end; i++) {
      const right = leaves[i], synsem = composeAdministrationTechnique(left, right, joined(left, right));
      left = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction",
        tokens: tokens.slice(start * 2, i * 2 + 1), synsem });
    }
    return left;
  }
  return { left: group(0, leftWords.length), right: group(leftWords.length, words.length) };
}

function joined(left: HpsgSign, right: HpsgSign, selected?: AdviceFrame[]): HpsgSynsem {
  const a = left.synsem.valence.instructionActions!, b = right.synsem.valence.instructionActions!;
  const boundary = { left: a[a.length - 1], right: b[0], coordination: "conjunction" as const,
    sourceRange: { start: a[a.length - 1].span.end, end: b[0].span.start } };
  return { head: {}, valence: { instructionActions: selected ?? a.concat(b),
    instructionDirectives: left.synsem.valence.instructionDirectives!.concat(right.synsem.valence.instructionDirectives!),
    instructionCoordinations: (left.synsem.valence.instructionCoordinations ?? []).concat([boundary],
      right.synsem.valence.instructionCoordinations ?? []) },
    cont: { clauseKind: "administration", administrationTechnique:
      left.synsem.cont.administrationTechnique ?? right.synsem.cont.administrationTechnique } };
}

it.each([
  { name: "left path presence when its current head is qualified", left: ["swish", "wait"], right: ["wait", "spit"],
    qualify: 0, tablet: -1, result: "none" },
  { name: "replacement of a qualified interior complement", left: ["swish", "spit", "wait"], right: ["spit"],
    qualify: 1, tablet: -1, result: "replace" },
  { name: "retained path with an interior tablet argument", left: ["swish", "spit", "wait"], right: ["clean"],
    qualify: -1, tablet: 0, result: "retain" },
  { name: "qualification of the new crossing owner", left: ["wait"], right: ["spit"],
    qualify: 0, tablet: -1, result: "none" },
  { name: "tablet presence on the new crossing owner", left: ["wait"], right: ["spit"],
    qualify: -1, tablet: 0, result: "none" }
])("preserves $name through actual current-owner observation", ({ left: l, right: r, qualify, tablet, result }) => {
  const { left, right } = operands(l, r), source = joined(left, right).valence.instructionActions!;
  const selected: AdviceFrame[] = [];
  for (let i = 0; i < source.length; i++) {
    const frame = source[i];
    selected.push(i !== qualify && i !== tablet ? frame : preserveSelectedActionOrigin(frame, { ...frame,
      ...(i === qualify ? { relation: AdviceRelation.Before } : {}),
      args: i === tablet ? [...frame.args, { role: AdviceArgumentRole.Amount, text: "tablet", conceptId: "medication-tablet" }] : frame.args }));
  }
  const ls = { ...left.synsem, valence: { ...left.synsem.valence, instructionActions: selected.slice(0, l.length) } };
  const rs = { ...right.synsem, valence: { ...right.synsem.valence, instructionActions: selected.slice(l.length) } };
  const a = independentActionTechniqueBinding(left.synsem, ls)!, b = independentActionTechniqueBinding(right.synsem, rs)!;
  const actual = composeAdministrationTechnique(left, right, joined(left, right, selected));
  const predicted = composeIndependentActionTechnique(a, b, l.length, r.length);
  expect(predicted).toEqual(independentActionTechnique(actual));
  const path = composeIndependentActionTechniquePayload(a, b, selected[l.length - 1], selected[l.length],
    left.synsem.cont.administrationTechnique, right.synsem.cont.administrationTechnique);
  const expected = actual.cont.administrationTechnique;
  expect(path?.kind).toBe(expected?.kind);
  expect(path?.head).toBe(expected?.head);
  expect(path?.complement).toBe(expected?.complement);
  expect(path?.continuation).toBe(expected?.continuation);
  if (result === "none") expect(path).toBeUndefined();
  if (result === "retain") expect(path).toBe(left.synsem.cont.administrationTechnique);
  if (result === "replace") {
    expect(a.value?.complementUnqualified).toBe(false);
    expect(path?.kind).toBe("swish-spit");
    expect(path?.head).toBe(source[0]);
    expect(path?.complement).toBe(source[source.length - 1]);
    expect(path?.continuation).toBeUndefined();
  }
});
