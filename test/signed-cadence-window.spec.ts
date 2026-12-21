import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const instant = "2027-01-04T00:00:00Z", query = {
  from: instant, orderedAt: instant, timeZone: "UTC", limit: 1, durationValue: 7, durationUnit: FhirPeriodUnit.Day
};
const cases = [
  ["en", "Take 1 tablet daily", "Take 1 tablet at 21:00", "Do not take 1 tablet daily before 20:00 to 22:00", "if dizzy", "Take 3 capsules at 06:00", "Do not take 2 tablets daily before 20:00 to 22:00"],
  ["th", "รับประทาน 1 เม็ด วันละครั้ง", "รับประทาน 1 เม็ด เวลา 21:00", "ห้ามรับประทาน 1 เม็ด วันละครั้ง ก่อน 20:00 ถึง 22:00", "ถ้าเวียนศีรษะ", "รับประทาน 3 แคปซูล เวลา 06:00", "ห้ามรับประทาน 2 เม็ด วันละครั้ง ก่อน 20:00 ถึง 22:00"]
];
function views(source: string) {
  const p = parseSig(source);
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))];
}
const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
it.each(cases)("uses the signed cadence and local predicate without replacing the measured standing clock (%s)", (_l, _ordinary, timed, warning, condition) => {
  for (const order of views(timed + " " + warning + " " + condition + ".")) {
    const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(rows[0].conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, incompleteClockWindow: true,
      allocationUnresolved: true, condition: { kind: "not" } });
    const tested = (dizzy: boolean) => ({ ...query, evaluateCondition: (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(p, { dizzy, "เวียนศีรษะ": dizzy }) });
    expect(nextDueDoses(order, tested(false))).toEqual(["2027-01-04T21:00:00+00:00"]);
    expect(calculateTotalUnits({ ...tested(false), dosage: order }).totalUnits).toBe(7);
    expect(() => nextDueDoses(order, tested(true))).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ ...tested(true), dosage: order })).toThrowError(unresolved);
  }
});
it.each(cases)("preserves the two measured recipients and their independently cadenced warnings (%s)", (_l, daily, _timed, warning, _condition, capsules, other) => {
  const tab = daily + " " + warning, cap = capsules + " " + other;
  for (const groups of [[tab, cap], [cap, tab], [tab, cap, tab, cap]]) for (const order of views(groups.join(". ") + ".")) {
    const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(groups.length);
    for (let i = 0; i < rows.length; i++) {
      const tablet = groups[i] === tab, row = rows[i], actions = row.syntax?.instructionGraph?.actions;
      expect(row.amounts?.[0].quantity).toMatchObject({ value: tablet ? 1 : 3, unit: tablet ? "tab" : "cap" });
      expect(actions).toHaveLength(1);
      expect(actions?.[0].polarity).toBe("negate");
      expect(actions?.[0].args.find(arg => arg.role === "amount")?.quantity?.value).toBe(tablet ? 1 : 2);
      if (tablet) {
        expect(row.schedule?.recurrence?.frequency).toBe(1);
        expect(row.conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, incompleteClockWindow: true, allocationUnresolved: true });
      } else {
        expect(row.schedule?.recurrence?.clocks).toEqual(["06:00:00"]);
        expect(row.conditionTarget).toBeUndefined();
      }
    }
    expect(() => nextDueDoses(order, query)).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(unresolved);
  }
});
