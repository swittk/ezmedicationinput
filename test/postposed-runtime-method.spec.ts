import { describe, expect, it } from "vitest";
import { calculateTotalUnits, getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import type { ParseOptions } from "../src/types";

const first = "1 g IV Q 8h drip in 30 minutes", second = "2 g IV Q 12h drip in 45 minutes";
const timed = "Infuse 50 mL IV at 09:30 over 20 minutes";
const provider: ParseOptions = { instructionActionMap: { mypump: { ...getMedicationInstructionAction("infuse")!,
  code: "mypump", display: "Pump", aliases: ["mypump"], i18n: {}, administrationDurationIntroducers: ["in"] } } };
const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 4, durationValue: 1, durationUnit: "d" as const };

function fresh(source: string) {
  const p = parseSig(source, provider);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(view => JSON.parse(JSON.stringify(view)) as typeof view);
}

describe("selected duration on a postposed administration Method", () => {
  it.each([first, "1 กรัม IV ทุก 8 ชั่วโมง drip in 30 นาที", "1 g IV Q 8h mypump in 30 minutes"])(
    "preserves the original Method, runtime and independent cadence in %s", source => {
      for (const view of fresh(source)) {
        const rows = importCanonicalCourse(view).stages.flatMap(st => st.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].method?.coding?.[0]?.code).toBe("764794000");
        expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        expect(rows[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h",
          occurrenceDuration: 30, occurrenceDurationUnit: "min" });
        expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
        expect(nextDueDosesDetailed(view, query).slice(0, 3).map(o => o.time.slice(11,16))).toEqual(["00:00","08:00","16:00"]);
        expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 3, unit: "g" });
      }
    });

  it("does not borrow a stock duration license for the caller's narrower Method", () => {
    for (const view of fresh("1 g IV Q 8h mypump over 30 minutes")) {
      const row = importCanonicalCourse(view).stages[0].administrations[0];
      expect(row.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 3, unit: "g" });
    }
  });

  it.each(["drip in 30 minutes", "Do not infuse 1 g IV every 8 hours over 30 minutes"])(
    "does not create a positive measured dose from %s", source => {
      for (const view of fresh(source)) {
        const rows = importCanonicalCourse(view).stages.flatMap(st => st.administrations);
        expect(rows.flatMap(row => row.amounts ?? [])).toHaveLength(0);
        expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrow(expect.objectContaining({ code: "missing-dose" }));
      }
    });

  it.each([". ", "; "])("retains both measured administrations across %j without reusing either runtime", delimiter => {
    for (const view of fresh(first + delimiter + second)) {
      const rows = importCanonicalCourse(view).stages.flatMap(st => st.administrations);
      expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.schedule?.recurrence?.period,
        row.schedule?.recurrence?.occurrenceDuration])).toEqual([[1, 8, 30], [2, 12, 45]]);
      expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 7, unit: "g" });
    }
  });

  it.each([false, true])("keeps the independently timed 50 mL medicine with its own runtime (first=%s)", reverse => {
    for (const view of fresh((reverse ? [timed, first] : [first, timed]).join(". "))) {
      const rows = importCanonicalCourse(view).stages.flatMap(st => st.administrations);
      const expected = [[1, "g", 30], [50, "mL", 20]];
      expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.amounts?.[0].quantity?.unit,
        row.schedule?.recurrence?.occurrenceDuration])).toEqual(reverse ? expected.reverse() : expected);
      expect(rows[reverse ? 0 : 1].schedule?.recurrence?.clocks).toEqual(["09:30:00"]);
      expect(nextDueDosesDetailed(view, query).map(o => o.time.slice(11, 16))).toContain("09:30");
      expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });
});
