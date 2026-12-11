import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["ชีพจรต่ำกว่า 60 ครั้งต่อนาที", "lt", "ครั้งต่อนาที", [false, true, true]],
  ["ชีพจรต่ำกว่า60ครั้งต่อนาที", "lt", "ครั้งต่อนาที", [false, true, true]],
  ["ชีพจร < 60 ครั้ง/นาที", "lt", "ครั้ง/นาที", [false, true, true]],
  ["ชีพจรไม่ต่ำกว่า 60 ครั้ง ต่อ นาที", "ge", "ครั้ง ต่อ นาที", [true, false, false]],
  ["ชีพจรต่ำกว่า 60 bpm", "lt", "bpm", [false, true, true]]
] as const)("keeps the authored rate in the numeric hold %s", (guard, operation, unit, permitted) => {
  const parsed = parseSig("กิน 1 เม็ดก่อนนอน งดยาถ้า" + guard, { locale: "th" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const predicate = members[0].predicate!;
    expect(predicate).toMatchObject({ kind: "not", condition: {
      kind: "measurement", name: "ชีพจร", operation, value: 60, unit, text: guard
    } });
    expect(hasUntranslatedText(dosage, "en")).toBe(unit !== "bpm");
    expect(evaluateMedicationCondition(predicate, {})).toBeUndefined();
    for (const [i, pulse] of [50, 60, 80].entries()) {
      const evaluateCondition = (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(p, { ชีพจร: pulse });
      expect(evaluateCondition(predicate)).toBe(permitted[i]);
    }
  }
});

it("executes the bound bedtime dose only on the permitted side of the threshold", () => {
  const parsed = parseSig("กิน 1 เม็ดก่อนนอน งดยาถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที", { locale: "th" });
  const from = "2027-01-04T00:00:00Z";
  for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    for (const pulse of [50, 60]) {
      const options = { from, orderedAt: from, timeZone: "UTC", limit: 1, eventClock: { HS: "21:00" },
        evaluateCondition: (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(p, { ชีพจร: pulse }) };
      expect(nextDueDoses(dosage, options)).toEqual(pulse < 60 ? [] : ["2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(pulse < 60 ? 0 : 1);
    }
  }
});

it("preserves a qualitative pulse state", () => {
  const p = parseSig("กิน 1 เม็ดทุกวัน งดยาถ้าชีพจรผิดปกติ", { locale: "th" });
  const predicate = p.meta.canonical.course!.stages[0].administrations[0].predicate!;
  expect(predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "ชีพจรผิดปกติ" } });
  expect(evaluateMedicationCondition(predicate, { ชีพจร: 60 })).toBeUndefined();
});
