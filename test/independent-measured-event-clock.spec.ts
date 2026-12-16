import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "Take 1 tab at wake and lunch, 2 tabs at dinner and 22:00"],
  ["th", "รับประทาน 1 เม็ด หลังตื่นนอนและอาหารกลางวัน, 2 เม็ด พร้อมอาหารเย็นและเวลา 22:00"]
] as const)("keeps both measured recipients and mixed Event/Clock positions in %s", (locale, source) => {
  const parsed = parseSig(source, { locale, context: { dosageForm: "tablet" } });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["WAKE", "CD"]);
    expect(rows[0].schedule?.recurrence?.clocks ?? []).toEqual([]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["CV"]);
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
  }
});

it("keeps a named Event or clock as one explicit choice rather than two administrations", () => {
  const parsed = parseSig("Take 1 tablet after dinner or at 22:00", { locale: "en" });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(rows.every(row => (row.choice?.selectionBehavior ?? "exactly-one") === "exactly-one")).toBe(true);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["PCV"]);
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
  }
});
