import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
import * as review628034 from "../src";
describe("FULL6280349120 exact measurement text and independent stage boundaries", () => {
  const day = review628034.FhirPeriodUnit.Day, hour = review628034.FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const early = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const first = "2027-01-02T08:00:00+00:00", late = "2027-01-02T20:00:00+00:00";
  const clip = () => ({ value: 1, unit: "d", comparator: "~" as const });
  const forms = (course: review628034.CanonicalCourse) => {
    const output = review628034.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  type Input = ReturnType<typeof forms>[number];
  const due = (input: Input, options: typeof early & { priorCount?: number; priorDoseTimes?: string[] },
               points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(review628034.nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it("I04 compares measurement qualifiers inside selected R6 Boolean predicates under exact policy", () => {
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const clinical = { mode: "clinical" } as const;
    const source = (text: string, value = 90): review628034.FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily(), timeOfDay: ["08:00:00"] } },
      condition: [{ text: "Low blood pressure and dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "all" },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: "mmHg" }, { url: "text", valueString: text }
          ] },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }
          ] }
        ] }]
      }] }]
    }] }] });
    const standing = "SBP < 90 mmHg while standing", seated = "SBP < 90 mmHg while seated";
    for (const [text, other] of [[standing, seated], [seated, standing]]) {
      const left = source(text), right = source(other), changed = source(text, 85);
      const before = structuredClone([left, right, changed, exact, clinical]);
      expect(importCanonicalCourse(left).stages[0].administrations[0].predicate).toMatchObject({
        kind: "all", conditions: [
          { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text },
          { kind: "state", name: "dizziness", expected: true }
        ]
      });
      expect(review628034.compareDosages(left, right, exact).status).toBe("different");
      expect(review628034.areDosagesEquivalent(left, right, exact)).toBe(false);
      for (const policy of [exact, clinical]) {
        expect(review628034.compareDosages(left, source(text), policy).status).toBe("equivalent");
        expect(review628034.compareDosages(left, changed, policy).status).toBe("different");
      }
      expect([left, right, changed, exact, clinical]).toStrictEqual(before);
    }
  });

});
