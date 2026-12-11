import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src/index";

describe("Method and Manner ownership on adjacent commands", () => {
  const swallow = (object: string) => ["swallow", ["object", object], ["manner", "whole"]];
  const chew = (object: string) => ["chew", ["object", object]];
  const positiveChew = ["418991002"];

  for (const { source, locale, expected, codes } of [
    { source: "Swallow tablet A whole chew tablet B", locale: "en",
      expected: [swallow("tablet A"), chew("tablet B")], codes: positiveChew },
    { source: "กลืนยาเม็ด A ทั้งเม็ด เคี้ยวยาเม็ด B", locale: "th",
      expected: [swallow("ยาเม็ด A"), chew("ยาเม็ด B")], codes: positiveChew },
    { source: "กลืนยาเม็ดทั้งเม็ด เคี้ยวยาเม็ด B", locale: "th",
      expected: [swallow("ยาเม็ด"), chew("ยาเม็ด B")], codes: positiveChew },
    { source: "กลืนยาเม็ด A ทั้งเม็ด ล้างมือ", locale: "th",
      expected: [swallow("ยาเม็ด A"), ["wash", ["site", "มือ"]]], codes: [] },
    { source: "กลืนยาเม็ด A ทั้งเม็ด กลืนยาเม็ด B ทั้งเม็ด", locale: "th",
      expected: [swallow("ยาเม็ด A"), swallow("ยาเม็ด B")], codes: [] },
    { source: "Swallow tablet A; wash the whole hand", locale: "en",
      expected: [["swallow", ["object", "tablet A"]], ["wash", ["site", "the whole hand"]]], codes: [] }
  ] as const) {
    it(`preserves both commands and their own arguments in all forms for ${source}`, () => {
      const parsed = parseSig(source, { locale });
      const r5 = toFhirR5Dosages(parsed.fhir, parsed.course);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(r5)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        const administrations = course.stages.flatMap(stage => stage.administrations);
        const actions = administrations.flatMap(item => item.syntax?.instructionGraph?.actions ?? []);
        expect(actions.map(action => [action.predicate.lemma, ...action.args.map(arg =>
          [arg.role, arg.role === "manner" ? arg.conceptId : arg.text])])).toEqual(expected);
        expect(actions.map(action => action.polarity ?? "affirm")).toEqual(["affirm", "affirm"]);
        expect(administrations.flatMap(item => item.amounts ?? [])
          .filter(amount => amount.quantity?.value !== undefined)).toEqual([]);
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows.flatMap(row => row.additionalInstruction?.flatMap(instruction =>
          instruction.coding?.map(coding => coding.code) ?? []) ?? [])).toEqual(codes);
      }
    });
  }
});
