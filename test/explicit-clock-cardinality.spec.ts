import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src";

describe("independent daily count and clock positions", () => {
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const code = "frequency-clock-count-conflict";
  const pair = ["08:00:00", "20:00:00"];
  const triple = ["08:00:00", "14:00:00", "20:00:00"];
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };

  it("keeps both facts visible and withholds execution when required clock positions exceed the count", () => {
    for (const [source, frequency, clocks, abbreviation] of [
      ["Take 1 tablet once daily at 08:00 and 20:00", 1, pair, "QD"],
      ["Take 1 tablet twice daily at 08:00, 14:00 and 20:00", 2, triple, "BID"],
      ["รับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 และ 20:00 น.", 1, pair, "QD"],
      ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เวลา 08:00, 14:00 และ 20:00 น.", 2, triple, "BID"]
    ] as const) {
      const result = parseSig(source);
      expect(result.warnings.some(w => w.includes(code))).toBe(true);
      expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(clocks);
      for (const dosage of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)) as FhirDosage[], JSON.parse(JSON.stringify(result.fhirNext)) as FhirR6DosageInstruction]) {
        const before = JSON.stringify(dosage);
        const schedule = importCanonicalCourse(dosage).stages[0].administrations[0].schedule;
        expect(schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d", clocks });
        expect(schedule?.code?.coding?.[0].code).toBe(abbreviation);
        const english = formatSig(dosage, "long", en);
        const thai = formatSig(dosage, "long", th);
        expect(english).toContain(frequency === 1 ? "once daily" : "twice daily");
        expect(thai).toMatch(frequency === 1 ? /วันละ(?:\s*1\s*)?ครั้ง/ : /วันละ\s*2\s*ครั้ง/);
        for (const clock of clocks) expect(thai).toContain(clock.slice(0, 5));
        expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code }));
        expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(expect.objectContaining({ code }));
        expect(JSON.stringify(dosage)).toBe(before);
      }
    }
  });

  it("checks independent standard R5 and R6 daily counts without relying on a source annotation", () => {
    for (const [frequency, abbreviation, timeOfDay] of [[1, "QD", pair], [2, "BID", triple]] as const) {
      const component = {
        timing: { code: { coding: [{ system, code: abbreviation }] },
          repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
      };
      const r5: FhirDosage = structuredClone(component);
      const r6: FhirR6DosageInstruction = { step: [{ component: [component] }] };
      for (const wire of [r5, r6]) {
        const saved = structuredClone(wire);
        for (const dosage of [wire, importCanonicalCourse(wire)]) {
          expect(formatSig(dosage, "long", en)).toContain(frequency === 1 ? "once daily" : "twice daily");
          expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code }));
          expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(expect.objectContaining({ code }));
        }
        expect(wire).toStrictEqual(saved);
      }
    }
  });

  it("executes all distinct positions for bare periods and matching counts", () => {
    for (const source of [
      "Take 1 tablet daily at 08:00 and 20:00",
      "Take 1 tablet twice daily at 08:00 and 20:00.",
      "Take 1 tablet at 08:00 and 20:00 every day"
    ]) {
      const result = parseSig(source);
      expect(result.warnings.some(w => w.includes(code))).toBe(false);
      for (const dosage of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)]) {
        expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(
          ["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(14);
      }
    }
  });

  it("distinguishes coincident times and keeps opaque daily labels out of the count proof", () => {
    const cases: Array<[NonNullable<FhirDosage["timing"]>["code"], string[], number]> = [
      [{ coding: [{ system, code: "QD" }] }, ["08:00:00", "08:00:00.000"], 7],
      [{ coding: [{ system: "urn:local:rounds", code: "QD" }] }, pair, 14],
      [{ text: "QD" }, pair, 14],
      [undefined, pair, 14]
    ];
    for (const [concept, timeOfDay, units] of cases) {
      const dosage: FhirDosage = {
        timing: { code: concept,
          repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: [...timeOfDay] } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
      };
      if (concept?.text === "QD") {
        const label = formatSig(dosage, "long", en);
        expect(label).toContain("QD");
        expect(label).not.toContain("once daily");
      }
      expect(nextDueDosesDetailed(dosage, query)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(units);
    }
  });
});
