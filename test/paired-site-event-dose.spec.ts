import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a two-sided Site followed by timing keeps the measured dose", () => {
  for (const [input, when] of [
    ["Instill 1 drop into both eyes at bedtime", ["HS"]],
    ["Instill 1 drop into both eyes before meals", ["AC"]],
    ["Instill 1 drop into right eye at bedtime", ["HS"]]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
