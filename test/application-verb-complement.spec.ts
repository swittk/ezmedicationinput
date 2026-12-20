import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("an application verb takes its adjacent complement", () => {
  for (const [input, frequency] of [
    ["Apply bid after washing", 2],
    ["Apply after washing bid", 2],
    ["Apply to affected area bid after washing", 2],
    ["Apply to face after washing twice daily", 2],
    ["Apply sparingly after washing to affected area bid", 2],
    ["Apply after cleaning the area twice daily", 2],
    ["ทาหลังล้างหน้า วันละ 2 ครั้ง", 2]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.frequency).toBe(frequency);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("keeps the washing event in the wording", () => {
    expect(parseSig("Apply bid after washing").items[0].longText).toContain("after washing");
  });
  it("still reads a following sentence", () => {
    const result = parseSig("Apply bid. Wash hands after use");
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
  });
});
