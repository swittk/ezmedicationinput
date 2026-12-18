import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a verb's oral default yields to the selected site's route", () => {
  for (const [input, route] of [
    ["Take 1 drop in the right eye", "ophthalmic"],
    ["Take 1 drop in both eyes twice daily", "ophthalmic"],
    ["In the right eye take 1 drop", "ophthalmic"],
    ["Take 1 tablet in the right ear", "otic"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].route?.text).toBe(route);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

it("does not override an authored oral route with a site route", () => {
  const result = parseSig("Take 1 drop by mouth in the right eye");
  expect(result.fhir[0].route?.text).toBe("by mouth");
  expect(result.items[0].meta.leftoverText).toBe("in the right eye");
});
