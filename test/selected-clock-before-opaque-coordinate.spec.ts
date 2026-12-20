import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 cinder at 08:30 and 2.50 hours later", "2.50 hours later"],
  ["Take 1 tablet at 08:30 and 2.50 hours at 20:30", "2.50 hours at 20:30"],
  ["กิน 1 เม็ด เวลา 08:30 และ 2.50 นาที เวลา 20:30", "2.50 นาที เวลา 20:30"],
  ["Take 1 tablet at 08:30 and unlisted wording", "unlisted wording"]
])("keeps the selected clock without inventing a dose or anchor for the unknown coordinate: %s", (source, unknown) => {
  const p = parseSig(source, { unitMap: { cinder: "tab" } });
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const fresh = structuredClone(form);
    const course = importCanonicalCourse(fresh);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDosesDetailed(fresh, { from, orderedAt: from, timeZone: "UTC", limit: 2 })
      .map(d => d.time.slice(8, 16))).toEqual(["04T08:30", "05T08:30"]);
    for (const locale of ["en", "th"] as const)
      expect(formatSig(fresh, "long", { locale, realizationMode: "normalized" }).toLowerCase().split(unknown)).toHaveLength(2);
  }
});

it("retains known clock and measured alternatives through their own registered receiving operations", () => {
  for (const [source, expected] of [
    ["Take 1 tablet at 08:30 and 17:00.", [[1, ["08:30:00", "17:00:00"]]]],
    ["Take 1 tablet at 08:30 and 2 capsules at 20:30.", [[1, ["08:30:00"]], [2, ["20:30:00"]]]]
  ] as const) {
    const p = parseSig(source);
    for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(s => s.administrations);
      expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks])).toEqual(expected);
    }
  }
});
