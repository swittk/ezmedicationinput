import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a qualified meal state is advice on the measured administration", () => {
  for (const [input, advice] of [
    ["Take 1 tablet with light meal", "Take with light meal"],
    ["1 tablet with light meal", "Take with light meal"],
    ["Take 1 tablet after light meal", "Take after light meal"],
    ["Take 1 tablet with light meals twice daily", "Take with light meals"],
    ["Take 1 tablet with light meal for 5 days", "Take with light meal"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain(advice);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
