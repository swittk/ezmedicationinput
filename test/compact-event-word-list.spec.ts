import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a slash between registered Event words lists both Events", () => {
  for (const [input, when] of [
    ["1 tablet morning/evening", ["MORN", "EVE"]],
    ["Take 1 tablet in the morning/evening", ["MORN", "EVE"]],
    ["Take 1 tablet before breakfast/dinner", ["ACM", "ACV"]],
    ["Take 1 tablet after breakfast/lunch/dinner", ["PCM", "PCD", "PCV"]],
    ["Take 1 tablet pc/hs", ["PC", "HS"]]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].site).toBeUndefined();
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
