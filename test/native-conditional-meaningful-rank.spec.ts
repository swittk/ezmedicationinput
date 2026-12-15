import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("conditional target ranks actual restrictions rather than inherited provenance", () => {
  const clocks = ["06:00","07:00","08:00","09:00","10:00","11:00","12:00","13:00"];
  const body = clocks.map((time, i) => (i ? i % 2 ? " or " : " and " : "") +
    "instill " + (i % 4 + 1) + (i % 4 ? " drops" : " drop") + " in both eyes at " + time).join("");
  it.each(["07:00", "09:00", "13:00", "23:59"])("attributes a signed hold to %s only", time => {
    const result = parseSig(body + "; if eye pain, then omit the dose at " + time + ".", { locale: "en" });
    expect(result.meta.leftoverText).toBeFalsy();
    const executable = time !== "23:59";
    expect(result.warnings.some(w => w.includes("Unresolved medication-condition target"))).toBe(!executable);
    for (const view of [result.meta.canonical.course!,
      importCanonicalCourse(toFhirR5Dosages(result.fhir, result.course)), importCanonicalCourse(result.fhirNext)]) {
      const rows = view.stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.schedule?.recurrence?.clocks?.[0])).toEqual(clocks.map(clock => clock + ":00"));
      expect(rows.map(row => row.amounts[0].quantity.value)).toEqual(clocks.map((_, i) => i % 4 + 1));
      expect(rows.every(row => row.target?.coding?.[0].code === "40638003")).toBe(true);
      expect(rows.some(row => row.choice?.nested)).toBe(true);
      const held = rows.filter(row => row.predicate);
      expect(held).toHaveLength(executable ? 1 : 0);
      if (executable) {
        expect(held[0].schedule?.recurrence?.clocks).toEqual([time + ":00"]);
        expect(held[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      }
    }
  });
});

describe("one signed clock restriction on a homogeneous series", () => {
  for (const link of ["and", "or"]) {
    it.each(["06:00", "07:00", "23:59"])("selects only %s across " + link, time => {
      const parsed = parseSig("Instill 1 drop in both eyes at 06:00 " + link +
        " instill 2 drops in both eyes at 07:00; if eye pain, then omit the dose at " + time + ".", { locale: "en" });
      expect(parsed.meta.leftoverText).toBeFalsy();
      expect(parsed.warnings.some(w => w.includes("Unresolved medication-condition target"))).toBe(time === "23:59");
      for (const course of [parsed.meta.canonical.course!,
        importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)), importCanonicalCourse(parsed.fhirNext)]) {
        const rows = course.stages.flatMap(stage => stage.administrations);
        expect(rows.map(row => row.amounts[0].quantity.value)).toEqual([1, 2]);
        expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["06:00:00"], ["07:00:00"]]);
        expect(rows.map(row => !!row.predicate)).toEqual([time === "06:00", time === "07:00"]);
        expect(rows.every(row => !!row.choice === (link === "or"))).toBe(true);
      }
    });
  }
});
