import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet", "at 08:00 except on Monday and at 22:00 except on Wednesday", 6, 12],
  ["Dissolve 1 tablet in water and drink", "at 08:00 except on Monday and at 22:00 except on Wednesday", 6, 12],
  ["Take 1 tablet", "at 08:00 except Monday and at 22:00", 7, 13]
] as const)("keeps weekday scope when a conditional dose is selected in %s %s", (lead, times, low, normal) => {
  const p = parseSig(lead + " " + times + ". Hold the morning dose if pulse < 60.", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    for (const pulse of [50, 60]) {
      const evaluateCondition = (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(p, { pulse });
      const opts = { ...query, evaluateCondition };
      const count = pulse < 60 ? low : normal;
      const due = nextDueDoses(input, { ...opts, limit: count });
      expect(due[0]).toBe("2027-01-04T22:00:00+00:00");
      expect(due.includes("2027-01-06T08:00:00+00:00")).toBe(pulse >= 60);
      expect(due.includes("2027-01-06T22:00:00+00:00")).toBe(low === 7);
      expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(count);
    }
  }
});

it("keeps one local time per prepared dose and excludes only its own days", () => {
  const p = parseSig("Dissolve 1 tablet in water and drink in the morning except on Mondays " +
    "and at bedtime except on Wednesdays for 7 days.", { locale: "en" });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split("in the morning")).toHaveLength(2);
    expect(label.split("at bedtime")).toHaveLength(2);
    expect(calculateTotalUnits({ ...query, eventClock: { MORN: "08:00", HS: "22:00" },
      dosage: input }).totalUnits).toBe(12);
  }
});
