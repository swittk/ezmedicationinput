import { expect, it } from "vitest";
import { AdviceForce, type AdviceFrame, type FhirCoding } from "../src/types";
import { emptySynsem, type HpsgInstructionFeature } from "../src/hpsg/signature";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { unifySynsem } from "../src/hpsg/unification";

const source = "wash rinse dry";
function row(start: number, end: number, text = "clean", framed = false,
  coding?: FhirCoding): HpsgInstructionFeature {
  const frame: AdviceFrame = {
    force: AdviceForce.Instruction, predicate: { lemma: source.slice(start, end).split(" ")[0], semanticClass: "procedure" },
    sourceText: source.slice(start, end), span: { start, end }, args: []
  };
  return { text, frames: framed ? [frame] : [], coding,
    evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
      spans: [{ start, end, text: source.slice(start, end) }] }] };
}
function combine(leftRows: HpsgInstructionFeature[], rightRows: HpsgInstructionFeature[]) {
  const left = emptySynsem(), right = emptySynsem();
  left.valence.instructions = leftRows;
  right.valence.instructions = rightRows;
  const result = unifySynsem(left, right, nativeUnificationContext({
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
  }));
  if (!result) throw new Error("compatible instruction daughters must compose");
  return result.valence.instructions;
}

it("tests overlap only against retained occurrences", () => {
  const first = row(0, 10), bridging = row(5, 14), last = row(11, 14);
  const result = combine([first], [bridging, last]);
  expect(result).toHaveLength(2);
  expect(result![0]).toBe(first);
  expect(result![1]).toBe(last);
  const reverse = combine([bridging], [first, last]);
  expect(reverse).toHaveLength(1);
  expect(reverse![0]).toBe(bridging);
});

it("preserves strict source endpoints and exact coding groups", () => {
  const first = row(0, 5), next = row(5, 10);
  const coded = row(0, 5, "clean", false, { system: "urn:test:instruction", code: "clean" });
  const anotherCode = row(0, 5, "clean", false, { system: "urn:test:instruction", code: "dry" });
  const result = combine([first], [next, coded, anotherCode]);
  expect(result).toHaveLength(4);
  for (const [i, value] of [first, next, coded, anotherCode].entries()) expect(result![i]).toBe(value);
});

it("keeps frame span vectors distinct while matching a provisional row by overlap", () => {
  const coding = { system: "urn:test:instruction", code: "clean" };
  const first = row(0, 10, "clean", true, coding), second = row(5, 14, "clean", true, coding);
  const provisional = row(0, 10, "clean", false, coding);
  const result = combine([first], [second, provisional]);
  expect(result).toHaveLength(2);
  expect(result![0]).toBe(first);
  expect(result![1]).toBe(second);
});

it("preserves the broad occurrence of an unlocated provisional row", () => {
  const located = row(0, 5), unlocated: HpsgInstructionFeature = { text: "clean", frames: [] };
  expect(combine([located], [unlocated])).toEqual([located]);
  expect(combine([unlocated], [located])).toEqual([unlocated]);
});

it("removes superseded rows from subsequent duplicate queries", () => {
  const first = row(0, 4, "start"), second = row(5, 10, "next");
  const weak = row(0, 10, "wash hands", true);
  const rich: HpsgInstructionFeature = {
    ...weak, text: "Wash hands",
    frames: [{ ...weak.frames![0], predicate: { ...weak.frames![0].predicate, display: "Wash" } }]
  };
  const provisional = row(0, 10, "wash hands");
  const result = combine([first, second, weak], [rich, provisional]);
  expect(result).toHaveLength(4);
  for (const [i, value] of [first, second, rich, provisional].entries()) expect(result![i]).toBe(value);
});
