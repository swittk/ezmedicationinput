import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-21T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 8,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day, eventClock: { [EventTiming.Morning]: "08:00" } };
const prior = "Take 1 tablet at 08:00 and at 20:00";
function forms(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(x => JSON.parse(JSON.stringify(x)));
}

it("keeps the separate noon capsule on its own two days after a next-morning sequence", () => {
  for (const dosage of forms(prior + ", then 2 tablets the next morning. Take 3 capsules at 12:00 for 2 days.")) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => [d.time.slice(8,16), d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["21T08:00", 1], ["21T12:00", 3], ["21T20:00", 1], ["22T08:00", 2], ["22T12:00", 3]
    ]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/tab and cap|cap and tab/u);
  }
});
it("retains the two original units when the next-morning dose is a capsule", () => {
  for (const dosage of forms(prior + ", then 2 capsules the next morning")) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.administration.amounts?.[0]?.quantity?.unit)).toEqual(["tab", "tab", "cap"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/tab and cap|cap and tab/u);
  }
});
it("still requires the actual choice when the clock positions are alternatives", () => {
  for (const dosage of forms("Take 1 tablet at 08:00 or at 20:00, then 2 tablets the next morning")) {
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(/Choose one branch/);
  }
});
