import { expect, it } from "vitest";
import { EventTiming, FhirPeriodUnit, parseSig } from "../src";

it("keeps each selected Time and daily recurrence on its own measured consequent", () => {
  const source = "If systolic BP below 90 mmHg, take 1 tablet daily; " +
    "If pulse below 60 bpm, take 2 tablets at bedtime; " +
    "If temperature above 38, take 3 tablets each morning; " +
    "If glucose below 70 mg/dL, take 4 tablets at noon";
  const parsed = parseSig(source, { locale: "en" });
  const timetable = [
    { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day },
    { when: [EventTiming["Before Sleep"]] },
    { when: [EventTiming.Morning], period: 1, periodUnit: FhirPeriodUnit.Day },
    { when: [EventTiming.Noon] }
  ];
  const thresholds = [90, 60, 38, 70];
  const operations = ["lt", "lt", "gt", "lt"];
  for (const rows of [parsed.fhir, (parsed.fhirNext.step ?? []).flatMap(step => step.component ?? [])]) {
    expect(rows).toHaveLength(4);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i]).toMatchObject({
        condition: [{ operation: operations[i], valueQuantity: { value: thresholds[i] } }],
        doseAndRate: [{ doseQuantity: { value: i + 1 } }]
      });
      expect(rows[i].timing?.repeat).toEqual(timetable[i]);
    }
  }
});

it("keeps the course duration separate from the other predicate's bedtime dose", () => {
  const source = "If pulse is below 55 bpm, take 1 tablet at bedtime; " +
    "If systolic BP exceeds 160 mmHg, take 2 tablets daily for one week";
  const parsed = parseSig(source, { locale: "en" });
  for (const rows of [parsed.fhir, (parsed.fhirNext.step ?? []).flatMap(step => step.component ?? [])]) {
    expect(rows).toHaveLength(2);
    expect(rows[0].timing?.repeat).toEqual({ when: [EventTiming["Before Sleep"]] });
    expect(rows[1].timing?.repeat).toMatchObject({
      periodUnit: FhirPeriodUnit.Day, frequency: 1, boundsDuration: { value: 1, code: FhirPeriodUnit.Week }
    });
    expect(rows[1].timing?.repeat?.when).toBeUndefined();
  }
});
