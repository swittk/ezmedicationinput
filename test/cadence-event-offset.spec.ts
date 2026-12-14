import type { CanonicalAdministration } from "../src/canonical/course";
import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

describe("one administration with a cadence and a measured event", () => {
  it.each([
    ["Take 1 tablet daily and 30 minutes before breakfast.", "ACM", 30, "07:30"],
    ["Take 1 tablet daily and half an hour before breakfast.", "ACM", 30, "07:30"],
    ["Take 1 tablet daily and 15 minutes after dinner.", "PCV", 15, "18:45"],
    ["กิน 1 เม็ด วันละครั้ง และ ก่อนอาหารเช้า 30 นาที", "ACM", 30, "07:30"]
  ] as const)("keeps the minutes off the medication amount in %s", (source, anchor, offset, time) => {
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    const p = parseSig(source);
    expect(p.meta.canonical.course?.instruction).toBe(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view));
      const rows: CanonicalAdministration[] = [];
      for (const stage of importCanonicalCourse(input).stages) for (const row of stage.administrations) rows.push(row);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1]);
      expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: [anchor], frequency: 1, period: 1, periodUnit: "d", offset });
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T" + time + ":00+00:00", "2026-12-02T" + time + ":00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
    }
  });

  it("keeps an explicit second amount with its own offset", () => {
    const p = parseSig("Take 1 tablet daily and 2 tablets 30 minutes before breakfast.");
    const rows: CanonicalAdministration[] = [];
    for (const stage of p.meta.canonical.course!.stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[1].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 30 });
  });
});
