import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("an empty-stomach state keeps the dose", () => {
  for (const input of [
    "1 tab on an empty stomach",
    "Take 1 tablet daily on an empty stomach",
    "1 tab on an empty stomach in the morning",
    "Take 1 tablet twice daily on an empty stomach for 7 days"
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain("Take on an empty stomach");
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

it("keeps the dose beside 'without food'", () => {
  const result = parseSig("1 tab without food");
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain("Take without food");
  expect(result.items[0].meta.leftoverText).toBeUndefined();
});
