import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("partial ranking of a measured administration and a longer procedure", () => {
  it.each([
    "5 ml tid, shake well before use, discard after 14 days",
    "5 ml tid, shake well before use, keep refrigerated",
    "5 ml tid, shake well before use, xyz"
  ])("keeps the authored dose and frequency: %s", input => {
    const result = parseSig(input);
    const fhir = JSON.stringify(result.fhir);
    expect(fhir).toContain('"frequency":3');
    expect(fhir).toContain('"value":5');
    expect(result.meta.leftoverText).toContain("shake well before use");
  });
});
