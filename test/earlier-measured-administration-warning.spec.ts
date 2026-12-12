import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps a trailing measured warning on an earlier matching administration", () => {
  for (const [source, amount, lemma, alternative] of [
    ["Take 1 tablet daily or take 2 tablets daily; do not crush 1 tablet", 1, "crush", true],
    ["รับประทาน 1 เม็ด วันละครั้ง หรือรับประทาน 2 เม็ด วันละครั้ง; ห้ามบด 1 เม็ด", 1, "crush", true],
    ["Take 2 tablets daily or take 1 tablet daily; do not crush 2 tablets", 2, "crush", true],
    ["Take 1 tablet daily and take 2 tablets daily; do not chew 1 tablet", 1, "chew", false],
    ["รับประทาน 1 เม็ด วันละครั้ง และรับประทาน 2 เม็ด วันละครั้ง; ห้ามเคี้ยว 1 เม็ด", 1, "chew", false]
  ] as const) {
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const before = structuredClone(view);
      const rows = [];
      for (const stage of importCanonicalCourse(view).stages) rows.push(...stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amount === 1 ? [1, 2] : [2, 1]);
      if (alternative) {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
        expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      } else {
        expect(rows.every(row => !row.choice)).toBe(true);
      }
      expect(rows.map(row => (row.syntax?.instructionGraph?.actions ?? [])
        .filter(a => a.polarity === "negate").map(a => [a.predicate.lemma, a.args[0].quantity?.value])))
        .toEqual([[[lemma, amount]], []]);
      expect(view).toEqual(before);
    }
  }
});
