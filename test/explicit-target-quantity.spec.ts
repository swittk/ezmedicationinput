import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("explicit paired-site quantity", () => {
  it.each([
    ["ทาเข่าข้างละ 1 กรัม วันละ 2 ครั้ง", "knees", true],
    ["ทาหัวเข่าข้างละ 1 กรัม วันละ 2 ครั้ง", "knees", true],
    ["ทาเข่าทั้งสองข้าง ข้างละ 1 กรัม วันละ 2 ครั้ง", "knees", true],
    ["ทาเข่าทั้งสองข้าง ครั้งละ 1 กรัม วันละ 2 ครั้ง", "knees", false],
    ["ทาข้อศอกข้างละ 1 กรัม วันละ 2 ครั้ง", "elbows", true],
    ["ทาข้อเท้าข้างละ 1 กรัม วันละ 2 ครั้ง", "ankles", true],
    ["Apply 1 g to each knee BID", "knees", true],
    ["Apply 1 g to each of the knees BID", "knees", true],
    ["Apply 1 g to both knees BID", "knees", false],
    ["Apply 1 g to both elbows BID", "elbows", false]
  ] as const)("preserves the scope of a measured amount in %s", (source, site, each) => {
    const selected = parseClauseSign(source).synsem;
    expect(selected.head.dose?.allocation === "per-target").toBe(each);
    expect(selected.valence.site?.administrationTargetCount).toBe(2);
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view);
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member).toMatchObject({ target: { text: "both " + site }, targetCount: 2,
        doseAllocation: each ? "per-target" : "total", amounts: [{ quantity: { value: 1, unit: "g" } }] });
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain((each ? "each of the " : "both ") + site);
      expect(th.indexOf("ข้างละ") >= 0).toBe(each);
      expect(nextDueDoses(view, { ...query, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: each ? 4 : 2, unit: "g" });
      expect(JSON.stringify(view)).toBe(before);
    }
  });

  it("applies the daily cap to the distributed amount", () => {
    const parsed = parseSig("Apply 1 g to each knee twice daily max 2 g per day");
    expect(calculateTotalUnits({ dosage: parsed.fhir, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "g" });
  });

  it("does not infer distribution from a saved label when the modifier is absent", () => {
    const row = structuredClone(parseSig("Apply 1 g to each knee BID").fhir[0]);
    delete row.modifierExtension;
    expect(importCanonicalCourse([row]).stages[0].administrations[0].doseAllocation).toBe("total");
    expect(calculateTotalUnits({ dosage: [row], ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "g" });
  });

  it.each([["ผิวหนัง", "skin"], ["เข่าขวา", "right knee"], ["ข้อศอกซ้าย", "left elbow"]])(
    "keeps the registered Thai target %s localized when the manner follows it", (name, target) => {
      const parsed = parseSig("ทาซ้ำ 1 กรัม ที่" + name + " เบาๆ");
      const en = formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(target);
      expect(en).toContain("gently");
      expect(en).not.toContain(name);
    });
});
