import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("binds a measurement following each named liquid to that liquid, with a single sachet per drink", () => {
  const source = "ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร หรือนม 15 มิลลิลิตร แล้วดื่ม";
  for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const [mix, drink] = member.syntax!.instructionGraph!.actions;
    expect([mix.predicate.lemma, drink.predicate.lemma]).toEqual(["mix", "drink"]);
    const material = mix.args.find(a => a.relation === "in")!;
    expect(material.components?.map(c => [c.role, c.text])).toEqual([
      ["head", "น้ำ"], ["amount", "30 มิลลิลิตร"], ["qualifier", "หรือ"],
      ["head", "นม"], ["amount", "15 มิลลิลิตร"]
    ]);
    expect(material.quantity).toBeUndefined();
    expect(member.route?.text).toBe("by mouth");
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "sachet" });
  }
});

it("keeps the qualified material together without scheduling the liquid volume", () => {
  for (const noun of ["warm milk", "ice water", "orange juice"]) {
    const source = `Mix 1 sachet twice daily in 30 mL water or 5 mL ${noun} then drink`;
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const [mix] = member.syntax!.instructionGraph!.actions;
      const material = mix.args.find(a => a.relation === "in")!;
      expect(material.components?.map(c => c.text)).toEqual(["30 mL", "water", "or", "5 mL", noun]);
      expect(member.route?.text).toBe("by mouth");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
    }
  }
});

it("keeps the preparation instruction and its cadence separate from an explicit prohibition", () => {
  const source = "Mix 1 sachet twice daily in 30 mL water or milk but do not drink";
  for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const [mix, drink] = member.syntax!.instructionGraph!.actions;
    expect(mix.args.find(a => a.role === "time")?.text).toBe("twice daily");
    expect(drink).toMatchObject({ predicate: { lemma: "drink" }, polarity: "negate" });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามดื่ม");
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps an explicit Instill, its left eye and independent once-daily drop dose", () => {
  const source = "Mix 1 sachet twice daily in 30 mL water then instill 1 drop in the left eye daily";
  for (const input of views(parseSig(source))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("instill 1 drop once daily in the left eye");
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "drop" });
  }
});
