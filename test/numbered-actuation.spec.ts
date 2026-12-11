import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function forms(source: string, unitMap?: Record<string, string>) {
  const result = parseSig(source, unitMap ? { locale: "th", unitMap } : { locale: "th" });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("Medication quantities and independent pressure actions", () => {
  it("owns the counted actuations and retains the separate breath hold", () => {
    const source = "สูดพ่น 2 กด วันละ 2 ครั้ง กลั้นหายใจ 10 วินาที";
    for (const [index, dosage] of forms(source).entries()) {
      const captured = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.method?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "740666001" });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "actuation" });
      if (index) expect(member.amounts?.[0].quantity)
        .toMatchObject({ system: "http://standardterms.edqm.eu", code: "15001000" });
      const actions = member.syntax?.instructionGraph?.actions;
      expect(actions?.map(frame => frame.predicate.lemma)).toEqual(["hold"]);
      expect(actions?.[0].args).toMatchObject([{ role: "object", conceptId: "breath" },
        { role: "duration", quantity: { value: 10, unit: "s" } }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toMatch(/\bpress\b/iu);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("กลั้นหายใจ 10 วินาที");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "actuation", quantityKind: "scheduled" });
      expect(JSON.stringify(dosage)).toBe(captured);
    }
  });

  it("keeps the Press verb with its own duration or site", () => {
    for (const source of ["สูดพ่น 2 กด 10 วินาที", "สูดพ่น 2 กดรูเปิดท่อน้ำตา 1 นาที", "สูดพ่น 2 พัฟ แล้วกด 10 วินาที"]) {
      for (const dosage of forms(source)) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(2);
        expect(member.amounts?.[0].quantity?.unit).not.toBe("actuation");
        const press = member.syntax?.instructionGraph?.actions;
        expect(press?.map(frame => frame.predicate.lemma)).toEqual(["press"]);
        expect(press?.[0].sourceText).toBe(source.slice(source.indexOf("กด")));
      }
    }
  });

  it("keeps the spray method when the device counts actuations", () => {
    for (const dosage of forms("พ่น 2 กด วันละ 2 ครั้ง")) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.method?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "738996007" });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "actuation" });
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "actuation", quantityKind: "scheduled" });
    }
  });

  it("respects supplied units for the canonical head and its declared surface", () => {
    for (const [head, unit] of [["press", "[customPress]"], ["กด", "[customThaiPress]"]]) {
      for (const dosage of forms("สูดพ่น 2 กด วันละ 2 ครั้ง", { [head]: unit })) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit });
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 28, unit, quantityKind: "scheduled" });
      }
    }
  });

  it("retains a separate Pump and signed warning without an administration", () => {
    for (const [source, verb] of [["กดหัวปั๊ม 1 ครั้ง", "pump"], ["ห้ามกด", "press"]]) {
      for (const dosage of forms(source)) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts).toBeUndefined();
        const actions = member.syntax?.instructionGraph?.actions;
        expect(actions?.map(frame => frame.predicate.lemma)).toEqual([verb]);
        if (verb === "press") expect(actions?.[0].polarity).toBe("negate");
        expect(nextDueDoses(dosage, query)).toEqual([]);
      }
    }
  });
});
