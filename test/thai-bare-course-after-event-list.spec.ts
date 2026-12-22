import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a bare Thai course after an event list keeps its bound", () => {
  for (const text of [
    "กินครั้งละ 2 เม็ด เช้า เย็น ก่อนอาหาร 7 วัน",
    "กินครั้งละ 2 เม็ด เช้า เย็น หลังอาหาร 7 วัน",
    "กินครั้งละ 2 เม็ด เช้า เย็น 7 วัน"
  ]) {
    it(text, () => {
      const item: any = parseSig(text).items[0];
      expect(item.fhir.timing.repeat.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(item.meta.leftoverText).toBeUndefined();
      expect(item.longText).toContain("for 7 days");
    });
  }
});
