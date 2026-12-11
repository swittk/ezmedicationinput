import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each(["twice daily", "BID"])("preserves a conflicting %s count before a swallowing instruction", count => {
  const source = "Take 1 tablet at 08:00, 12:00 and 20:00 " + count + "; swallow it every morning";
  const parsed = parseSig(source);
  const start = "2027-01-01T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 8,
    durationValue: 2, durationUnit: FhirPeriodUnit.Day };
  const code = "frequency-clock-count-conflict";
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(dosage);
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d", clocks: ["08:00:00", "12:00:00", "20:00:00"]
    });
    expect(() => nextDueDoses(dosage, query)).toThrow(expect.objectContaining({ code }));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code }));
    expect(JSON.stringify(dosage)).toBe(before);
  }
});
