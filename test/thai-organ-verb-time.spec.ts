import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a verb written onto its organ keeps both beside an amount and a time", () => {
  for (const [input, site, when] of [
    ["หยอดตา 1 หยด ก่อนนอน", "eye", "HS"],
    ["หยอดตาซ้าย 1 หยด ก่อนนอน", "left eye", "HS"],
    ["หยอดตาซ้าย 1 หยด ก่อนนอน.", "left eye", "HS"],
    ["หยอดตา ครั้งละ 1 หยด ก่อนนอน", "eye", "HS"],
    ["หยอดตา 1 หยด ก่อนอาหาร", "eye", "AC"],
    ["พ่นจมูก 1 พ่น ก่อนนอน", "จมูก", "HS"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].site?.text).toBe(site);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.when).toEqual([when]);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it.each([
    ["ก่อนนอน", { when: ["HS"] }],
    ["วันละ 2 ครั้ง", { frequency: 2, period: 1, periodUnit: "d" }]
  ] as const)("keeps the per-eye amount with %s", (tail, repeat) => {
    const result = parseSig("หยอดตาข้างละ 1 หยด " + tail);
    expect(result.meta.leftoverText).toBeFalsy();
    expect(result.meta.canonical.course!.stages[0].administrations[0]).toMatchObject({
      targetCount: 2, doseAllocation: "per-target"
    });
    expect(result.fhir[0].site?.text).toBe("both eyes");
    expect(result.fhirNext.step![0].component[0].site?.concept?.text).toBe("both eyes");
    for (const row of [result.fhir[0], result.fhirNext.step![0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.timing?.repeat).toMatchObject(repeat);
    }
  });

  it("leaves a second administration's bedtime with that administration", () => {
    const result = parseSig("หยอดตา 1 หยด แล้วกิน 1 เม็ด ก่อนนอน");
    expect(result.fhir).toHaveLength(2);
    expect(result.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(result.fhir[1].timing?.repeat?.when).toEqual(["HS"]);
  });
});
