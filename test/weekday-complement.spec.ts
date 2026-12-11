import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("A coordinated weekday list selected by a preceding schedule", () => {
  it.each([
    ["Take 1 tablet by mouth in the morning on Mondays and Wednesdays and Fridays.", ["MORN"]],
    ["Take 1 tablet each morning and evening on Mondays and Wednesdays and Fridays.", ["MORN", "EVE"]]
  ] as const)("keeps each weekday and named position in %s", (source, when) => {
    const result = parseSig(source, { locale: "en" });
    const expected = { dayOfWeek: ["mon", "wed", "fri"], when };
    expect(result.meta.canonical!.clauses).toHaveLength(1);
    expect(result.meta.canonical!.clauses[0].schedule).toMatchObject(expected);
    expect(result.fhir).toHaveLength(1);
    expect(result.fhirNext.step).toHaveLength(1);
    for (const dosage of [result.fhir[0], result.fhirNext.step![0].component[0]]) {
      expect(dosage.timing?.repeat).toMatchObject(expected);
      expect(dosage.doseAndRate?.[0].doseQuantity?.value).toBe(1);
    }
  });
});
