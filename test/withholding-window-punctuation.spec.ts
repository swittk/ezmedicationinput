import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  ["Take 1 tablet at 8 am and 9 pm. Hold 1 tablet from 8 pm to 9 pm", ["21:00:00"]],
  ["Take 2 tablets at 8 am and 9 pm. Hold 2 tablets from 8 pm to 10 pm", ["21:00:00"]],
  ["Take 1 tablet at 8 am and 9 pm. Hold 1 tablet from 8 pm to 8 am", ["08:00:00", "21:00:00"]],
  ["Take 5 mL at 8 am and 9 pm. Hold 5 mL from 8 pm to 10 pm", ["21:00:00"]],
  ["Take 5 mL at 8 am and 9 pm. Hold 5 mL between 8 pm and 10 pm", ["21:00:00"]],
  ["Take 5 mL at 8 am and 9 pm. Withhold 5 mL from 8 pm to 10 pm", ["21:00:00"]],
  ["รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยา 1 เม็ด ตั้งแต่ 20:00 ถึง 22:00", ["21:00:00"]]
] as const)("keeps the hold on the selected clocks with either terminal spelling of %s", (sentence, selected) => {
  for (const end of ["", "."]) for (const input of views(sentence + end)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const [row] = members;
    expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(row.conditionTarget?.timeOfDay).toEqual(selected);
    expect(row.conditionAllocationUnresolved).toBe(true);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "withhold-administration" } }
    ]);
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, query)).toThrowError(error);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(error);
  }
});

it.each(["Hold 2 tablets from 8 pm to 10 pm", "Hold 1 tablet from 10 pm to 11 pm"])(
  "keeps an unmatched hold as advice without issuing another medication row for %s", text => {
    for (const end of ["", "."]) for (const input of views("Take 1 tablet at 8 am and 9 pm. " + text + end)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      const [row] = members;
      expect(row.conditionTarget?.timeOfDay).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("withhold-administration");
      expect(nextDueDoses(input, query)).toHaveLength(4);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(14);
    }
  });

it("keeps a measured Thai avoidance scoped to the overlapping administration", () => {
  const source = "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งด 1 เม็ด ตั้งแต่ 20:00 ถึง 22:00";
  for (const end of ["", "."]) for (const input of views(source + end)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
    expect(members[0].conditionAllocationUnresolved).toBe(true);
    expect(members[0].syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("avoidance");
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, query)).toThrowError(error);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(error);
  }
});

it.each(["Hold 5 mL in the mouth for 30 seconds", "Hold 5 mL for 30 seconds",
  "Hold 2 mL from 8 pm to 10 pm", "Hold 5 mL from 10 pm to 11 pm"])(
  "keeps a physical or unmatched liquid hold out of the medication schedule for %s", text => {
    for (const input of views("Take 5 mL at 8 am and 9 pm. " + text + ".")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
      expect(members[0].conditionTarget).toBeUndefined();
      expect(nextDueDoses(input, query)).toHaveLength(4);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(70);
    }
  });
