import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("independently measured phases", () => {
  it.each([
    ["en", "4 tablets QID for 2 days then 3 tablets TID for 3 days then 2 tablets BID for 4 days then 1 tablet daily for 5 days",
      [[4, 4, 2], [3, 3, 3], [2, 2, 4], [1, 1, 5]]],
    ["en", "Take 2 tablets daily for 5 days then take 1 tablet twice daily for 3 days", [[2, 1, 5], [1, 2, 3]]],
    ["th", "2 เม็ด วันละ 2 ครั้ง เป็นเวลา 3 วัน จากนั้น 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 5 วัน",
      [[2, 2, 3], [1, 1, 5]]]
  ] as const)("keeps each %s amount, cadence, duration and source together", (locale, source, expected) => {
    const parsed = parseSig(source, { locale });
    const stages = parsed.meta.canonical.course!.stages;
    expect(stages).toHaveLength(expected.length);
    expect(parsed.fhir).toHaveLength(expected.length);
    expect(parsed.fhirNext.step).toHaveLength(expected.length);
    for (let index = 0; index < expected.length; index++) {
      const [value, frequency, days] = expected[index];
      const { syntax } = stages[index].administrations[0];
      expect(syntax!.dose).toMatchObject({ value, unit: "tab" });
      expect(syntax!.schedule).toMatchObject({ frequency, period: 1, periodUnit: "d", duration: days, durationUnit: "d" });
      expect(source.slice(syntax!.raw!.start, syntax!.raw!.end)).toBe(syntax!.rawText);
      for (const dosage of [parsed.fhir[index], parsed.fhirNext.step![index].component[0]]) {
        expect(dosage.doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
        expect(dosage.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d",
          boundsDuration: { value: days, code: "d" } });
      }
    }
  });

  it.each([
    ["en", "2 tablets at 06:00 and 1 tablet at 12:00 and 3 tablets at 20:00"],
    ["en", "Take 2 tablets at 06:00 and 1 tablet at 12:00 and 3 tablets at 20:00"],
    ["th", "รับประทาน 2 เม็ด เวลา 06:00 และ 1 เม็ด เวลา 12:00 และ 3 เม็ด เวลา 20:00"]
  ] as const)("assigns each %s clock to its own measured dose", (locale, source) => {
    const parsed = parseSig(source, { locale });
    const clocks = ["06:00:00", "12:00:00", "20:00:00"];
    const values = [2, 1, 3];
    const stages = parsed.meta.canonical.course!.stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(3);
    for (const [i, administration] of stages[0].administrations.entries()) {
      expect(administration.syntax!.dose).toMatchObject({ value: values[i], unit: "tab" });
      expect(administration.syntax!.schedule!.timeOfDay).toEqual([clocks[i]]);
      for (const dosage of [parsed.fhir[i], parsed.fhirNext.step![0].component[i]]) {
        expect(dosage.doseAndRate?.[0].doseQuantity?.value).toBe(values[i]);
        expect(dosage.timing?.repeat?.timeOfDay).toEqual([clocks[i]]);
      }
    }
  });
});
