import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext)].map(input => structuredClone(input));
}

describe("bounded review advice about a generic medication", () => {
  it.each([
    ["Insert 5 g vaginally at bedtime for 7 days. Avoid medication for 2 days.", "en", 5, "g", "22:00", 7],
    ["Take 1 tablet at noon; Avoid medication for 2 days.", "en", 1, "tab", "12:00", undefined],
    ["สอดยา 5 กรัม ทางช่องคลอด ก่อนนอน 7 วัน หลีกเลี่ยงยาเป็นเวลา 2 วัน", "th", 5, "g", "22:00", 7],
  ] as const)("keeps the 2-day warning on its own Theme, not on the dose: %s", (source, locale, amount, unit, time, days) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    function verify(dosage: ReturnType<typeof views>[number]) {
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      const measured = members.flatMap(m => m.amounts?.map(q => [m, q.quantity] as const) ?? []);
      expect(measured.map(([, q]) => [q?.value, q?.unit])).toEqual([[amount, unit]]);
      const medication = measured[0][0];
      expect(medication.predicate).toBeUndefined();
      expect(medication.schedule?.recurrence?.courseLength?.value).toBe(days);
      const warnings = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "avoid");
      expect(warnings).toHaveLength(1);
      expect(warnings[0].force).toBe(AdviceForce.Warning);
      expect(warnings[0].args).toEqual([
        expect.objectContaining({ role: AdviceArgumentRole.Theme, conceptId: "product" }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, relation: AdviceRelation.For,
          quantity: { value: 2, unit: "d" } }),
      ]);
      expect(nextDueDosesDetailed(dosage, query).map(visit => [visit.time.slice(11, 16),
        visit.administration.amounts?.[0].quantity?.value, visit.asNeeded]))
        .toEqual([[time, amount, false], [time, amount, false]]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: amount * 2, unit });
    }
    for (const dosage of views(parsed)) {
      verify(dosage);
      const preview = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const generated = parseSig(preview, { locale });
      expect(generated.meta.leftoverText).toBeUndefined();
      for (const wire of views(generated)) verify(wire);
    }
  });

  it("keeps the distinct explicitly signed medication instruction", () => {
    const source = "Insert 5 g vaginally at bedtime for 7 days. Do not take this medication for 2 days.";
    for (const dosage of views(parseSig(source))) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.find(action => action.predicate.lemma === "take")).toMatchObject({
        polarity: AdvicePolarity.Negate,
        args: [
          expect.objectContaining({ role: AdviceArgumentRole.Object }),
          expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 2, unit: "d" } }),
        ],
      });
      expect(members.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []))
        .toEqual([expect.objectContaining({ value: 5, unit: "g" })]);
    }
  });
});

describe("normalized placement of a selected member-local warning", () => {
  it.each([
    ["Take 1 tablet at noon; Avoid medication for 2 days. Take 2 tablets daily at 16:00.",
      [[1, "tab", 1], [2, "tab", 0]], [["12:00", 1], ["16:00", 2]], 6],
    ["Insert 5 g vaginally at bedtime for 7 days. Avoid medication for 2 days. Take 1 tablet at noon. Avoid medication for 2 days.",
      [[5, "g", 1], [1, "tab", 1]], [["12:00", 1], ["22:00", 5]], undefined],
  ] as const)("keeps the original warning recipient through generated text: %s", (source, owners, due, supply) => {
    function verify(dosage: ReturnType<typeof views>[number]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const selected = members.flatMap(member => (member.amounts ?? []).map(amount => [
        amount.quantity?.value, amount.quantity?.unit,
        member.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "avoid").length ?? 0,
      ]));
      expect(selected).toEqual(owners);
      expect(nextDueDosesDetailed(dosage, query).map(v =>
        [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value])).toEqual(due);
      const calculate = () => calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      if (supply === undefined)
        expect(calculate).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
      else expect(calculate()).toMatchObject({ totalUnits: supply, unit: "tab" });
    }
    for (const dosage of views(parseSig(source, { locale: "en" }))) {
      verify(dosage);
      const generated = parseSig(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }), { locale: "en" });
      expect(generated.meta.leftoverText).toBeUndefined();
      for (const wire of views(generated)) verify(wire);
    }
  });
});
