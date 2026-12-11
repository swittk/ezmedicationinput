import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };

function forms(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext];
}

function checkWash(source: string, verb: string, value: number, unit: string, recurrence: object, thai: string) {
  for (const datePolicy of [undefined, { referenceDate: "2027-01-04" }]) {
    const parsed = parseSig(source, datePolicy ? { locale: "th", datePolicy } : { locale: "th" });
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const saved = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(members[0].schedule?.recurrence).toMatchObject(recurrence);
      expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "wash" }, args: [
          { role: "site", normalized: "hand" }, { role: "activity", normalized: verb, relation: "after" }
        ]
      }]);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  }
}

describe("Selected recipients of a repeated verbal activity", () => {
  it("keeps the rinse after spraying and the dizziness guard on the call", () => {
    const source = "Spray 2 puffs into the mouth twice daily. After spraying rinse mouth with water then call your doctor if dizzy.";
    for (const dosage of forms(source)) {
      const saved = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([
        { predicate: { lemma: "rinse_mouth" }, args: [
          { role: "substance", relation: "with", normalized: "water" },
          { role: "activity", relation: "after", normalized: "spray" }
        ] },
        { predicate: { lemma: "call" } }
      ]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: 1, condition: expect.objectContaining({ normalized: "Dizziness" })
      }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Spray 2 puffs twice daily into the mouth. Rinse mouth with water after spraying; then call your doctor if dizzy.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("บ้วนปากด้วยน้ำหลังพ่น จากนั้นโทรติดต่อแพทย์ของคุณถ้าเวียนศีรษะ");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "puff", quantityKind: "scheduled" });
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  });

  it("retains an explicit before relation on the rinse alongside a separate call", () => {
    const source = "Spray 2 puffs into the mouth twice daily. Before spraying rinse mouth with water then call your doctor if dizzy.";
    for (const dosage of forms(source)) {
      const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "activity", normalized: "spray", relation: "before"
      }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Rinse mouth with water before spraying; then call your doctor if dizzy.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("บ้วนปากด้วยน้ำก่อนพ่น จากนั้นโทรติดต่อแพทย์ของคุณถ้าเวียนศีรษะ");
    }
  });

  it("keeps the selected morning spray separate from the following handwashing", () => {
    checkWash("พ่นยา 1 พัฟ ตอนเช้า หลังพ่นให้ล้างมือ", "spray", 1, "puff",
      { anchors: ["MORN"] }, "ล้างมือหลังพ่น");
  });

  it("keeps the twice daily injection separate from the following handwashing", () => {
    checkWash("ฉีดยา 2 ยูนิต วันละ 2 ครั้ง หลังฉีดให้ล้างมือ", "inject", 2, "U",
      { frequency: 2, period: 1, periodUnit: "d" }, "ล้างมือหลังฉีด");
  });
});
