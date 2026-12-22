import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type MedicationCondition } from "../src";

const at = "2026-12-01T00:00:00Z", q = { orderedAt: at, from: at, timeZone: "UTC", limit: 5,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
const flow = "infuse IV at 2 mL/h for 12 hours";
function views(text: string) {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each(["If dizzy", "หากเวียนศีรษะ", "If zorbix"])("does not authorize a fixed infusion volume from %s alone", lead => {
  for (const wire of views(lead + ", " + flow)) {
    const m = importCanonicalCourse(wire).stages[0].administrations[0];
    expect(m.asNeeded).toBe(true);
    expect(m.method?.text?.toLowerCase()).toBe("infuse");
    expect(m.amounts).toMatchObject([{ rate: { value: 2, unit: "mL/h" } }]);
    expect(m.schedule?.recurrence).toMatchObject({ occurrenceDuration: 12, occurrenceDurationUnit: "h" });
    expect(nextDueDosesDetailed(wire, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage: wire })).toThrow(/no executable frequency or dosing time/i);
  }
});
it("requires the selected pulse comparison for the actual fixed-rate infusion", () => {
  for (const wire of views("If pulse < 60, " + flow)) {
    expect(importCanonicalCourse(wire).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    for (const pulse of [58, 60, 65]) {
      const options = { ...q, evaluateCondition: (condition: MedicationCondition) => evaluateMedicationCondition(condition, { pulse }) };
      const due = nextDueDosesDetailed(wire, options);
      expect(due.length).toBe(pulse < 60 ? 1 : 0);
      if (due.length) expect(due[0]).toMatchObject({ condition: "evaluated", asNeeded: false,
        administration: { amounts: [{ rate: { value: 2 } }] } });
      expect(calculateTotalUnits({ ...options, dosage: wire }).totalUnits).toBe(pulse < 60 ? 24 : 0);
    }
  }
});
it("keeps the negation on an exception to a fixed-rate infusion", () => {
  for (const wire of views("Unless dizzy, " + flow)) {
    expect(importCanonicalCourse(wire).stages[0].administrations[0].predicate).toMatchObject({ kind: "not",
      condition: { kind: "state", name: "dizzy" } });
    for (const answer of [true, false]) {
      const options = { ...q, evaluateCondition: () => answer };
      expect(nextDueDosesDetailed(wire, options)).toHaveLength(answer ? 1 : 0);
      expect(calculateTotalUnits({ ...options, dosage: wire }).totalUnits).toBe(answer ? 24 : 0);
    }
  }
});
it.each([true, false])("does not lend a tablet's noon clock to the indicated infusion (tablet first: %s)", first => {
  const medicine = "Take 2 tablets at 12:00 for 2 days", indicated = "If dizzy, " + flow;
  for (const wire of views(first ? medicine + ". " + indicated : indicated + ". " + medicine)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const tablet = rows.find(a => a.amounts?.[0].quantity?.value === 2);
    expect(tablet?.schedule?.recurrence?.clocks).toEqual(["12:00:00"]);
    expect(tablet?.asNeeded).not.toBe(true);
    expect(rows.find(a => a.amounts?.[0].rate?.value === 2)?.asNeeded).toBe(true);
    for (const answer of [true, false]) expect(nextDueDosesDetailed(wire, { ...q, evaluateCondition: () => answer })
      .map(x => [x.time, x.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2026-12-01T12:00:00+00:00", 2], ["2026-12-02T12:00:00+00:00", 2]]);
  }
});
