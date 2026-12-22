import { expect, it } from "vitest";
import {
  calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const period = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d" as const,
  eventClock: { HS: "22:00" }, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};
const views = (result: ReturnType<typeof parseSig>) =>
  [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => structuredClone(value));

it.each([
  ["Rinse with clean water after use; Use 1 tablet at bedtime", "en", "rinse", "after", 2],
  ["Rinse with clean water before use. Use 1 tablet at bedtime.", "en", "rinse", "before", 2],
  ["ล้างมือหลังใช้ยา; ใช้ 1 เม็ดก่อนนอน", "th", "wash", "after", 2],
  ["ล้างมือก่อนใช้ยา; กิน 1 เม็ดก่อนนอน", "th", "wash", "before", 2],
  ["Rinse with clean water after use.", "en", "rinse", "after", 0]
] as const)("preserves the selected local care and actual medication supply in %s",
  (source, locale, owner, relation, tablets) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of views(parsed)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const care = rows.find(row => row.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === owner));
      const frame = care?.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === owner);
      expect(frame?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({
          role: owner === "rinse" ? "substance" : "site",
          ...(owner === "rinse" ? { conceptId: "clean_water", relation: "with" } : {})
        }),
        expect.objectContaining({ role: "activity", conceptId: "use", relation })
      ]));
      expect(care?.amounts ?? []).toEqual([]);
      expect(care?.schedule).toBeUndefined();
      expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due =>
        [due.time, due.administration.amounts?.[0].quantity?.value])).toEqual(tablets ? [
        ["2027-01-04T22:00:00+00:00", 1], ["2027-01-05T22:00:00+00:00", 1]
      ] : []);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject(tablets ?
        { totalUnits: 2, unit: "tab", quantityKind: "scheduled" } : { totalUnits: 0 });
    }
  });

it("keeps a measured medicinal rinse executable", () => {
  const parsed = parseSig("Rinse mouth with 15 mL of the prescribed solution daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of views(parsed)) {
    expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due =>
      [due.time, due.administration.amounts?.[0].quantity?.value])).toEqual([
      ["2027-01-04T08:00:00+00:00", 15], ["2027-01-05T08:00:00+00:00", 15]
    ]);
    expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({
      totalUnits: 30, unit: "mL", quantityKind: "scheduled"
    });
  }
});
