import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a Thai per-dose marker introduces its adjacent amount after the verb", () => {
  for (const [input, dose, method] of [
    ["ทานครั้งละ 1 เม็ด", 1, "Take"],
    ["กินครั้งละ 1 เม็ด", 1, "Take"],
    ["รับประทานครั้งละ 1 เม็ด", 1, "Take"],
    ["ทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร", 1, "Take"],
    ["ทานครั้งละ 1 เม็ด ก่อนนอน", 1, "Take"],
    ["รับประทานครั้งละ 2 เม็ด ทุก 6 ชั่วโมง เวลาปวด", 2, "Take"],
    ["ใช้ครั้งละ 1 เม็ด", 1, "Use"],
    ["ฉีดครั้งละ 10 ยูนิต ก่อนอาหารเช้า", 10, "Inject"]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
      expect(result.fhir[0].method?.text).toBe(method);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
