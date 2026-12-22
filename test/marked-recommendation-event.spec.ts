import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const at = "2027-01-04T00:00:00Z", q = { timeZone: "UTC", orderedAt: at, from: at, limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { ACV: "17:00", PCM: "08:30", CV: "18:00" } };
function views(t: string) {
  const p = parseSig(t, { locale: "th" });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  ["ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["วันละ 1 เม็ด ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ", "ACV", "17:00"],
  ["ควรกินก่อนอาหารเย็นเมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควร take ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควรกิน before dinner เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควรกิน หลังอาหารเช้า เมื่อมีอาการ วันละ 1 เม็ด", "PCM", "08:30"],
  ["ควรกิน พร้อมอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "CV", "18:00"]
])("keeps the recommended event and daily PRN opportunities from the same measured administration: %s", (t, anchor, clock) => {
  for (const w of views(t)) {
    const [row] = importCanonicalCourse(w).stages[0].administrations;
    expect(row.method?.text?.toLowerCase()).toBe("take");
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).toBe(true);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: [anchor] });
    expect(nextDueDosesDetailed(w, q).map(d => [d.time, d.asNeeded])).toEqual([
      ["2027-01-04T" + clock + ":00+00:00", true], ["2027-01-05T" + clock + ":00+00:00", true]]);
    expect(calculateTotalUnits({ dosage: w, ...q })).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
  }
});
it("does not schedule a negated recommendation or supply a missing tablet", () => {
  for (const t of ["ไม่ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ"]) {
    for (const w of views(t)) {
      expect(nextDueDosesDetailed(w,q)).toEqual([]);
      expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});
it("does not choose one of two expressly offered meals", () => {
  for (const w of views("ควรกิน ก่อนอาหารเช้าหรือก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด")) {
    expect(() => nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  }
});
