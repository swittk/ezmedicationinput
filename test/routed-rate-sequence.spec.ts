import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type MedicationCondition } from "../src";

const at = "2026-12-01T00:00:00Z", query = { orderedAt: at, from: at, timeZone: "UTC", limit: 6,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
const first = "Infuse IV at 2 mL/h for 12 hours", next = "infuse IV at 3 mL/h for 4 hours";
function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [first + ", then " + next, [2, 3], [12, 4], ["00", "12"], 36],
  [first + " แล้ว " + next, [2, 3], [12, 4], ["00", "12"], 36],
  [next + " then " + first + ".", [3, 2], [4, 12], ["00", "04"], 36],
  [first + ", then " + next + ", then infuse IV at 5 mL/h for 2 hours.", [2, 3, 5], [12, 4, 2], ["00", "12", "16"], 46]
] as const)("preserves the independently prescribed rate and starts its phase when its predecessor ends: %s", (text, rates, hours, due, total) => {
  for (const wire of forms(text)) {
    const stages = importCanonicalCourse(wire).stages;
    expect(stages).toHaveLength(rates.length);
    for (let i = 0; i < rates.length; i++) {
      const row = stages[i].administrations[0];
      expect(row.method?.text?.toLowerCase()).toBe("infuse");
      expect(row.route?.coding?.[0].code).toBe("47625008");
      expect(row.amounts?.[0].quantity).toBeUndefined();
      expect(row.amounts?.[0].rate).toMatchObject({ value: rates[i], unit: "mL/h" });
      expect(row.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: hours[i], occurrenceDurationUnit: "h" });
    }
    expect(nextDueDosesDetailed(wire, query).map(x => x.time)).toEqual(due.map(h => "2026-12-01T" + h + ":00:00+00:00"));
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: total, unit: "mL" });
  }
});
it("evaluates only the second rate's pulse condition after the first rate's full twelve hours", () => {
  for (const wire of forms(first + ", then if pulse < 60, " + next)) {
    const [a, b] = importCanonicalCourse(wire).stages;
    expect(a.administrations[0].predicate).toBeUndefined();
    expect(b.administrations[0].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    for (const pulse of [58, 60]) {
      const opts = { ...query, evaluateCondition: (c: MedicationCondition) => evaluateMedicationCondition(c, { pulse }) };
      expect(nextDueDosesDetailed(wire, opts).map(x => x.administration.amounts?.[0].rate?.value)).toEqual(pulse < 60 ? [2, 3] : [2]);
      expect(calculateTotalUnits({ ...opts, dosage: wire }).totalUnits).toBe(pulse < 60 ? 36 : 24);
    }
  }
});
it("does not turn an optional first infusion into a fixed start for the second", () => {
  for (const wire of forms("If dizzy, " + first + ", then " + next)) {
    const [a, b] = importCanonicalCourse(wire).stages;
    expect(a.administrations[0].asNeeded).toBe(true);
    expect(b.administrations[0].asNeeded).not.toBe(true);
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
