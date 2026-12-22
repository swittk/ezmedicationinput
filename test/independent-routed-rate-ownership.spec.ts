import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type MedicationCondition } from "../src";

const at = "2026-12-01T00:00:00Z", q = { orderedAt: at, from: at, timeZone: "UTC", limit: 8,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
const low = "Infuse IV at 2 mL/h for 12 hours", high = "Infuse IV at 3 mL/h for 4 hours";
function forms(text: string) {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([[low + ". " + high + ".", [2, 3], [12, 4]],
  [high + ". " + low, [3, 2], [4, 12]]] as const)("keeps each routed infusion and its own run time in %s", (text, rates, hours) => {
  for (const wire of forms(text)) {
    const rows = nextDueDosesDetailed(wire, q);
    expect(rows.map(r => r.administration.amounts?.[0].rate?.value)).toEqual(rates);
    expect(rows.map(r => r.administration.schedule?.recurrence?.occurrenceDuration)).toEqual(hours);
    expect(calculateTotalUnits({ ...q, dosage: wire })).toMatchObject({ totalUnits: 36, unit: "mL" });
  }
});
it.each([true, false])("does not substitute an optional infusion for a separately required rate (optional first: %s)", first => {
  const optional = "If dizzy, " + low;
  for (const wire of forms(first ? optional + ". " + high + "." : high + ". " + optional)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => !!r.asNeeded)).toEqual(first ? [true, false] : [false, true]);
    const due = nextDueDosesDetailed(wire, q);
    expect(due.map(d => [d.administration.amounts?.[0].rate?.value, d.administration.schedule?.recurrence?.occurrenceDuration]))
      .toEqual([[3, 4]]);
    expect(() => calculateTotalUnits({ ...q, dosage: wire })).toThrow(/no executable frequency or dosing time/i);
  }
});
it("keeps all three actual rate owners and only consults pulse for the final infusion", () => {
  const third = "If pulse < 60, infuse IV at 5 mL/h for 2 hours.";
  for (const wire of forms("If dizzy, " + low + ". " + high + ". " + third)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0].rate?.value, r.schedule?.recurrence?.occurrenceDuration])).toEqual([[2,12],[3,4],[5,2]]);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[1].predicate).toBeUndefined();
    expect(rows[2].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    for (const pulse of [55, 65]) {
      const options = { ...q, evaluateCondition: (c: MedicationCondition) => evaluateMedicationCondition(c, { pulse }) };
      expect(nextDueDosesDetailed(wire, options).map(d => d.administration.amounts?.[0].rate?.value))
        .toEqual(pulse < 60 ? [3, 5] : [3]);
    }
  }
});
it.each([true, false])("retains a distinct two-tablet noon schedule next to a routed infusion (tablet first: %s)", first => {
  const tablet = "Take 2 tablets at 12:00 for 2 days";
  for (const wire of forms(first ? tablet + ". " + low + "." : low + ". " + tablet + ".")) {
    const rows = nextDueDosesDetailed(wire, q);
    expect(rows.map(d => [d.time, d.administration.amounts?.[0].rate?.value, d.administration.amounts?.[0].quantity?.value]))
      .toEqual([["2026-12-01T00:00:00+00:00", 2, undefined], ["2026-12-01T12:00:00+00:00", undefined, 2],
        ["2026-12-02T12:00:00+00:00", undefined, 2]]);
    expect(() => calculateTotalUnits({ ...q, dosage: wire })).toThrow(/cannot sum medication supply/i);
  }
});
