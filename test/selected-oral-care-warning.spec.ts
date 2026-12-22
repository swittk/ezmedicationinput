import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const period = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d" as const,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};
const views = (result: ReturnType<typeof parseSig>) => {
  const r6 = structuredClone(result.fhirNext);
  return [structuredClone(result.meta.canonical.course!), structuredClone(result.fhir), r6, toFhirR5Dosages(r6)];
};

it.each([
  ["rinse mouth after inhalation; do not swallow rinse water", "en", "inhalation", "rinse water"],
  ["Rinse mouth after use; do not swallow the rinse water.", "en", "use", "the rinse water"],
  ["บ้วนปากหลังสูดพ่น; ห้ามกลืนน้ำ", "th", "สูดพ่น", "น้ำ"]
] as const)("keeps the original care and the object of the negative command in %s", (source, locale, activity, fluid) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of views(parsed)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(frames.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["rinse_mouth", undefined], ["swallow", "negate"]
    ]);
    expect(frames[0].args).toEqual([expect.objectContaining({ role: "activity", relation: "after", text: activity })]);
    expect(frames[1].args).toEqual([expect.objectContaining({ role: "substance", conceptId: "water", text: fluid })]);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 })).toEqual([]);
  }
});

it("does not turn an independent dosed rinse into the object of a negative command", () => {
  const parsed = parseSig("Do not swallow; rinse mouth with 15 mL of the prescribed solution daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of views(parsed)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(frames).toEqual(expect.arrayContaining([
      expect.objectContaining({ predicate: expect.objectContaining({ lemma: "swallow" }), polarity: "negate", args: [] }),
      expect.objectContaining({ predicate: expect.objectContaining({ lemma: "rinse_mouth" }), args:
        expect.arrayContaining([expect.objectContaining({ role: "amount", quantity: { value: 15, unit: "mL" } })]) })
    ]));
    expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({ totalUnits: 30, unit: "mL", quantityKind: "scheduled" });
  }
});
