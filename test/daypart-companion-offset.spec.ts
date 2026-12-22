import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a daypart keeps its own measured meal offset across an intervening companion", () => {
  for (const text of [
    "Take 1 tablet every morning with water 30 minutes before breakfast",
    "Take 1 tablet in the morning with water 30 minutes before breakfast"
  ]) {
    it(text, () => {
      const result = parseSig(text);
      expect(result.items).toHaveLength(1);
      const item: any = result.items[0];
      expect(item.meta?.leftoverText).toBeFalsy();
      expect(item.fhir.doseAndRate[0].doseQuantity.value).toBe(1);
      expect(item.fhir.timing.repeat.when).toEqual(["ACM"]);
      expect(item.fhir.timing.repeat.offset).toBe(30);
    });
  }
});
