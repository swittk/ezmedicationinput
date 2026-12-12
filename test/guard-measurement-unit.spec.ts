import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

it.each(["ครั้งต่อนาที", "ครั้ง ต่อ นาที"])("keeps the entire %s measurement on the evening hold", unit => {
  const source = "รับประทาน 2 เม็ด ตอนเช้า และ 1 เม็ด ตอนเย็น ถ้าชีพจรต่ำกว่า 60 " + unit + " งดยามื้อเย็น";
  const parsed = parseSig(source, { locale: "th" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].predicate).toBeUndefined();
    expect(members[1].predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60, unit }
    });
    for (const pulse of [59, 60, 61]) {
      const query = {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { MORN: "08:00", EVE: "18:00" },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { "ชีพจร": pulse })
      };
      const day = nextDueDoses(input, { ...query, limit: 4 }).filter(at => at.startsWith("2027-01-04"));
      expect(day).toEqual((pulse < 60 ? ["08:00"] : ["08:00", "18:00"])
        .map(clock => `2027-01-04T${clock}:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
        .toMatchObject({ totalUnits: pulse < 60 ? 2 : 3, unit: "tab" });
    }
  }
});

it("retains an independently authored attachment after the unit", () => {
  const source = "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ต่อสายออกซิเจน งดยามื้อเย็น";
  const parsed = parseSig(source, { locale: "th" });
  const actions = parsed.meta.canonical.clauses[0].instructionGraph?.actions;
  expect(actions?.map(action => action.predicate.lemma)).toEqual(["attach", "withhold-administration"]);
  expect(actions?.[0].sourceText).toBe("ต่อสายออกซิเจน");
});
