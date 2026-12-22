import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const period = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d" as const,
  eventClock: { HS: "22:00" }, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};
const views = (result: ReturnType<typeof parseSig>) =>
  [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => structuredClone(value));

it.each([
  ["Rinse with clean water after use; do not rinse with water before use", "en", "after", "before"],
  ["Rinse with clean water before use. Do not rinse with water after use.", "en", "before", "after"],
  ["ล้างด้วยน้ำสะอาดหลังใช้; ห้ามล้างด้วยน้ำก่อนใช้", "th", "after", "before"]
] as const)("keeps both authored care directions on their original signed owners in %s",
  (source, locale, first, second) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of views(parsed)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.find(argument => argument.role === "activity")?.relation])).toEqual([
          ["rinse", undefined, first], ["rinse", "negate", second]
      ]);
      expect(actions[0].args[0]).toMatchObject({ role: "substance", conceptId: "clean_water", relation: "with" });
      expect(actions[1].args[0]).toMatchObject({ role: "substance", conceptId: "water", relation: "with" });
      expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 })).toEqual([]);
    }
  });

it("keeps a separately measured rinse executable beside its signed care instruction", () => {
  const parsed = parseSig("Rinse mouth with 15 mL of the prescribed solution daily. Do not rinse with water before use.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of views(parsed)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toEqual(expect.arrayContaining([
      expect.objectContaining({ polarity: "negate", args: expect.arrayContaining([
        expect.objectContaining({ role: "activity", relation: "before" })
      ]) })
    ]));
    expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due =>
      [due.time, due.administration.amounts?.[0].quantity?.value])).toEqual([
      ["2027-01-04T08:00:00+00:00", 15], ["2027-01-05T08:00:00+00:00", 15]
    ]);
    expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({
      totalUnits: 30, unit: "mL", quantityKind: "scheduled"
    });
  }
});
