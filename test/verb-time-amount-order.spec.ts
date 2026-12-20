import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a meal or bedtime between the opening verb and its amount", () => {
  for (const [input, when, value, frequency] of [
    ["กินหลังอาหาร 1 เม็ด วันละ 3 ครั้ง", "PC", 1, 3],
    ["กินหลังอาหารทันที 1 เม็ด วันละ 3 ครั้ง", "PC", 1, 3],
    ["รับประทานก่อนอาหาร ครั้งละ 2 เม็ด วันละ 2 ครั้ง", "AC", 2, 2],
    ["กินก่อนนอน 1 เม็ด", "HS", 1, undefined],
    ["take after meals 1 tablet tid", "PC", 1, 3]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(value);
      expect(result.fhir[0].timing?.repeat?.when).toEqual([when]);
      expect(result.fhir[0].timing?.repeat?.frequency).toBe(frequency);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("keeps a second amount and its own time separate", () => {
    const result = parseSig("กินก่อนนอน 1 เม็ด และ 2 เม็ด ตอนเช้า");
    expect(result.fhir.map(row => [row.doseAndRate?.[0]?.doseQuantity?.value, row.timing?.repeat?.when?.[0]]))
      .toEqual([[1, "HS"], [2, "MORN"]]);
  });
});
