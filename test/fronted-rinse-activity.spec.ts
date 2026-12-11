import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, eventClock: { MORN: "08:00", EVE: "18:00" } };

function forms(source: string, locale: "en" | "th") {
  const result = parseSig(source, { locale });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("Verbal activity as the anchor for cleansing", () => {
  it("keeps the rinse after spraying and preserves the separate act of spitting", () => {
    const source = "พ่นยาเข้าปาก 2 ครั้ง เช้าเย็น หลังพ่นให้บ้วนปากด้วยน้ำแล้วบ้วนทิ้ง";
    for (const dosage of forms(source, "th")) {
      const saved = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.method?.coding?.[0].code).toBe("738996007");
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, anchors: ["MORN", "EVE"] });
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "rinse_mouth" }, args: [
          { role: "substance", normalized: "water", relation: "with" },
          { role: "activity", normalized: "spray", relation: "after" }
        ] },
        { predicate: { lemma: "spit" } }
      ]);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("บ้วนปากด้วยน้ำหลังพ่น จากนั้นบ้วนทิ้ง");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  });

  it("does not turn a bare before or after activity into a spray administration", () => {
    for (const [source, relation, target] of [
      ["After spraying, rinse mouth with water.", "after", "rinse_mouth"],
      ["Before spraying, rinse mouth with water.", "before", "rinse_mouth"],
      ["After spraying, wash hands.", "after", "wash"]
    ] as const) {
      for (const dosage of forms(source, "en")) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.method).toBeUndefined();
        expect(member.schedule).toBeUndefined();
        expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
          predicate: { lemma: target }, args: expect.arrayContaining([
            expect.objectContaining({ role: "activity", normalized: "spray", relation })
          ])
        }]);
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(relation === "after" ? "หลังพ่น" : "ก่อนพ่น");
      }
    }
  });

  it("retains the measured administration preceding the rinse", () => {
    for (const dosage of forms("Spray 2 puffs twice daily. After spraying, rinse mouth with water.", "en")) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "rinse_mouth" }, args: [
          { role: "substance", normalized: "water" }, { role: "activity", normalized: "spray", relation: "after" }
        ]
      }]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "puff", quantityKind: "scheduled" });
    }
  });
});
