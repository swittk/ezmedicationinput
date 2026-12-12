import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  eventClock: { HS: "22:00" }
};

it.each([
  { source: "Take 1 tablet at 08:00 and 20:00 daily; drink the medicine at bedtime", count: 2 },
  { source: "Take 1 tablet at 08:00, 12:00 and 20:00 daily; swallow it at bedtime", count: 3 },
  { source: "กิน 1 เม็ด เวลา 08:00 และ 20:00 ทุกวัน; กลืนยานี้ก่อนนอน", count: 2 }
])("keeps the rendered clock count off the other event in $source", ({ source, count }) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence?.frequency).toBe(count);
    expect(recurrence?.clocks).toHaveLength(count);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/daily at bedtime|at bedtime daily/i);
    expect(en).not.toMatch(/twice daily|three times daily/i);
    expect(th).toMatch(/ทุกวัน ก่อนนอน|ก่อนนอน ทุกวัน/u);
    for (const label of [en, th]) {
      expect(label.match(/08:00/g)).toHaveLength(1);
      expect(label.match(/20:00/g)).toHaveLength(1);
    }
    const hours = count === 2 ? ["08", "20", "22"] : ["08", "12", "20", "22"];
    expect(nextDueDoses(input, { ...timing, limit: hours.length }))
      .toEqual(hours.map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2 * hours.length, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("renders the daily dose clock once and retains its authored morning qualifier in the graph", () => {
  const result = parseSig("Take 1 tablet now, then have 2 tablets every morning at 08:00 for 3 days");
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(view));
    const event = importCanonicalCourse(input).stages[1].administrations[0];
    const graph = event.syntax?.instructionGraph;
    const owner = graph?.primaryOwnership?.dose;
    expect(owner?.clockDaypartArgumentIndex).toBeDefined();
    expect(graph?.actions[owner!.actionIndex].args[owner!.clockDaypartArgumentIndex!].normalized).toBe("MORN");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("2 tablets daily at 8:00 am for 3 days");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("2 เม็ด ทุกวัน เวลา 08:00");
  }
});
