import { it, expect } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, calculateTotalUnits, nextDueDoses, toFhirR5Dosages } from "../src";

const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 4,
  durationValue: 3, durationUnit: "d" as const };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const views = (p: ReturnType<typeof parseSig>) => [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];

it.each([
  ["Take 2 tablets in 2 divided doses every other day", 2, 2, 1, "tab", 4, ["05T08:00", "05T20:00", "07T08:00", "07T20:00"]],
  ["Give 600 mg in 3 divided doses daily", 3, 1, 200, "mg", 1800, ["05T08:00", "05T14:00", "05T20:00", "06T08:00"]],
  ["Take 1 tablet orally 3 times on each treatment day, every 3 days", 3, 3, 1, "tab", 3, ["05T08:00", "05T14:00", "05T20:00", "08T08:00"]],
  ["รับประทาน 1 เม็ด วันละ 2 ครั้งในวันที่ใช้ยา ทุก 2 วัน", 2, 2, 1, "tab", 4, ["05T08:00", "05T20:00", "07T08:00", "07T20:00"]]
] as const)("keeps the count on each treatment day across the authored and generated SIG: %s", (source, frequency, period, value, unit, totalUnits, times) => {
  const parsed = parseSig(source), wire = clone(parsed.fhirNext);
  const versions = [parsed, ...(["en", "th"] as const).map(locale => parseSig(formatSig(wire, "long", { locale, realizationMode: "roundtrip" })))];
  for (const version of versions) for (const form of views(version)) {
    const dosage = clone(form);
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value, unit } }]);
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency, period, periodUnit: "d", ...(period > 1 ? { frequencyWithinDay: true } : {}) });
    expect(nextDueDoses(dosage, query)).toEqual(times.map(time => `2026-01-${time}:00+00:00`));
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits, unit });
  }
});

it("does not group an ordinary twice-per-interval count on the first day", () => {
  for (const form of views(parseSig("Take 1 tablet twice every 2 days"))) {
    const dosage = clone(form), recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({ frequency: 2, period: 2, periodUnit: "d" });
    expect(recurrence?.frequencyWithinDay).toBeUndefined();
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
  }
});
