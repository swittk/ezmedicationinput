import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a time or cadence closes a dose that already has a meal state", () => {
  for (const [input, when, frequency] of [
    ["1 tab with or without food at bedtime", "HS", undefined],
    ["1 tab without food or milk at bedtime", "HS", undefined],
    ["1 tab with food or milk at bedtime", "HS", undefined],
    ["รับประทาน 1 เม็ด พร้อมหรือไม่พร้อมอาหาร ก่อนนอน", "HS", undefined],
    ["1 tab with or without food at bedtime.", "HS", undefined],
    ["1 tab with or without food bid", undefined, 2]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.when?.[0]).toBe(when);
      expect(result.fhir[0].timing?.repeat?.frequency).toBe(frequency);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("never folds a second administration's bedtime into the first", () => {
    const result = parseSig("Take 3 tablets after a meal; take 2 tablets at bedtime");
    expect(result.fhir).toHaveLength(2);
    expect(result.fhir[0].timing?.repeat?.when).not.toContain("HS");
  });
  it("keeps both alternatives in the wording", () => {
    expect(parseSig("1 tab with or without food at bedtime").items[0].longText).toContain("with or without food");
  });
});
