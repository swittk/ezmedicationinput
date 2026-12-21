import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z", query = {
  from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day
};
const cases = [
  ["en", "Take 1 tablet at 21:00", "Do not take 1 tablet before 20:00 to 22:00", "Take 3 capsules at 06:00", "Do not take 2 tablets before 20:00 to 22:00"],
  ["th", "รับประทาน 1 เม็ด เวลา 21:00", "ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00", "รับประทาน 3 แคปซูล เวลา 06:00", "ห้ามรับประทาน 2 เม็ด ก่อน 20:00 ถึง 22:00"]
];
function views(text: string) {
  const p = parseSig(text);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}
it.each(cases)("keeps each incomplete measured warning on its own prescription in %s", (_locale, med, warn, capsule, other) => {
  const first = med + " " + warn, second = capsule + " " + other;
  for (const parts of [[first, second], [second, first], [first, second, first, second]]) {
    for (const order of views(parts.join(". ") + ".")) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(parts.length);
      for (let i = 0; i < rows.length; i++) {
        const own = parts[i] === first;
        expect(rows[i].amounts?.[0].quantity?.value).toBe(own ? 1 : 3);
        expect(rows[i].schedule?.recurrence?.clocks).toEqual([own ? "21:00:00" : "06:00:00"]);
        expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate" }]);
        expect(rows[i].syntax?.instructionGraph?.actions?.[0].args.find(a => a.role === "amount")?.quantity?.value).toBe(own ? 1 : 2);
        if (own) expect(rows[i].conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, incompleteClockWindow: true, allocationUnresolved: true });
        else expect(rows[i].conditionTarget).toBeUndefined();
      }
      expect(() => nextDueDoses(order, query)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  }
});

it.each(cases)("does not move a warning to or from an independently timed unqualified medicine in %s", (_locale, med, warn, capsule, other) => {
  for (const parts of [[med + " " + warn, capsule], [capsule, med + " " + warn], [capsule, med + " " + warn, capsule]]) {
    for (const order of views(parts.join(". ") + ".")) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(parts.length);
      for (let i = 0; i < parts.length; i++) {
        if (parts[i] === capsule) {
          expect(rows[i].conditionTarget).toBeUndefined();
          expect(rows[i].syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
        } else expect(rows[i].conditionTarget).toMatchObject({ incompleteClockWindow: true, allocationUnresolved: true });
      }
      expect(() => nextDueDoses(order, query)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  }
  for (const order of views(capsule + " " + other + ".")) {
    expect(nextDueDoses(order, query)).toEqual(["2027-01-04T06:00:00+00:00", "2027-01-05T06:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(21);
  }
});
