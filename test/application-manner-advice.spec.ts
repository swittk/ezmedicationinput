import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a manner on the application head stays with that administration", () => {
  for (const [input, advice] of [
    ["Apply thinly daily", "Apply thinly"],
    ["Apply thinly to affected area daily", "Apply thinly"],
    ["Apply thinly to affected area", "Apply thinly"],
    ["Apply a thin layer to affected area daily", "Apply thinly"],
    ["Apply gently daily", "Apply gently"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toEqual([advice]);
      expect(result.fhir[0].timing?.repeat?.frequency).toBe(input.endsWith("daily") ? 1 : undefined);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("keeps the site and the as-needed reason", () => {
    const result = parseSig("Apply thinly to the face twice daily as needed for itching");
    expect(result.fhir[0].site?.text).toBe("face");
    expect(result.fhir[0].asNeededFor?.map(value => value.text)).toEqual(["itching"]);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
    expect(result.items[0].meta.leftoverText).toBeUndefined();
  });
});
