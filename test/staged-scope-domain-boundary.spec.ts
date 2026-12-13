import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const amounts = [1, 2, 3, 4, 1, 2, 3, 4];
const source = amounts.map((amount, index) =>
  (index === 0 ? "" : index % 2 ? " or " : " and ") +
  "instill " + amount + (amount === 1 ? " drop" : " drops") +
  " in both eyes at " + (index < 4 ? "0" : "") + (6 + index) + ":00").join("");

describe("a terminal selected target sees the entire authored choice body", () => {
  it.each([["the right eye", "09:00"], ["the right optic", "09:00"],
    ["specimen ocular side", "09:00"], ["the right eye", "23:59"]])("allocates %s at %s only across the complete schedule", (site, clock) => {
    const result = parseSig(source + "; if eye pain, then omit " + site + " at " + clock + ".", {
      locale: "en",
      instructionConceptMap: { "specimen ocular side": {
        role: AdviceArgumentRole.Site, code: "specimen-ocular-side", display: "Structure of right eye proper",
        coding: { system: "http://snomed.info/sct", code: "1290032005" }
      } },
      siteCodeMap: { "right optic": { text: "right optic",
        coding: { code: "1290032005", system: "http://snomed.info/sct" }
      } }
    });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const course of [result.meta.canonical.course!,
      importCanonicalCourse(toFhirR5Dosages(result.fhir, result.course)),
      importCanonicalCourse(result.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      const clocks = new Set(rows.flatMap(row => row.schedule?.recurrence?.clocks ?? []));
      expect(clocks.size).toBe(amounts.length);
      for (let index = 0; index < amounts.length; index++) {
        const at = (index < 4 ? "0" : "") + (6 + index) + ":00:00";
        const local = rows.filter(row => row.schedule?.recurrence?.clocks?.includes(at));
        expect(local.length).toBeGreaterThan(0);
        for (const row of local) expect(row.amounts[0].quantity.value).toBe(amounts[index]);
      }
      const held = rows.filter(row => !!row.predicate);
      expect(held).toHaveLength(clock === "23:59" ? 0 : 1);
      if (held.length) {
        expect(held[0].target?.coding?.[0].code).toBe("1290032005");
        expect(held[0].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
      }
      const selectedOr = new Set<string>();
      for (const row of rows) for (let choice = row.choice; choice; choice = choice.nested) selectedOr.add(choice.groupId);
      expect(selectedOr.size).toBe(4);
    }
    if (clock === "23:59")
      expect(result.warnings.some(warning => warning.includes("Unresolved medication-condition target"))).toBe(true);
  });
});
