import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: "d", limit: 30 };
const tablets = "Take 1 tablet at 08:00 and 20:00 daily for 7 days.";
const capsules = "Take 2 capsules at 09:00 daily for 7 days.";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("closed original weekday withholding across two measured prescriptions", () => {
  it.each([
    ["Omit", tablets + " Omit on Monday. " + capsules, ["mon"], undefined, 19],
    ["Skip", tablets + " Skip on Monday. " + capsules, ["mon"], undefined, 19],
    ["later Omit", tablets + " " + capsules + " Omit on Tuesday.", undefined, ["tue"], 20],
  ] as const)("retains both amounts but applies %s only to its authored course", (_verb, source, first, second, count) => {
    const parsed = parseSig(source);
    const r6 = fresh(parsed.fhirNext);
    for (const wire of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const rows: ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"][number][] = [];
      for (const stage of importCanonicalCourse(wire).stages)
        for (const row of stage.administrations)
          if (row.amounts?.length) rows.push(row);
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(rows[0].excludedWeekdays).toEqual(first);
      expect(rows[1].excludedWeekdays).toEqual(second);
      expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
      expect(nextDueDoses(wire, query)).toHaveLength(count);
      expect(() => calculateTotalUnits({ dosage: wire, ...query })).toThrowError(
        expect.objectContaining({ code: "incompatible-dose-units" })
      );
    }
  });
});
