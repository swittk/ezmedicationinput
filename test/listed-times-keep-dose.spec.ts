import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a measured head keeps its dose beside coordinated times", () => {
  for (const input of [
    "ทาน 1 เม็ด เช้า เย็น",
    "ทาน 1 เม็ด เช้า เย็น หลังอาหาร 5 วัน",
    "ทาน 1 เม็ด เช้า กลางวัน เย็น ก่อนนอน",
    "Take 1 tablet in the morning and evening after meals",
    "Take 1 tablet in the morning and evening with food",
    "Take 1 tablet at 8am and 8pm after meals",
    "Take 1 tablet at 8am and 8pm at bedtime"
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
