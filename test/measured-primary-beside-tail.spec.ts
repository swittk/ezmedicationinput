import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a measured primary beside a fully read independent instruction", () => {
  it.each([
    "1 tab bid, check blood pressure",
    "1 tab bid then remove old patch",
    "1 tab bid; remove old patch",
    "1 tab bid, check your blood pressure"
  ])("keeps the dose and cadence in %s", (input) => {
    const dosage = parseSig(input).fhir[0];
    expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(dosage.timing?.repeat?.frequency).toBe(2);
  });

  it("keeps the dose without a cadence", () => {
    expect(parseSig("1 tab, remove old patch").fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });

  it("still reads a following administration as its own row", () => {
    expect(parseSig("1 tab bid, apply old patch").fhir).toHaveLength(2);
  });
});
