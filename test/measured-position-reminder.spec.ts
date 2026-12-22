import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const day = "2027-01-04T00:00:00Z", q = { orderedAt: day, from: day, timeZone: "UTC", limit: 4,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00", ACM: "07:00" } };
const night = "Swallow 1 tablet whole at bedtime at the same time every day";
const other = "Take 2 capsules at 12:00 for 2 days";
function fresh(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [night, "22:00", "tab"], [night.replace("tablet","capsule"), "22:00", "cap"],
  ["Swallow 1 tablet whole before breakfast at the same time every day.", "07:00", "tab"],
  ["Take 1 tablet at 22:30 at the same time every day.", "22:30", "tab"],
  ["กิน 1 เม็ดเวลา 22:30 เวลาเดิมทุกวัน", "22:30", "tab"]
])("uses the stated dose and its own position, not an unattached same-time reminder: %s", (text, clock, unit) => {
  for (const w of fresh(text)) {
    const row = importCanonicalCourse(w).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDosesDetailed(w, { ...q, limit: 2 }).map(d => d.time.slice(0,16))).toEqual([
      "2027-01-04T" + clock, "2027-01-05T" + clock ]);
    expect(calculateTotalUnits({ ...q, dosage: w }).totalUnits).toBe(2);
    expect(formatSig(w, "long", {locale:"en",realizationMode:"normalized"}).split("at the same time")).toHaveLength(2);
  }
});
it.each([other + ". " + night, night + ". " + other])("does not copy a different medicine's noon clock into a self-positioned instruction: %s", text => {
  for (const w of fresh(text)) {
    expect(nextDueDosesDetailed(w, q).map(d => [d.time.slice(11,16), d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["12:00",2],["22:00",1],["12:00",2],["22:00",1]]);
    expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});
it("does not turn a negative instruction into a measured bedtime dose", () => {
  for (const w of fresh("Do not swallow 1 tablet whole at bedtime at the same time every day.")) {
    expect(nextDueDosesDetailed(w,q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({code:"missing-dose"}));
  }
});
it("preserves a real explicit choice rather than using the last mentioned time", () => {
  for (const w of fresh("Swallow 1 tablet whole at bedtime or at 08:00 at the same time every day.")) {
    expect(() => nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  }
});
