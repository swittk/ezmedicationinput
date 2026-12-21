import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

describe("a compact clock list is the Action's Time, not its Object", () => {
  for (const input of [
    "Take 1 tablet at 8am/8pm",
    "Take 1 tablet at 08:00/20:00",
    "รับประทาน 1 เม็ด เวลา 08:00/20:00"
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

describe("separators between written clocks stay inside one Time", () => {
  for (const [input, value] of [
    ["Take 2 puffs at 8am/2pm/8pm", 2],
    ["Take 2 puffs at 8am / 2pm / 8pm", 2],
    ["Take 1 tablet at 08:00/14:00/20:00", 1],
    ["รับประทาน 1 เม็ด เวลา 08:00/14:00/20:00", 1]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "14:00:00", "20:00:00"]);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(value);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

it.each([
  ["en", "Take 1 tablet at 06:00 and 12:00 and 18:00 before meals"],
  ["th", "รับประทาน 1 เม็ด เวลา 06:00 และ 12:00 และ 18:00 ก่อนอาหาร"]
])("keeps each authored clock and the single meal qualification (%s)", (locale, text) => {
  const result = parseSig(text, { locale });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const member = stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.clocks).toEqual(["06:00:00", "12:00:00", "18:00:00"]);
    expect(member.additionalInstructions?.map(row => row.text)).toEqual(["before food"]);
  }
});
