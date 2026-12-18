import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, everyDayClocks: ["08:00", "20:00"], limit: 3 };

it.each([
  "Rinse mouth with 15 mL saline, apply 1 g gel BID",
  "Rinse mouth with 15 mL saline then apply 1 g gel BID",
  "Clean wound with 15 mL warm saline then apply 1 g ointment BID",
])("keeps the measured material local to the procedure in %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.meta.canonical.clauses.filter(clause => clause.dose?.value != null).map(clause =>
    [clause.dose?.value, clause.dose?.unit, clause.schedule?.frequency])).toEqual([[1, "g", 2]]);
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts ?? []).map(amount => amount.quantity?.value)).toEqual([1]);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual([
      source.startsWith("Rinse") ? "rinse_mouth" : "clean", "apply"
    ]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: "substance", relation: "with", quantity: { value: 15, unit: "mL" }
    }));
    expect(nextDueDosesDetailed(dosage, query).map(due => due.administration.amounts[0].quantity?.value))
      .toEqual([1, 1, 1]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 14, unit: "g" });
  }
});

it("does not compute administrations or supply from an incomplete conditional procedure", () => {
  const parsed = parseSig("Rinse mouth with 15 mL saline only if needed then apply 1 g gel BID");
  expect(parsed.meta.leftoverText).toContain("only if needed");
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow();
  }
});
