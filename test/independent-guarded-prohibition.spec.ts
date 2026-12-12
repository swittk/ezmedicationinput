import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, parseSig
} from "../src";

it.each([
  ["งดกิน 1 เม็ดวันละ 2 ครั้ง", "BID"],
  ["ห้ามกิน 1 เม็ดทุก 6 ชั่วโมง", "Q6H"],
  ["ห้ามกิน 1 เม็ดเวลา 08:00 น.", "08:00:00"]
])("keeps %s under its own prohibition, with an independent affirmative dose", (prohibited, time) => {
  const result = parseSig("ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที " + prohibited +
    "; ถ้าความดันตัวบนเกิน 160 ให้กิน 2 เม็ดก่อนนอน", { locale: "th" });
  const graph = result.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions).toMatchObject([{ polarity: "negate", predicate: { lemma: "take" } }]);
  expect(graph.actions[0].args).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "time", normalized: time }),
    expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 1 }) })
  ]));
  expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
    condition: { measurement: { name: "ชีพจร", operation: "lt", value: 60 } } }]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toMatchObject([{ amounts: [{ quantity: { value: 2, unit: "tab" } }],
      predicate: { name: "sbp", operation: "gt", value: 160 }, schedule: { recurrence: { anchors: ["HS"] } } }]);
    for (const [pulse, sbp, units] of [[59, 160, 0], [60, 161, 2], [60, 160, 0]]) {
      const total = calculateTotalUnits({
        dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { HS: "22:00" }, durationUnit: FhirPeriodUnit.Day, durationValue: 1,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp, "ชีพจร": pulse })
      });
      expect(total.totalUnits).toBe(units);
    }
  }
});

it("keeps the two measured heads across doubled punctuation without promoting preparatory handwashing", () => {
  const suffix = ";; If pulse < 60, take 2 tablets at bedtime";
  const doses = parseSig("Take 1 tablet at 8 a.m" + suffix);
  expect(doses.fhir).toMatchObject([
    { doseAndRate: [{ doseQuantity: { value: 1 } }], timing: { repeat: { timeOfDay: ["08:00:00"] } } },
    { doseAndRate: [{ doseQuantity: { value: 2 } }], timing: { repeat: { when: ["HS"] } } }
  ]);
  const wash = parseSig("Wash hands" + suffix);
  expect(wash.fhir).toHaveLength(1);
  expect(wash.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" } }]);
});
