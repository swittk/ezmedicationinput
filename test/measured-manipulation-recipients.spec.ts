import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps a measured manipulation on the matching adjacent dose across a choice", () => {
  for (const [source, first] of [
    ["Take 1 tablet daily; do not crush 1 tablet; or take 2 tablets daily", true],
    ["รับประทาน 1 เม็ด วันละครั้ง; ห้ามบด 1 เม็ด; หรือรับประทาน 2 เม็ด วันละครั้ง", true],
    ["Take 1 tablet daily or take 2 tablets daily; do not crush 2 tablets", false],
    ["รับประทาน 1 เม็ด วันละครั้ง หรือรับประทาน 2 เม็ด วันละครั้ง; ห้ามบด 2 เม็ด", false]
  ] as const) {
    const p = parseSig(source);
    for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const input = structuredClone(v);
      const rows = [];
      for (const stage of importCanonicalCourse(input).stages) rows.push(...stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      const warnings = rows.map(row => (row.syntax?.instructionGraph?.actions ?? [])
        .filter(a => a.polarity === "negate").map(a => [a.predicate.lemma, a.args[0].quantity?.value]));
      expect(warnings).toEqual(first ? [[["crush", 1]], []] : [[], [["crush", 2]]]);
      expect(input).toEqual(v);
    }
  }
});

it("retains the warning on both recipients if identical doses cannot distinguish them", () => {
  const source = "Take 1 tablet in the morning or take 1 tablet in the evening; do not crush 1 tablet";
  const p = parseSig(source);
  for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const warnings = [];
    for (const stage of importCanonicalCourse(v).stages) for (const row of stage.administrations)
      warnings.push(row.syntax?.instructionGraph?.actions?.filter(a => a.polarity === "negate")
        .map(a => a.predicate.lemma));
    expect(warnings).toEqual([["crush"], ["crush"]]);
  }
});
