import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

describe("a bare maximum count with its own period", () => {
  it.each([
    ["Take 1 tablet as needed for pain, max 4 per day", /maximum 4 doses per day/],
    ["Take 1 tablet as needed for pain, no more than 3 in 24 hours", /maximum 3 doses per 24 hours/]
  ])("owns %s as the medication occurrence cap", (input, expected) => {
    const result = parseSig(input);
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.longText).toMatch(expected);
    expect(result.longText).toMatch(/as needed for pain/);
  });

  it("matches the explicit-noun reading", () => {
    const bare = parseSig("Take 1 tablet as needed for pain, max 4 per day");
    const noun = parseSig("Take 1 tablet as needed for pain, max 4 doses per day");
    expect(bare.longText).toBe(noun.longText);
  });

  it("leaves a typed tablet maximum untouched", () => {
    expect(parseSig("Take 1 tablet as needed for pain, max 4 tablets per day").fhir.extension?.length).toBeGreaterThan(0);
  });

  it("accepts a period adverb as the bare count's denominator", () => {
    const adverb = parseSig("Take 1 tablet as needed for pain, max 4 daily");
    expect(adverb.meta.leftoverText).toBeUndefined();
    expect(adverb.longText).toBe(parseSig("Take 1 tablet as needed for pain, max 4 per day").longText);
  });
});
