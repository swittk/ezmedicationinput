import { describe, expect, it } from "vitest";
import {
  EventTiming as Q628Event, FhirPeriodUnit, calculateTotalUnits, formatSig,
  hasUntranslatedText, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 clinical openings and admitted doses", () => {
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, timeZone: "UTC", limit: 10 };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  type Input = Parameters<typeof nextDueDoses>[0];
  function due(input: Input, options: Parameters<typeof nextDueDoses>[1], expected: [string, number][]) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(dose => [
      dose.time, dose.administration.amounts[0].quantity?.value
    ])).toEqual(expected);
    expect({ input, options }).toStrictEqual(before);
  }
  it("I09 keeps a qualified bedtime instruction separate from a bare clock qualifier", () => {
    for (const bare of [false, true]) for (const frequency of [1, 2]) {
      const row = {
        method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, frequency, timeOfDay: ["22:00:00"], when: [Q628Event["Before Sleep"]] } },
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "21029003",
          display: bare ? "At bedtime" : "30 minutes before bedtime" }] }]
      };
      const options = { ...utc, from: start, limit: 2, eventClock: { HS: "21:00" } };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        due(input, options, frequency === 1
          ? [["2027-01-02T22:00:00+00:00", 1], ["2027-01-03T22:00:00+00:00", 1]]
          : [["2027-01-02T21:00:00+00:00", 1], ["2027-01-02T22:00:00+00:00", 1]]);
        const origins = nextDueDosesDetailed(input, options).map(dose => dose.origins);
        const anchor = { kind: "anchor", code: "HS" }, clock = { kind: "clock", clock: "22:00:00" };
        expect(origins).toEqual(frequency === 1 ? [[anchor, clock], [anchor, clock]] : [[anchor], [clock]]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: frequency, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        const label = bare ? "" : " 30 minutes before bedtime.";
        expect(en).toBe((frequency === 1 ? "Take 1 tablet once daily at bedtime at 10:00 pm."
          : "Take 1 tablet twice daily at bedtime and at 10:00 pm.") + label);
        expect(th).toBe((frequency === 1 ? "รับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00."
          : "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง ก่อนนอน และ เวลา 22:00.") + label);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I09 requires the full time translation on an independent coded display", () => {
    const extension = (valueString: string) => ({ extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString }]
    }] });
    for (const translation of [undefined, "ก่อนนอน", "ก่อนนอน 30 นาที"]) {
      const display = "30 minutes before bedtime";
      const row = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, timeOfDay: ["22:00:00"], when: [Q628Event["Before Sleep"]] } },
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "21029003",
          display, ...(translation ? { _display: extension(translation) } : {}) }] }]
      };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        const complete = translation === "ก่อนนอน 30 นาที";
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00. " + (complete ? translation : display) + ".");
        expect(hasUntranslatedText(input, "th")).toBe(!complete);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
