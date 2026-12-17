import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("Thai 'ข้าว' after a meal relation is the meal", () => {
  for (const [input, when] of [
    ["กิน 1 เม็ด ก่อนข้าว", ["AC"]],
    ["กิน 1 เม็ด หลังข้าว", ["PC"]],
    ["กิน 1 เม็ด พร้อมข้าว", ["C"]],
    ["กิน 1 เม็ด ก่อนข้าว เช้า เย็น", ["ACM", "ACV"]]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.when).toEqual([...when]);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
