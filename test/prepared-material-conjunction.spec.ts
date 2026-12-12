import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const options = {
  instructionConceptMap: {
    drink: { role: AdviceArgumentRole.Substance, display: "health drink",
      code: "declared-drink", i18n: { th: "เครื่องดื่ม" } }
  }
};

it("keeps the measured first ingredient beside a separately declared product without scheduling a dose", () => {
  for (const [source, name, value, th] of [
    ["Mix 1 sachet once daily with 30 mL water and drink", "water", 30, "น้ำ"],
    ["Mix 1 sachet once daily with 15 mL water and drink", "water", 15, "น้ำ"],
    ["Mix 1 sachet once daily with 30 mL milk and drink", "milk", 30, "นม"]
  ] as const) {
    const parsed = parseSig(source, options);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["mix"]);
      const withArgs = actions[0].args.filter(a => a.relation === "with");
      expect(withArgs).toMatchObject([
        { conceptId: name, quantity: { value, unit: "mL" } },
        { conceptId: "declared-drink", normalized: "health drink" }
      ]);
      expect(withArgs[1].quantity).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`${value} mL ${name}`);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(`${th} ${value} มิลลิลิตร`);
      expect(thai).toContain("เครื่องดื่ม");
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});

it("keeps a separately licensed receiving Drink on its own cadence with the same declared noun", () => {
  for (const source of [
    "Mix 1 sachet with 30 mL water and drink once daily",
    "Mix 1 sachet once daily with 30 mL water then drink"
  ]) {
    for (const input of views(parseSig(source, options))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.method?.text).toBe("Drink");
      expect(member.syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "sachet" });
    }
  }
});

it("keeps the Dissolve tablet dose independent of each of its two companions", () => {
  for (const input of views(parseSig("Dissolve 1 tablet twice daily with 30 mL water and drink", options))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["dissolve"]);
    expect(actions[0].args.filter(a => a.relation === "with")).toMatchObject([
      { conceptId: "water", quantity: { value: 30, unit: "mL" } }, { conceptId: "declared-drink" }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});
