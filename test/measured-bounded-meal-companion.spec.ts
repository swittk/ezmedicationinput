import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const noon = "Take 2 capsules at 12:00 for 2 days", perMeal = "Take 1 tablet within 1-2 hours after a light meal";
const day = "2027-01-04T00:00:00Z", q = { orderedAt: day, from: day, timeZone: "UTC",
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 4, eventClock: { CV: "18:00" },
  frequencyDefaults: { byCode: { BID: ["08:00","20:00"] } } };
function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [perMeal + " BID", 2, 0], [perMeal + " with water BID", 2, 0],
  [perMeal + " with น้ำ BID", 2, 0], [perMeal.replace("after","before") + " with milk daily for 5 days", 1, 5]
] as const)("keeps actual cadence, substance and course but does not convert a bounded meal into default clocks: %s", (text, frequency, days) => {
  for (const w of views(text)) {
    const row = importCanonicalCourse(w).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule).toBeUndefined();
    const recurrence = row.provisionalSchedule?.recurrence;
    expect(recurrence).toMatchObject({ frequency, period:1, periodUnit:"d" });
    expect(recurrence?.courseLength?.value ?? 0).toBe(days);
    expect(recurrence?.anchors ?? []).toEqual([]);
    const phrase = "within 1-2 hours " + (text.includes("before") ? "before" : "after") + " a light meal";
    expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"}).toLowerCase().split(phrase)).toHaveLength(2);
    if (text.includes("milk") || text.includes("water")) {
      const substance = text.includes("milk") ? "milk" : "water";
      expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"}).toLowerCase()).toContain(substance);
    }
    expect(nextDueDosesDetailed(w,q)).toEqual([]);
    expect(() => calculateTotalUnits({dosage:w,...q})).toThrowError(expect.objectContaining({code:"timing-required"}));
  }
});
it.each([noon + ". " + perMeal + " with water BID", perMeal + " with water BID. " + noon])
("keeps a separately clocked medicine executable in either order: %s", text => {
  for(const w of views(text)) {
    expect(nextDueDosesDetailed(w,q).map(d=>[d.time.slice(0,16),d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["2027-01-04T12:00",2],["2027-01-05T12:00",2]]);
    expect(() => calculateTotalUnits({dosage:w,...q})).toThrowError(expect.objectContaining({code:"timing-required"}));
  }
});
it("does not hide either scheduled neighbor or transfer the reviewed meal to them", () => {
  for (const w of views(noon + ". " + perMeal + " with water BID. Take 3 tablets at 08:00 for 1 day")) {
    const rows = importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.map(r=>r.amounts?.[0].quantity.value)).toEqual([2,1,3]);
    expect(nextDueDosesDetailed(w,q).map(d=>[d.time.slice(0,16),d.administration.amounts?.[0].quantity.value])).toEqual([
      ["2027-01-04T08:00",3],["2027-01-04T12:00",2],["2027-01-05T12:00",2]]);
  }
});
it("preserves a resolved exact offset from the configured dinner clock", () => {
  for (const w of views("Take 1 tablet 30 minutes after dinner with water BID"))
    expect(nextDueDosesDetailed(w,q)[0].time.slice(11,16)).toBe("18:30");
});
