import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-21T00:00:00Z";
const q = { orderedAt: start, from: start, timeZone: "UTC", durationValue: 3, durationUnit: FhirPeriodUnit.Day, limit: 4 };
function forms(text: string) {
  const parsed = parseSig(text);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(source => JSON.parse(JSON.stringify(source)));
}

it.each(["by the next day", "by the next evening"])("does not release an immediate tablet for the authored deadline %s", deadline => {
  for (const dosage of forms("Take 1 tablet once " + deadline)) {
    const [member] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: deadline });
    expect(member.phaseStart).toBeUndefined();
    expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
    expect(() => nextDueDoses(dosage, q)).toThrow(/requires a treatment-start offset/);
    expect(() => calculateTotalUnits({ ...q, dosage })).toThrow(/requires a treatment-start offset/);
  }
});
it("keeps a later timed capsule independent of the tablet's unresolved deadline", () => {
  for (const dosage of forms("Take 1 tablet once by the next morning. Take 2 capsules at 20:00 for 2 days.")) {
    const [tablet, capsule] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(tablet.phaseEnd).toMatchObject({ anchor: "unresolved" });
    expect(capsule.phaseEnd).toBeUndefined();
    expect(capsule.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(capsule.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    const length = capsule.schedule?.recurrence?.courseLength;
    expect([length?.value, length?.code ?? length?.unit]).toEqual([2, "d"]);
  }
});
it("does not bind the clinic's deadline to an earlier measured dose", () => {
  for (const dosage of forms("Take 1 tablet once. Call the clinic by the next morning")) {
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].phaseEnd).toBeUndefined();
    expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(1);
  }
});
