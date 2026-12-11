import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" } };

it.each([
  { target: "affected area", volume: 2, timing: "twice daily", evening: "20:00" },
  { target: "face", volume: 1, timing: "in the morning and evening", evening: "18:00" }
])("uses the prepared volume when applying the foam to the $target", ({ target, volume, timing, evening }) => {
  const parsed = parseSig(`Pour ${volume} mL into the palm, rub to form foam, then apply to the ${target} ${timing}.`);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: volume, unit: "mL" } }]);
    expect(member.syntax?.site?.text).toBe(target);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["pour", "rub", "apply"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(actions[1].args).toMatchObject([{ role: "result", text: "foam" }]);
    expect(actions[2].args).toContainEqual(expect.objectContaining({ role: "site", text: "the " + target }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("rub to form foam");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถูให้เกิดฟอง");
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", `2027-01-04T${evening}:00+00:00`
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: volume * 14, unit: "mL", quantityKind: "scheduled" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("uses a separately measured application after making foam", () => {
  const parsed = parseSig("Pour 1 mL into the palm, rub to form foam, then apply 2 g to the affected area twice daily.");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: 2, unit: "g" } }]);
    expect(member.syntax!.instructionGraph!.actions[0].args)
      .toContainEqual(expect.objectContaining({ role: "amount", text: "1 mL" }));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 28, unit: "g", quantityKind: "scheduled" });
  }
});
