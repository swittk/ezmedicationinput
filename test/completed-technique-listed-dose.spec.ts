import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a comma-listed dose after a completed administration technique", () => {
  it.each([
    "1 tab bid, swallow whole, 2 tab daily",
    "1 tab bid, swallow whole, 2 tab at bedtime",
    "1 tab bid, swallow whole, and 2 tab daily"
  ])("keeps the first dose and reports the later one: %s", input => {
    const result = parseSig(input);
    const fhir = JSON.stringify(result.fhir);
    expect(fhir).toContain('"frequency":2');
    expect(fhir).toContain('"value":1,');
    expect(result.meta.leftoverText).toContain("2 tab");
  });
});
