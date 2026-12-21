import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("partial ranking of a measured administration and a longer procedure", () => {
  it.each([
    "5 ml tid, shake well before use, discard after 14 days",
    "5 ml tid, shake well before use, keep refrigerated",
    "5 ml tid, shake well before use, xyz",
    "5 ml tid, wash hands before use, discard remainder"
  ])("keeps the authored dose and frequency: %s", input => {
    const result = parseSig(input);
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
    expect(result.fhir[0].timing?.repeat).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    expect(result.meta.canonical.course?.instruction).toBe(input);
    expect(result.meta.leftoverText).toContain(input.slice(input.indexOf(", ") + 2, input.lastIndexOf(",")));
  });
});
