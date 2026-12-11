import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, getAdviceLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, registerAdviceLocaleAdapter, toFhirR5Dosages
} from "../src";
import { parseMedicationGuard } from "../src/hpsg/constructions";

const prefix = "Give 5 mL every 6 hours if ";
const observation = "temperature is over 38 C for 2 hours";
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day
};

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["no more than 4 doses per day", "", 4],
  ["maximum 4 doses per day", "", 4],
  ["no more than 3 times per day", " no more than 3 times per day", undefined],
  ["up to 3 times", " up to 3 times", undefined],
  ["no more than 3 episodes per day", " no more than 3 episodes per day", undefined],
  ["no more than 4 times per day maximum 3 doses per day", " no more than 4 times per day", 3],
  [", no more than 3 times per day", "", 3]
] as const)("keeps the observation separate from an administration limit in %s", (tail, suffix, cap) => {
  const source = prefix + observation + (tail.startsWith(",") ? "" : " ") + tail + ".";
  const predicate = { kind: "text", text: observation + suffix };
  expect(parseMedicationGuard(source)?.condition).toEqual(predicate);
  for (const v of views(source)) {
    const before = JSON.stringify(v);
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.predicate).toEqual(predicate);
    const r = m.schedule?.recurrence;
    expect(r).toMatchObject({ period: 6, periodUnit: "h" });
    expect(r?.occurrenceCap?.max).toBe(cap);
    expect(r?.countMax).toBeUndefined();
    expect(r?.courseLength).toBeUndefined();
    expect(r?.anchors).toBeUndefined();
    const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { temperature: 39 });
    expect(evaluateCondition(m.predicate!)).toBeUndefined();
    expect(nextDueDoses(v, { ...query, evaluateCondition })).toEqual([]);
    expect(calculateTotalUnits({ ...query, dosage: v, evaluateCondition }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: (cap ?? 4) * 5, unit: "mL", quantityKind: "maximum"
    });
    for (const locale of ["en", "th"]) {
      expect(formatSig(v, "long", { locale, realizationMode: "normalized" })).toContain(predicate.text);
    }
    expect(JSON.stringify(v)).toBe(before);
  }
});

it("keeps a configured observation window with the last disjunct", () => {
  const en = getAdviceLocaleAdapter("en");
  try {
    registerAdviceLocaleAdapter({ ...en, medicationConditions: {
      ...en.medicationConditions!, observationWindow: /^(.+?) over the preceding two hours$/iu
    } });
    const condition = "temperature is over 38 C over the preceding two hours no more than 3 times per day";
    for (const v of views(prefix + "SBP < 90 or " + condition)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.predicate).toMatchObject({ kind: "any", conditions: [
        { kind: "measurement", name: "sbp", value: 90 }, { kind: "text", text: condition }
      ] });
      expect(m.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(evaluateMedicationCondition(m.predicate!, { sbp: 85 })).toBe(true);
      expect(evaluateMedicationCondition(m.predicate!, { sbp: 95, temperature: 39 })).toBeUndefined();
    }
  } finally { registerAdviceLocaleAdapter(en); }
});
