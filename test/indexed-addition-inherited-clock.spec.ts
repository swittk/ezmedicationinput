import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 100, durationValue: 21, durationUnit: FhirPeriodUnit.Day };
function forms(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(x => JSON.parse(JSON.stringify(x)));
}
const standing = "Take 1 tablet at 07:00, 11:00 and 15:00 for week 1";
it.each([[2, 14, 77], [3, 7, 49]] as const)("starts the added 19:00 dose in its own week %i without filling an intervening gap",
  (week, addedDays, total) => {
    for (const dosage of forms(standing + "; add a 19:00 dose from week " + week + ".")) {
      const due = nextDueDosesDetailed(dosage, query).filter(d => d.time.slice(0,10) < "2026-11-23");
      expect(due).toHaveLength(total);
      const added = due.filter(d => d.time.slice(11,16) === "19:00");
      expect(added).toHaveLength(addedDays);
      expect(added[0].time.slice(0,16)).toBe(week === 2 ? "2026-11-09T19:00" : "2026-11-16T19:00");
      if (week === 3) expect(due.filter(d => d.time >= "2026-11-09" && d.time < "2026-11-16")).toHaveLength(0);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    }
  });
it.each([
  standing.replace("and 15:00", "and 2 tablets at 15:00"),
  standing.replace("week 1", "week 3"),
  standing.replace("week 1", "week 2")
])("does not use unequal amounts or a later standing phase to authorize a 19:00 dose: %s", initial => {
  for (const form of forms(initial + "; add a 19:00 dose from week 2.")) {
    expect(nextDueDosesDetailed(form, query).some(row => row.time.slice(11,16) === "19:00")).toBe(false);
  }
});
