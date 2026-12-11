import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function forms(source: string) {
  const result = parseSig(source, { locale: "th" });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("Thai inhalation as a single dosing verb", () => {
  it("assigns both puffs to Inhale and retains a mouth rinse after use", () => {
    for (const dosage of forms("สูดพ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง แล้วบ้วนปากหลังใช้ยา")) {
      const original = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "740666001" });
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions.map(frame => frame.predicate.lemma)).toEqual(["rinse_mouth"]);
      expect(graph?.relations).toMatchObject([{ kind: "then", administrationSource: true, toActionIndex: 0 }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Inhale 2 puffs via inhalation twice daily; then rinse mouth after use.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("สูดครั้งละ 2 พัฟ วันละ 2 ครั้ง จากนั้นบ้วนปากหลังใช้.");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "puff", quantityKind: "scheduled" });
      expect(JSON.stringify(dosage)).toBe(original);
    }
  });

  it("keeps an independently authored Spray as Spray", () => {
    for (const dosage of forms("พ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง แล้วบ้วนปากหลังใช้ยา")) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "738996007" });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Spray 2 puffs via inhalation twice daily; then rinse mouth after use.");
    }
  });

  it("emits the complete signed warning without adding an affirmative instruction", () => {
    for (const dosage of forms("ห้ามสูดพ่นเมื่อเวียนศีรษะ")) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.predicate).toMatchObject({ kind: "not", condition: {
        kind: "state", expected: true, finding: { code: "404640003" }
      } });
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ force: "warning", polarity: "negate", predicate: { lemma: "inhale" } }]);
      expect(graph?.relations).toMatchObject([{ kind: "when", toActionIndex: 0, condition: {
        coding: { code: "404640003" }
      } }]);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามสูดพ่นเมื่อเวียนศีรษะ.");
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not inhale when dizziness.");
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it("retains a measured pulse guard without scheduling a medication", () => {
    for (const dosage of forms("ห้ามสูดพ่นเมื่อชีพจรต่ำกว่า 60")) {
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].predicate)
        .toMatchObject({ kind: "not", condition: { kind: "measurement", operation: "lt", value: 60 } });
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามสูดพ่นเมื่อชีพจรต่ำกว่า 60.");
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

  it("keeps the independent guard with a real one-puff administration", () => {
    for (const dosage of forms("สูดพ่นครั้งละ 1 พัฟ วันละ 2 ครั้ง ห้ามสูดพ่นเมื่อเวียนศีรษะ")) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "puff" });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { finding: { code: "404640003" } } });
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("สูดครั้งละ 1 พัฟ วันละ 2 ครั้ง เว้นแต่ เวียนศีรษะ.");
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14, unit: "puff", quantityKind: "maximum" });
    }
  });
});
