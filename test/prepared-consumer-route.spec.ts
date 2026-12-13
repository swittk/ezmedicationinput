import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, RouteCode } from "../src";

describe("an explicit route on the consumer of a measured preparation", () => {
  const lead = "Measure 5 mL with oral syringe and take ";
  const from = "2027-01-01T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  it.each([
    [lead + "by mouth PRN nausea", "nausea"],
    [lead + "by mouth as needed for nausea", "nausea"],
    [lead + "orally PRN nausea", "nausea"],
    [lead + "via clinic route as needed for nausea", "nausea"],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปากเมื่อคลื่นไส้", "คลื่นไส้"],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปาก PRN nausea", "nausea"]
  ])("retains the measured volume, action and indication in %s", (source, reason) => {
    const parsed = parseSig(source, source.includes("clinic route")
      ? { routeMap: { "clinic route": RouteCode["Oral route"] } } : undefined);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "measure" } }, { predicate: { lemma: "take" }, args: [] }
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/as needed/giu)).toHaveLength(1);
      expect(en.match(/nausea/giu)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps an inhalation method when a phrase also names a different route", () => {
    const p = parseSig("Inhale by mouth as needed for wheezing");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      expect(row.route?.coding?.some(c => c.code === RouteCode["Oral route"])).toBeFalsy();
      expect(row.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("inhale");
    }
  });
});
