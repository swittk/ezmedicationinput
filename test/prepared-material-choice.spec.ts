import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("keeps the vehicle choice and its single measure on Mix across an intervening cadence", () => {
  for (const medium of ["water or juice", "water or milk", "milk or water"]) {
    const source = `Mix 1 sachet twice daily in 30 mL ${medium} and drink`;
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.route?.text).toBe("by mouth");
      expect(member.method?.text).toBe("Drink");
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
      expect(actions[0].args.filter(a => a.relation === "in")).toMatchObject([
        { text: `30 mL ${medium}`, quantity: { value: 30, unit: "mL" } }
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`in 30 mL ${medium} and drink twice daily`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("30 มิลลิลิตร");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
    }
  }
});

it("preserves a declared whole material on the preparation when its name includes a choice", () => {
  const options = {
    instructionConceptMap: {
      "water or juice": { role: AdviceArgumentRole.Material, display: "clinic beverage",
        code: "clinic-drink", i18n: { th: "เครื่องดื่มคลินิก" } }
    }
  };
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water or juice and drink", options))) {
    const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(actions[0].predicate.lemma).toBe("mix");
    expect(actions[0].args.filter(a => a.relation === "in")).toMatchObject([
      { conceptId: "clinic-drink", quantity: { value: 30, unit: "mL" } }
    ]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("30 mL clinic beverage");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("เครื่องดื่มคลินิก 30 มิลลิลิตร");
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "sachet" });
  }
});

it("retains an explicit prohibition after a measured vehicle choice without scheduling the liquid", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water or milk and do not drink"))) {
    const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(actions[1].polarity).toBe("negate");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามดื่ม");
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps an independently measured recipient and its own route and recurrence after the preparation", () => {
  for (const [source, route, totalUnits, unit] of [
    ["Mix 1 sachet twice daily in 30 mL water or milk. Give 1 spray IN daily", "intranasal", 7, "spray"],
    ["Mix 1 sachet twice daily in 30 mL water or juice and drink 10 mL once daily", "by mouth", 70, "mL"]
  ] as const) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.route?.text).toBe(route);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits, unit });
    }
  }
});
