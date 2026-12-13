import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-01T00:00:00Z";
const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];
}

describe("Clock operands after a complete dose", () => {
  it.each(["between 9 and 11", "between 9 and 11 pm", "between 11 and 1 am", "from 9 to 11"])(
    "keeps a single unresolved daily dose for %s", phrase => {
      for (const dosage of views("Take 1 tablet daily " + phrase)) {
        const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.clockWindow).toBeUndefined();
        expect(nextDueDoses(dosage, options)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...options }))
          .toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
    });

  it.each([
    ["between 08:00 and 11 pm", "08:00:00"],
    ["between 08:30 and 11 pm", "08:30:00"],
    ["between 8:30 and 11 pm", "20:30:00"],
    ["between 9 am and 11 pm", "09:00:00"],
    ["at 08:00-11:00 pm", "08:00:00"],
    ["from 08:00 to 11 pm", "08:00:00"]
  ])("preserves the daily interval %s", (expression, opening) => {
    for (const dosage of views("Take 1 tablet daily " + expression)) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
      expect(members[0].schedule?.recurrence?.clockWindow)
        .toEqual({ start: opening, end: "23:00:00", endInclusive: true });
      expect(nextDueDoses(dosage, options)[0]).toBe("2027-01-01T" + opening + "+00:00");
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(1);
    }
  });

  it("preserves the explicit dose range without an extra clock", () => {
    for (const dosage of views("Take between 1 and 2 tablets daily")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(2);
    }
  });
});
