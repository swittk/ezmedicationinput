import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("independently measured phases", () => {
  it.each([
    ["en", "4 tablets QID for 2 days then 3 tablets TID for 3 days then 2 tablets BID for 4 days then 1 tablet daily for 5 days",
      [[4, 4, 2], [3, 3, 3], [2, 2, 4], [1, 1, 5]]],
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
});
