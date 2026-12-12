import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

const orders = [
  "Instill 1 drop in the right eye every morning and 2 drops in the left eye at bedtime",
  "instill 2 drops in the right eye every morning and 1 drop in the left eye at bedtime",
  "instill 1 drop in both eyes every morning and 2 drops in both eyes at bedtime"
];

function verifyEyes(count: number) {
  const source = orders.slice(0, count).join(" or ") + " for 2 weeks. Hold the morning dose if dizzy.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(value));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const items = stages[0].administrations;
    expect(items.map(m => [m.amounts?.[0].quantity?.value, m.target?.text,
      m.schedule?.recurrence?.anchors, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [1, "right eye", ["MORN"], 2], [2, "left eye", ["HS"], 2],
      [2, "right eye", ["MORN"], 2], [1, "left eye", ["HS"], 2],
      [1, "both eyes", ["MORN"], 2], [2, "both eyes", ["HS"], 2]
    ].slice(0, count * 2));
    expect(new Set(items.map(m => m.choice?.groupId)).size).toBe(1);
    expect(new Set(items.map(m => m.choice?.branchId)).size).toBe(count);
    const from = "2027-01-04T00:00:00Z";
    for (let i = 0; i < count; i++) {
      const choice = items[i * 2].choice!;
      expect(items[i * 2 + 1].choice).toEqual(choice);
      for (const dizzy of [false, true]) {
        const query = {
          orderedAt: from, from, timeZone: "UTC", limit: 64, eventClock: { MORN: "08:00", HS: "21:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { dizzy })
        };
        expect(nextDueDoses(dosage, query)).toHaveLength(dizzy ? 14 : 28);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
          .toBe((dizzy ? [28, 14, 56] : [42, 42, 84])[i]);
      }
    }
  }
}

it.each([2, 3])("keeps both eye administrations inside each of %i alternatives", verifyEyes);

it("keeps aligned positions together on the observed agenda", () => {
  const original = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...original, applyPositiveModality(text, frame, modality) {
    calls++;
    return original.applyPositiveModality(text, frame, modality);
  } });
  try {
    verifyEyes(2);
    expect(calls).toBeGreaterThan(0);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
