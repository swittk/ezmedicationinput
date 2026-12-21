import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2026-12-01T00:00:00Z", query = { orderedAt: from, from, timeZone: "UTC", limit: 2 };
const en = "Inject 5 U subcutaneously into abdomen or thigh, rotate sites each time";
const th = "ฉีด 5 ยูนิต ใต้ผิวหนัง ที่หน้าท้องหรือต้นขา สลับตำแหน่งทุกครั้ง";
function views(input: string, options?: ParseOptions) {
  const result = parseSig(input, options);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))));
}

it.each([
  [en, "Inject 8 U subcutaneously into thigh or abdomen, rotate sites each administration", "en"],
  [th, "ฉีด 8 ยูนิต ใต้ผิวหนัง ที่ต้นขาหรือหน้าท้อง สลับตำแหน่งทุกครั้ง", "th"]
])("keeps both distinct amounts and both site-reference instructions in %s", (first, second, locale) => {
  for (const course of views(first + ". " + second + ".", { locale })) {
    const rows = course.stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([5, 8]);
    for (const row of rows) {
      const frames = row.syntax?.instructionGraph?.actions;
      expect(frames?.map(frame => frame.predicate.lemma)).toEqual(["rotate"]);
      expect(frames?.[0].args.map(arg => [arg.role, arg.conceptId]))
        .toEqual([["object", "administration-site"], ["time", "each-administration"]]);
      expect(row.schedule?.recurrence?.count).toBeUndefined();
    }
    expect(nextDueDosesDetailed(course, query)).toEqual([]);
  }
});

it.each([true, false])("does not make the injection due at the other medication's clock (injection first %s)", first => {
  const medication = "Take 2 tablets at 08:00 daily";
  for (const course of views((first ? [en, medication] : [medication, en]).join(". "))) {
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[first ? 0 : 1].syntax?.instructionGraph?.actions?.[0].predicate.lemma).toBe("rotate");
    expect(rows[first ? 1 : 0].syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    expect(nextDueDosesDetailed(course, query).map(row => row.administration.amounts?.[0].quantity?.value)).toEqual([2, 2]);
  }
});

it("uses a caller-selected procedural Action and preserves the same single measured recipient", () => {
  const shift = { ...getMedicationInstructionAction("rotate")!, code: "shift_site", display: "Shift-site", aliases: ["shift-site"] };
  for (const course of views("Inject 5 U subcutaneously into abdomen, shift-site sites each time",
      { instructionActionMap: { shift_site: shift } })) {
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(5);
    expect(rows[0].target?.coding?.[0]?.code).toBe("302553009");
    expect(rows[0].syntax?.instructionGraph?.actions?.map(frame => frame.predicate.lemma)).toEqual(["shift_site"]);
    expect(nextDueDosesDetailed(course, query)).toEqual([]);
  }
});
