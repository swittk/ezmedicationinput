import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse, toFhirR5Dosages,
  type FhirR6DosageInstruction, type FormatOptions
} from "../src/index";

describe("FULL6292439675 complete temporal instruction display", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2 } as const;
  const expectedTimes = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
  const cases = [
    {
      name: "B08-terminal-period",
      id: "selected-time",
      text: "If you miss a dose, resume at the usual time the next day.",
      display: "If you miss a dose, resume at the usual time the next day",
      translated: "หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป",
      expected: "หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป",
      absent: "If you miss a dose, resume at the usual time the next day"
    },
    {
      name: "B08-decimal-boundary-control",
      id: "clinic-decimal-time",
      text: "Resume in 1.5 hours at the usual time.",
      display: "Resume in 15 hours at the usual time",
      translated: "ข้อความของรหัสที่ไม่ตรงกับประโยค",
      expected: "Resume in 1.5 hours at the usual time",
      absent: "ข้อความของรหัสที่ไม่ตรงกับประโยค"
    },
    {
      name: "B08-internal-punctuation-control",
      id: "clinic-punctuated-time",
      text: "If dizzy, stop at the usual time.",
      display: "If dizzy stop at the usual time",
      translated: "ข้อความของรหัสที่ไม่ตรงกับประโยค",
      expected: "If dizzy, stop at the usual time",
      absent: "ข้อความของรหัสที่ไม่ตรงกับประโยค"
    }
  ];

  for (const row of cases) it(row.name, () => {
    const fixture: { r6: FhirR6DosageInstruction; options: FormatOptions } = {
      r6: { step: [{ component: [{
        method: { text: "Take" },
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        additionalInstruction: [{
          id: row.id, text: row.text,
          coding: [{
            system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "usual-regimen-time",
            display: row.display, _display: { id: "time-display", extension: [{
              url: "http://hl7.org/fhir/StructureDefinition/translation",
              extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: row.translated }]
            }] }, version: "clinic-2027"
          }],
          extension: [{ url: "urn:clinic:time-note", valueString: "retain complete time label" }]
        }]
      }] }] },
      options: { locale: "th", realizationMode: "normalized" }
    };
    const original = structuredClone(fixture);
    const source = structuredClone(fixture.r6);
    const views = [
      importCanonicalCourse(source), structuredClone(toFhirR5Dosages(source)), structuredClone(source)
    ];
    expect(source).toStrictEqual(original.r6);
    for (const input of views) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const course = importCanonicalCourse(input);
      const savedCourse = structuredClone(course);
      const short = formatSig(input, "short", options), long = formatSig(input, "long", options);
      expect(short).toContain("1");
      expect(short).toContain("08:00");
      expect(long.split(row.expected)).toHaveLength(2);
      expect(long).not.toContain(row.absent);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.step![0].component[0].additionalInstruction)
        .toStrictEqual(fixture.r6.step![0].component[0].additionalInstruction);
      expect(nextDueDoses(input, query)).toStrictEqual(expectedTimes);
      expect(nextDueDosesDetailed(input, query).map(value => value.time)).toStrictEqual(expectedTimes);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(hasUntranslatedText(input, "th")).toBe(row.name !== "B08-terminal-period");
      expect(options).toStrictEqual(fixture.options);
      expect(course).toStrictEqual(savedCourse);
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(original);
  });
});
