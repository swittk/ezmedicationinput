import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { actionDirectiveDaughters } from "../src/hpsg/action-directives";
import { lexicalSign } from "../src/hpsg/signature";
import { AdviceForce, type AdviceFrame } from "../src/types";
import { emptySynsem, type HpsgInstructionFeature } from "../src/hpsg/signature";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { unifySynsem } from "../src/hpsg/unification";

function combine(leftRows: HpsgInstructionFeature[], rightRows: HpsgInstructionFeature[]) {
  const left = emptySynsem(), right = emptySynsem();
  left.valence.instructions = leftRows;
  right.valence.instructions = rightRows;
  const value = unifySynsem(left, right, nativeUnificationContext({
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
  }));
  if (!value?.valence.instructions) throw new Error("Instruction sources must retain their selected rows");
  return value.valence.instructions;
}

function instruction(start: number, end: number, source: string): HpsgInstructionFeature {
  const frame: AdviceFrame = { force: AdviceForce.Instruction,
    predicate: { lemma: "rinse", semanticClass: "procedure" }, args: [],
    span: { start, end }, sourceText: source.slice(start, end) };
  return { text: "rinse", frames: [frame], i18n: { en: "rinse", th: "บ้วน" },
    evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
      spans: [{ start, end, text: source.slice(start, end) }] }] };
}

it.each([2, 4, 8, 16])("retains every original instruction row across %s ordered prefixes", count => {
  const source = new Array<string>(count).fill("rinse").join(" and ");
  const rows: HpsgInstructionFeature[] = [];
  for (let i = 0; i < count; i++) rows.push(instruction(i * 10, i * 10 + 5, source));
  let left = [rows[0]];
  for (let size = 2; size <= count; size++) {
    left = combine(left, [rows[size - 1]]);
    expect(left).toHaveLength(size);
    for (let index = 0; index < size; index++) expect(left[index]).toBe(rows[index]);
  }
  let right = [rows[count - 1]];
  for (let index = count - 2; index >= 0; index--) right = combine([rows[index]], right);
  expect(right).toHaveLength(count);
  for (let index = 0; index < count; index++) expect(right[index]).toBe(rows[index]);
});

it("retains all nested row sources and applies a later exact occurrence replacement", () => {
  const source = "rinse and dry; rinse and dry";
  const first = instruction(0, 13, source), last = instruction(15, 28, source);
  first.frames = [instruction(10, 13, source).frames![0], first.frames![0]];
  const joined = combine([first], [last]);
  expect(joined[0]).toBe(first);
  expect(joined[1]).toBe(last);
  const richer: HpsgInstructionFeature = { ...last, text: "Rinse", frames: [
    { ...last.frames![0], predicate: { ...last.frames![0].predicate, display: "Rinse" } }
  ] };
  const replaced = combine(joined, [richer]);
  expect(replaced).toHaveLength(2);
  expect(replaced[0]).toBe(first);
  expect(replaced[1]).toBe(richer);
  // Refinement creates a new selection. Earlier immutable prefixes keep
  // the original row and its exact source/evidence object.
  expect(joined[1]).toBe(last);
});


it.each([true, false])("keeps selected rows and their owners through native=%s directive scoping", native => {
  const source = "rinse and dry", tokens = tokenize(source);
  const first = instruction(0, 5, source), last = instruction(10, 13, source);
  last.text = "dry";
  last.frames![0].predicate = { lemma: "dry", semanticClass: "procedure" };
  const firstAction = first.frames![0], lastAction = last.frames![0];
  const leftRows = [first], rightRows = [last];
  const left = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction", tokens: [tokens[0]],
    synsem: { head: {}, cont: {}, valence: {
      instructionActions: [firstAction], instructions: leftRows,
      instructionDirectives: [{ frame: firstAction, head: firstAction.span }]
    } } });
  const right = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction", tokens: tokens.slice(1),
    synsem: { head: {}, cont: {
      coordinationMarker: { coordination: "conjunction", sourceRange: { start: 6, end: 9 } }
    }, valence: {
      instructionActions: [lastAction], instructions: rightRows,
      instructionDirectives: [{ frame: lastAction, head: lastAction.span }]
    } } });
  const context = nativeUnificationContext({
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false,
    sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
  });
  const selected = actionDirectiveDaughters(left, right, left.synsem, right.synsem, true, context, native);
  expect(selected).toBeTruthy();
  for (const [actual, original] of [
    [selected!.left.valence.instructions!, leftRows],
    [selected!.right.valence.instructions!, rightRows]
  ]) {
    expect(actual[0]).toBe(original[0]);
    expect(actual[0].frames).toBe(original[0].frames);
    expect(actual[0].evidence).toBe(original[0].evidence);
    if (native) expect(actual).toBe(original);
    else expect(actual).not.toBe(original);
  }
  expect(selected!.left.valence.instructionCoordinations).toMatchObject([{
    left: firstAction, right: lastAction, coordination: "conjunction", sourceRange: { start: 6, end: 9 }
  }]);
  expect(selected!.left.valence.instructionCoordinations![0].left).toBe(firstAction);
  expect(selected!.left.valence.instructionCoordinations![0].right).toBe(lastAction);
  expect(left.synsem.valence.instructionCoordinations).toBeUndefined();
  expect(right.synsem.cont.coordinationMarker!.sourceRange).toEqual({ start: 6, end: 9 });
});
