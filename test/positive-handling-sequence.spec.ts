import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function collect<T, U>(items: readonly T[], select: (item: T) => readonly U[]): U[] {
  const result: U[] = [];
  for (const item of items) result.push(...select(item));
  return result;
}

function views(source: string, locale: "en" | "th") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)].map(input => collect(importCanonicalCourse(input).stages, stage => stage.administrations));
}

describe("handling commands retain the Object and Manner of their own Method", () => {
  for (const [source, object, second, repeat] of [
    ["Swallow the tablet whole chew tablet B", "medication-tablet", "tablet B", 1],
    ["Swallow capsule whole; chew tablet B", "medication-capsule", "tablet B", 1],
    ["Swallow the tablets whole. Chew tablet B", "medication-tablet", "tablet B", 1],
    ["กลืนยาเม็ดทั้งเม็ด เคี้ยวยาเม็ด B. กลืนยาเม็ดทั้งเม็ด เคี้ยวยาเม็ด B.", "medication-tablet", "ยาเม็ด B", 2]
  ] as const) {
    it(source, () => {
      for (const rows of views(source, repeat === 2 ? "th" : "en")) {
        const actions = collect(rows, row => row.syntax?.instructionGraph?.actions ?? []);
        expect(actions.map(action => [action.predicate.lemma, action.polarity ?? "affirm", ...action.args.map(arg =>
          [arg.role, arg.conceptId ?? arg.text])])).toEqual(collect(Array.from({ length: repeat }), () => [
          ["swallow", "affirm", ["object", object], ["manner", "whole"]],
          ["chew", "affirm", ["object", second]]
        ]));
        expect(collect(rows, row => row.amounts ?? [])).toEqual([]);
      }
    });
  }

  it("does not pass an explicit prohibition to the preceding positive command", () => {
    for (const rows of views("Swallow the tablet whole; do not chew tablet B", "en")) {
      const actions = collect(rows, row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => [action.predicate.lemma, action.polarity ?? "affirm"])).toEqual([
        ["swallow", "affirm"], ["chew", "negate"]
      ]);
      expect(actions[0].args.map(arg => arg.role)).toEqual(["object", "manner"]);
      expect(actions[1].args.map(arg => arg.text)).toEqual(["tablet B"]);
    }
  });

  for (const [source, locale] of [["Chew 2 tablets twice daily", "en"], ["กลืน 2 เม็ด วันละ 2 ครั้ง", "th"]] as const) {
    it("preserves the independently counted dose in " + source, () => {
      for (const rows of views(source, locale)) {
        expect(collect(rows, row => row.amounts ?? []).map(amount => [amount.quantity?.value, amount.quantity?.unit])).toEqual([[2, "tab"]]);
        expect(collect(rows, row => row.syntax?.instructionGraph?.actions ?? [])).toEqual([]);
      }
    });
  }
});
