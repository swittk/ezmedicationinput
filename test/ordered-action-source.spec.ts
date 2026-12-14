import { expect, it } from "vitest";
import { orderedActionMembers, orderedOriginPosition, methodOwnerPosition,
  preserveSelectedActionOrigin, selectActionArguments } from "../src/hpsg/action-binding";
import { selectedActionScope } from "../src/hpsg/action-scope";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

function sourceAction(start: number): AdviceFrame {
  return {
    predicate: { lemma: "use", semanticClass: "administration" },
    args: [{ role: AdviceArgumentRole.Object, text: "cream", span: { start: start + 4, end: start + 9 } }],
    force: AdviceForce.Instruction, sourceText: "use cream", span: { start, end: start + 9 }
  };
}

it.each([2, 4, 8, 16])("preserves exact source owners and order through %s joined Actions", count => {
  const origins: AdviceFrame[] = [], selected: AdviceFrame[] = [];
  for (let i = 0; i < count; i++) {
    const original = sourceAction(i * 20);
    origins.push(original);
    // A selected constructor can narrow its current span. The Method and
    // original occurrence still belong to the full lexical source.
    selected.push(preserveSelectedActionOrigin(original, { ...original,
      span: { start: i * 20 + 4, end: i * 20 + 9 } }));
  }
  let prefix = [selected[0]];
  for (let length = 2; length <= count; length++) {
    prefix = orderedActionMembers(prefix, [selected[length - 1]]);
    expect(prefix).toHaveLength(length);
    for (let index = 0; index < length; index++) {
      expect(prefix[index]).toBe(selected[index]);
      expect(orderedOriginPosition(prefix, origins[index])).toBe(index);
      expect(orderedOriginPosition(prefix, { ...origins[index] })).toBe(-1);
      expect(methodOwnerPosition(prefix, { verb: "use",
        sourceRange: { start: index * 20, end: index * 20 + 3 } })).toBe(index);
      expect(methodOwnerPosition(prefix, { verb: "use",
        sourceRange: { start: index * 20 + 9, end: index * 20 + 10 } })).toBe(-1);
      expect(selectedActionScope(origins[index].args[0].span!, prefix,
        undefined, undefined, origins[index], AdviceArgumentRole.Object).owner).toBe(selected[index]);
    }
    if (length < count) expect(orderedOriginPosition(prefix, origins[length])).toBe(-1);
    const last = selected[length - 1];
    expect(methodOwnerPosition(prefix, { verb: "use", sourceRanges: [
      { start: last.span.start, end: last.span.end }, { start: 0, end: 3 }
    ] })).toBe(0);
  }
  let right = [selected[count - 1]];
  for (let index = count - 2; index >= 0; index--) right = orderedActionMembers([selected[index]], right);
  for (let index = 0; index < count; index++) {
    expect(right[index]).toBe(prefix[index]);
    expect(orderedOriginPosition(right, origins[index])).toBe(index);
  }
});

it("retains exact predecessor selection, independent readings and fresh replacements", () => {
  const first = sourceAction(0), last = sourceAction(20);
  const earlier = selectActionArguments(first, first.args.slice());
  const current = preserveSelectedActionOrigin(earlier, { ...earlier });
  const sibling = preserveSelectedActionOrigin(first, { ...first });
  const actions = orderedActionMembers([current], [last]);
  for (const owner of [first, earlier, current])
    expect(methodOwnerPosition(actions, { verb: "use", actionOwner: owner })).toBe(0);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: sibling })).toBe(-1);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: { ...first } })).toBe(-1);
  const replacement = orderedActionMembers([sibling], [last]);
  expect(methodOwnerPosition(replacement, { verb: "use", actionOwner: earlier })).toBe(-1);
  expect(methodOwnerPosition(replacement, { verb: "use", actionOwner: sibling })).toBe(0);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: earlier })).toBe(0);
  // Without an ordered source certificate, the ordinary caller retains
  // both same-origin alternatives and its first actual owner position.
  expect(methodOwnerPosition([sibling, current, last], { verb: "use", actionOwner: earlier })).toBe(1);
});
