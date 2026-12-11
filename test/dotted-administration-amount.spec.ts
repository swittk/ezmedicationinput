import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function forms(source: string) {
  const result = parseSig(source, { locale: "th" });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("dotted administration amount after preparation", () => {
  it("keeps one selected 5 mL dose and both daily times after Shake", () => {
    for (const dosage of forms("เขย่าขวดก่อนรับประทานครั้งละ 5 มล. วันละ 2 ครั้ง")) {
      const snapshot = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.primaryOwnership).toMatchObject({
        administrationActionIndex: 1, dose: { actionIndex: 1, argumentIndex: 0 }
      });
      expect(graph?.actions.map(frame => frame.predicate.lemma)).toEqual(["shake", "take"]);
      expect(graph?.actions[1].args[0]).toMatchObject({ role: "amount", quantity: { value: 5, unit: "mL" } });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Shake bottle; then take 5 mL orally twice daily.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("เขย่าขวด จากนั้นรับประทานครั้งละ 5 มิลลิลิตร วันละ 2 ครั้ง.");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 70, unit: "mL", quantityKind: "scheduled" });
      expect(JSON.stringify(dosage)).toBe(snapshot);
    }
  });

  it("retains a separate bedtime tablet order at a genuine sentence boundary", () => {
    for (const dosage of forms("เขย่าขวดก่อนรับประทานครั้งละ 5 มล. รับประทาน 2 เม็ดก่อนนอน")) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.amounts?.[0].quantity)).toMatchObject([
        { value: 5, unit: "mL" }, { value: 2, unit: "tab" }
      ]);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("เขย่าขวด จากนั้นรับประทานครั้งละ 5 มิลลิลิตร; รับประทานครั้งละ 2 เม็ด ก่อนนอน.");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
});
