import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function forms(source: string) {
  const result = parseSig(source, { locale: "th" });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("Thai mouth targets in spray directions", () => {
  it("keeps Spray and its mouth target without converting twice daily to puffs", () => {
    const source = "พ่นยาเข้าปาก 2 ครั้ง เช้าเย็น หลังพ่นให้บ้วนปากด้วยน้ำแล้วบ้วนทิ้ง";
    for (const dosage of forms(source)) {
      const before = JSON.stringify(dosage);
      const orders = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(orders).toHaveLength(1);
      const order = orders[0];
      expect(order.method?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "738996007" });
      expect(order.target?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "123851003" });
      expect(order.route).toBeUndefined();
      expect(order.amounts?.length ?? 0).toBe(0);
      expect(order.schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: "d", anchors: ["MORN", "EVE"]
      });
      const actions = order.syntax?.instructionGraph?.actions;
      expect(actions?.slice(-2).map(a => a.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
      expect(actions?.find(a => a.predicate.lemma === "rinse_mouth")?.args)
        .toContainEqual(expect.objectContaining({ role: "substance", normalized: "water" }));
      expect(nextDueDoses(dosage, { ...query, eventClock: { MORN: "08:00", EVE: "18:00" } }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("keeps explicit puff amounts and the inhalation route beside the mouth site", () => {
    for (const dosage of forms("พ่นยาเข้าปาก 2 พัฟ เช้าเย็น")) {
      const order = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(order.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(order.target?.coding?.[0].code).toBe("123851003");
      expect(order.route?.coding?.[0].code).toBe("447694001");
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "puff", quantityKind: "scheduled" });
    }
  });

  it("keeps the negated target in the prohibition and off the schedule", () => {
    for (const dosage of forms("ห้ามพ่นยาเข้าปาก")) {
      const order = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(order.syntax?.instructionGraph?.actions).toMatchObject([{
        polarity: "negate", predicate: { lemma: "spray" },
        args: [{ role: "site", relation: "into", coding: { code: "123851003" } }]
      }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not spray into the mouth");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ห้ามพ่นยาเข้าปาก");
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

  it("preserves a bottle opening as an independent object", () => {
    for (const dosage of forms("พ่นยาเข้าปากขวด 2 ครั้ง")) {
      const order = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(order.target).toBeUndefined();
      expect(order.syntax?.instructionGraph?.actions?.[0].args).toMatchObject([
        { role: "object", normalized: "ปากขวด 2 ครั้ง" }
      ]);
    }
  });
});
