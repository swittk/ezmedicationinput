import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("keeps the two operand measures and actual connective without summing the mixture", () => {
  for (const connector of ["and", "or"]) {
    const source = `Mix 1 sachet twice daily in 30 mL water ${connector} 15 mL milk and drink`;
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const [mix] = member.syntax!.instructionGraph!.actions;
      const material = mix.args.find(a => a.relation === "in")!;
      expect(material.components?.map(c => [c.role, c.text])).toEqual([
        ["amount", "30 mL"], ["head", "water"], ["qualifier", connector],
        ["amount", "15 mL"], ["head", "milk"]
      ]);
      expect(material.quantity).toBeUndefined();
      expect(member.route?.text).toBe("by mouth");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`30 mL water ${connector} 15 mL milk`);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
    }
  }
});

it("prevents a preparation schedule reaching an independent spray or a prohibited Drink", () => {
  const source = "Mix 1 sachet twice daily in 30 mL water or 15 mL milk. Give 1 spray IN daily";
  for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "spray" });
  }
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water and milk and do not drink"))) {
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามดื่ม");
  }
});
