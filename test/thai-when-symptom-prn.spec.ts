import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("Thai 'เวลา' before a registered symptom states as-needed use", () => {
  for (const [input, reason] of [
    ["ทาน 1 เม็ด เวลาปวด", "ปวด"],
    ["ทาน 1 เม็ด หลังอาหาร เวลาปวด", "ปวด"],
    ["ทาน 1 เม็ด วันละ 3 ครั้ง เวลาปวด", "ปวด"],
    ["รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เวลาปวดหัว", "ปวดหัว"],
    ["ทาน 1 เม็ด เวลามีไข้", "มีไข้"]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].asNeeded).toBe(true);
      expect(result.fhir[0].asNeededFor?.map(value => value.text)).toEqual([reason]);
      expect(result.fhir[0].site).toBeUndefined();
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  for (const input of ["ทาน 1 เม็ด เวลา 8.00", "ทาน 1 เม็ด เวลานอน"]) {
    it("keeps a time reading: " + input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].asNeeded).toBeUndefined();
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    });
  }
});
