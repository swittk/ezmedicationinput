import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, suggestSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-02T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };

function orders(source: string) {
  const parsed = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, wire(toFhirR5Dosages(parsed.fhir, parsed.course)), wire(parsed.fhirNext)];
}

describe("Complete amounts, clock fields and symptom wording", () => {
  it.each([
    ["1 and 1/2", 1.5], ["two and 1/4", 2.25], ["one and a half", 1.5],
    ["1/2", 0.5], ["1.5", 1.5]
  ] as const)("assigns one count of %s to the 500 mg tablets", (amount, value) => {
    for (const dosage of orders("Take " + amount + " 500 mg tablets daily")) {
      const doses = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(1);
      expect(doses[0].amounts?.map(a => a.quantity)).toMatchObject([{ value, unit: "tab" }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("500 mg");
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4 * value, unit: "tab" });
    }
  });

  it("keeps a completed tablet dose separate from the next fractional presentation", () => {
    for (const dosage of orders("Take 1 tablet and 1/2 500 mg tablet daily")) {
      const doses = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(doses.map(d => d.amounts?.[0]?.quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 0.5, unit: "tab" }
      ]);
    }
  });

  it.each(["เวลา๘:๐๐และ๑๒:๐๐และ๒๐:๐๐", "เวลา8:00และ12:00และ20:00"])(
    "keeps the first hour of the coordinated Thai clock list %s", clocks => {
      for (const dosage of orders("รับประทาน 1 เม็ด " + clocks)) {
        const doses = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(doses).toHaveLength(1);
        expect(doses[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(dosage, query)).toEqual([
          "2027-01-02T08:00:00+00:00", "2027-01-02T12:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
      }
    });

  it("completes a registered Thai condition before interpreting its internal marker", () => {
    const prefix = "รับประทาน 1 เม็ด เมื่อ";
    const symptomMap = { fever: { text: "fever", i18n: { th: "ไข้" },
      conditionI18n: { th: "มีไข้เมื่อมีอาการหนาวสั่นหลังให้ยา" } } };
    const options = { locale: "th", symptomMap, limit: 1 };
    expect(suggestSig(prefix + "มีไข้เมื่อมีอาการหนาว", options)).toEqual([prefix + "มีไข้เมื่อมีอาการหนาวสั่นหลังให้ยา"]);
    expect(suggestSig(prefix + "มีอาการ", options)).toEqual([prefix + "มีอาการไข้"]);
  });
});
