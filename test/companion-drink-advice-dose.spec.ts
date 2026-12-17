import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a registered drink taken with the dose stays as advice", () => {
  for (const [input, advice] of [
    ["Take 1 tablet with water", "Take with water"],
    ["Take 1 tablet with water daily", "Take with water"],
    ["Take 1 tablet with plenty of water", "Take with plenty of water"],
    ["Take 1 tablet with water at bedtime", "Take with water"],
    ["Take 1 tablet with water as needed for pain", "Take with water"],
    ["Take 1 tablet with milk as needed", "Take with milk"],
    ["Take 1 tablet with water or milk", "Take with water or milk"],
    ["Take 1 tablet with water or milk daily", "Take with water or milk"],
    ["Take 1 tablet with water and food", "Take with water and food"],
    ["Take 1 tablet with a glass of water", "Take with a glass of water"],
    ["Take 1 tablet with a full glass of water daily", "Take with a full glass of water"],
    ["Take 1 tablet with water, milk, or juice", "Take with water, milk, or juice"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain(advice);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("keeps the meal timing before an as-needed reason", () => {
    const result = parseSig("Take 1 tablet with food as needed for pain");
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.when).toEqual(["C"]);
    expect(result.fhir[0].asNeededFor?.map(value => value.text)).toEqual(["pain"]);
    expect(result.items[0].meta.leftoverText).toBeUndefined();
  });
  for (const input of ["Take 1 tablet at bedtime with water", "Take 1 tablet with water at 10:00"]) {
    it("keeps the dose when the drink and timing share the action: " + input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
