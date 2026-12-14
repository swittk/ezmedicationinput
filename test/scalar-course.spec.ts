import { describe, expect, it } from "vitest";
import { nextDueDoses, parseSig } from "../src";

describe("independently measured phases", () => {
  it.each([
    ["en", "Take 1 tablet by mouth twice daily after meals"],
    ["th", "รับประทาน 1 เม็ด วันละ 2 ครั้ง หลังอาหาร"]
  ] as const)("attaches the %s meal Event to the measured oral administration", (locale, source) => {
    const parsed = parseSig(source, { locale });
    const clauses = parsed.meta.canonical.course!.stages[0].administrations;
    expect(clauses).toHaveLength(1);
    const syntax = clauses[0].syntax!;
    expect(syntax.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(syntax.route?.code).toBe("26643006");
    expect(syntax.site).toBeUndefined();
    expect(syntax.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", when: ["PC"] });
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
      expect(dosage.doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(dosage.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", when: ["PC"] });
    }
  });

  it.each([
    ["en", "2 tablets QID x2d then TID x3d then BID"],
    ["th", "2 เม็ด วันละ 4 ครั้ง เป็นเวลา 2 วัน จากนั้น วันละ 3 ครั้ง เป็นเวลา 3 วัน จากนั้น วันละ 2 ครั้ง"]
  ] as const)("inherits only the measured amount across %s cadence fragments", (locale, source) => {
    const parsed = parseSig(source, { locale });
    const stages = parsed.meta.canonical.course!.stages;
    expect(stages).toHaveLength(3);
    for (const [i, stage] of stages.entries()) {
      const syntax = stage.administrations[0].syntax!;
      expect(syntax.dose).toMatchObject({ value: 2, unit: "tab" });
      expect(syntax.schedule!.frequency).toBe(4 - i);
      expect(syntax.schedule!.duration).toBe([2, 3, undefined][i]);
      expect(source.slice(syntax.raw!.start, syntax.raw!.end)).toBe(syntax.rawText);
      for (const dose of [parsed.fhir[i], parsed.fhirNext.step![i].component[0]]) {
        expect(dose.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
        expect(dose.timing?.repeat?.frequency).toBe(4 - i);
        expect(dose.timing?.repeat?.boundsDuration?.value).toBe([2, 3, undefined][i]);
      }
    }
  });

  it.each([
    ["en", "Prednisone 1 tab QID x2d then TID x3d then BID x4d then daily x5d",
      [[1, 4, 2], [1, 3, 3], [1, 2, 4], [1, 1, 5]]],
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
    ["en", "4 tablets at bedtime for 2 days then 2 tablets in the morning for 3 days then 1 tablet after meals for 4 days"],
    ["th", "4 เม็ด ก่อนนอน เป็นเวลา 2 วัน จากนั้น 2 เม็ด ตอนเช้า เป็นเวลา 3 วัน จากนั้น 1 เม็ด หลังอาหาร เป็นเวลา 4 วัน"]
  ] as const)("keeps each %s named Event on its own measured phase", (locale, source) => {
    const parsed = parseSig(source, { locale });
    const stages = parsed.meta.canonical.course!.stages;
    expect(stages).toHaveLength(3);
    expect(parsed.fhir).toHaveLength(3);
    expect(parsed.fhirNext.step).toHaveLength(3);
    for (const [i, stage] of stages.entries()) {
      const expectedEvent = [["HS"], ["MORN"], ["PC"]][i];
      const value = [4, 2, 1][i];
      const syntax = stage.administrations[0].syntax!;
      expect(syntax.dose).toMatchObject({ value, unit: "tab" });
      expect(syntax.schedule!.when).toEqual(expectedEvent);
      expect(syntax.schedule!.frequency).toBeUndefined();
      expect(syntax.schedule!.duration).toBe(i + 2);
      for (const dosage of [parsed.fhir[i], parsed.fhirNext.step![i].component[0]]) {
        expect(dosage.doseAndRate?.[0].doseQuantity?.value).toBe(value);
        expect(dosage.timing?.repeat?.when).toEqual(expectedEvent);
        expect(dosage.timing?.repeat?.frequency).toBeUndefined();
        expect(dosage.timing?.repeat?.boundsDuration).toMatchObject({ value: i + 2, code: "d" });
      }
    }
  });

  it.each([
    ["en", "2 tablets BID for 2 days then 1 tablet at bedtime for 3 days"],
    ["en", "Take 2 tablets every 6 hours for 2 days then 1 tablet at bedtime for 3 days"],
    ["th", "2 เม็ด วันละ 2 ครั้ง เป็นเวลา 2 วัน จากนั้น 1 เม็ด ก่อนนอน เป็นเวลา 3 วัน"]
  ] as const)("keeps the %s bedtime successor on its single daily position", (locale, source) => {
    const parsed = parseSig(source, { locale });
    const successor = parsed.meta.canonical.course!.stages[1].administrations[0].syntax!;
    expect(successor.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(successor.schedule!.when).toEqual(["HS"]);
    expect(successor.schedule!.period).toBeUndefined();
    for (const dosage of [parsed.fhir[1], parsed.fhirNext.step![1].component[0]]) {
      expect(dosage.timing?.repeat?.when).toEqual(["HS"]);
      expect(dosage.timing?.repeat?.frequency).toBeUndefined();
      expect(dosage.timing?.repeat?.period).toBeUndefined();
    }
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(nextDueDoses(dosage, { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-06T00:00:00Z",
        timeZone: "UTC", limit: 4, eventClock: { HS: "22:00" } })).toEqual(
        [6, 7, 8].map(day => `2027-01-0${day}T22:00:00+00:00`));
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
