import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("positive Action over a counted paired Site", () => {
  it.each([
    "Apply to both eyes",
    "Apply to both ears",
    "Apply to heels",
    "Apply to both eyes twice daily",
    "Apply 1 g to both eyes",
    "Instill 1 drop into both eyes"
  ])("keeps the whole instruction: %s", source => {
    const result = parseSig(source);
    expect(result.items.map(item => item.meta.leftoverText).filter(Boolean)).toEqual([]);
    expect(result.fhir[0].site?.text).toMatch(/both|heels/);
  });

  it("keeps the authored amount and cadence with the site", () => {
    const result = parseSig("Apply 1 g to both heels daily");
    expect(result.items.map(item => item.meta.leftoverText).filter(Boolean)).toEqual([]);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
    expect(result.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(result.fhir[0].site?.text).toBe("both heels");
  });

  it.each(["Do not apply to both eyes", "Do not instill 1 drop into both eyes"])(
    "does not turn a prohibition into a dose: %s", source => {
      const result = parseSig(source);
      expect(result.fhir[0].doseAndRate).toBeUndefined();
      expect(result.fhir[0].additionalInstruction?.map(row => row.text)).toEqual([source]);
    });
});
