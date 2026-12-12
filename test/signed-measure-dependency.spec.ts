import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

function views(source: string, locale: "en" | "th") {
  const p = parseSig(source, { locale });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

for (const [source, locale, verb, unit, hasSeparateTablet] of [
  ["Do not use 1 drop in the right eye every morning on Wednesday, skip the evening dose if dizzy.", "en", "use", "drop", false],
  ["Do not use 1 drop in the right eye every morning on Wednesday.", "en", "use", "drop", false],
  ["Do not use 1 drop every morning on Wednesday, skip the evening dose if dizzy.", "en", "use", "drop", false],
  ["Do not use 1 drop in the right eye every morning, skip the evening dose if dizzy.", "en", "use", "drop", false],
  ["Do not use 1 drop in the right eye every morning on Wednesday, skip the evening dose.", "en", "use", "drop", false],
  ["Do not use 1 drop in the right eye every morning on Wednesday; skip the evening dose if dizzy.", "en", "use", "drop", false],
  ["Do not instill 1 drop in the right eye every morning on Wednesday, skip the evening dose if dizzy.", "en", "instill", "drop", false],
  ["Do not take 1 tablet every morning on Wednesday, skip the evening dose if dizzy.", "en", "take", "tab", false],
  ["Do not use 1 drop in the right eye every morning on Wednesday, take 1 tablet daily.", "en", "use", "drop", true],
  ["ห้ามหยอดยา 1 หยด ที่ตาขวา ทุกเช้าวันพุธ งดยามื้อเย็นถ้าเวียนศีรษะ", "th", "instill", "drop", false],
] as const) {
  it("retains the measured prohibition in " + source, () => {
    for (const wire of views(source, locale)) {
      const dosage = JSON.parse(JSON.stringify(wire));
      const { stages } = importCanonicalCourse(dosage);
      const rows = stages.reduce((rows, stage) => rows.concat(stage.administrations), [] as typeof stages[number]["administrations"]);
      const actions = rows.map(row => row.syntax?.instructionGraph?.actions ?? []);
      const warning = actions.map(items => items.find(action => action.predicate.lemma === verb && action.polarity === "negate")).find(Boolean);
      expect(warning?.args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: expect.objectContaining({ value: 1, unit })
      }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not " + verb);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้าม");
      // A separate tablet may still be due. The prohibited drop never is.
      for (const row of rows) for (const amount of row.amounts ?? []) {
        expect(amount.quantity?.unit).not.toBe(unit);
      }
      if (!hasSeparateTablet) {
        expect(nextDueDoses(dosage, { ...week, limit: 1 })).toEqual([]);
        expect(() => calculateTotalUnits({ ...week, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
      }
    }
  });
}

for (const [source, locale] of [
  ["Use 1 drop in the right eye every morning on wednesday, skip the evening dose if dizzy.", "en"],
  ["หยอดยา 1 หยด ที่ตาขวา ทุกเช้าวันพุธ งดยามื้อเย็นถ้าเวียนศีรษะ", "th"],
] as const) {
  it("keeps the affirmative Wednesday dose in " + source, () => {
    for (const wire of views(source, locale)) {
      const dosage = JSON.parse(JSON.stringify(wire));
      // The separate guard needs an actual answer for the symptomatic state.
      const options = locale === "th" ? { ...week, evaluateCondition: (condition: MedicationCondition) =>
        evaluateMedicationCondition(condition, { เวียนศีรษะ: false }) } : week;
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ totalUnits: 1, unit: "drop" });
      expect(nextDueDoses(dosage, { ...options, limit: 1 })).toEqual(["2027-01-06T08:00:00+00:00"]);
    }
  });
}
