import { describe, expect, it } from "vitest";
import { calculateTotalUnits, getDoseUnitSemantics, listDoseUnitTerminology, parseSig } from "../src/index";
import { DEFAULT_UNIT_SYNONYMS, DOSE_UNIT_TERMINOLOGY, getRegisteredUnitAliases, getDoseQuantityUnit, getStandardDoseUnitCoding } from "../src/maps";
import { normalizeUnit } from "../src/unit-lexicon";
import { convertValue } from "../src/utils/units";

describe("shared medication unit authority", () => {
  it.each([
    ["IU", "IU"], ["iu", "IU"], ["[iU]", "IU"], ["[iu]", "IU"], ["U", "U"], ["unit", "U"], ["i.u.", "IU"],
    ["tablets", "tab"], ["capsules", "cap"], ["milligrams", "mg"], ["micrograms", "ug"],
    ["ug", "ug"], ["microliters", "uL"], ["5.mL", "tsp"], ["15.mL", "tbsp"],
    ["[tsp_m]", "tsp"], ["[tbs_m]", "tbsp"], ["[tsp_us]", "[tsp_us]"], ["[tbs_us]", "[tbs_us]"],
    ["[drp]/min", "drop/min"], ["gtt/min", "drop/min"], ["respules", "nebule"]
  ])("resolves %s to clinical unit %s", (surface, unit) => {
    expect(getDoseUnitSemantics(surface)).toMatchObject({ unit });
  });

  it("uses the same declared unit for every registered lexical alias", () => {
    for (const entry of DOSE_UNIT_TERMINOLOGY) {
      const expected = entry.semanticUnit ?? entry.unit;
      for (const alias of [entry.unit, ...getRegisteredUnitAliases(entry)]) {
        expect(getDoseUnitSemantics(alias)?.unit, alias).toBe(expected);
      }
    }
    for (const [alias, unit] of Object.entries(DEFAULT_UNIT_SYNONYMS)) {
      const expected = getDoseUnitSemantics(unit);
      if (expected) expect(getDoseUnitSemantics(alias), alias).toEqual(expected);
    }
  });

  it("recognizes the calculation units of every coded dose definition", () => {
    for (const entry of listDoseUnitTerminology()) {
      const coding = getStandardDoseUnitCoding(entry.unit);
      if (!coding) continue;
      const calculatedUnit = getDoseQuantityUnit({ ...coding, unit: entry.unit }, false);
      expect(getDoseUnitSemantics(calculatedUnit), entry.unit + " -> " + calculatedUnit).toBeDefined();
    }
  });

  it("preserves generic unit labels without treating them as international units", () => {
    expect(getDoseUnitSemantics("unit")?.unit).toBe("U");
    expect(getDoseUnitSemantics("[iU]")?.unit).toBe("IU");
    expect(getStandardDoseUnitCoding("U")).toEqual(getStandardDoseUnitCoding("IU"));
  });

  it("does not infer a clinical qualifier from a physical code or treat time/rate as a dose", () => {
    expect(getDoseUnitSemantics("cm")?.kind).toBe("metric");
    expect(getDoseUnitSemantics("cm ribbon")?.kind).toBe("length_of_product");
    expect(getDoseUnitSemantics("%")?.kind).toBe("metric");
    expect(getDoseUnitSemantics("% BSA")?.kind).toBe("body_area_proxy");
    expect(normalizeUnit("cm")).toBeUndefined();
    expect(normalizeUnit("min")).toBeUndefined();
    expect(normalizeUnit("gtt/min")).toBeUndefined();
    expect(getDoseUnitSemantics("unregistered")).toBeUndefined();
  });

  it("keeps exact metric and US spoon quantities distinct", () => {
    expect(convertValue(1, "[tsp_m]", "mL")).toBe(5);
    expect(convertValue(1, "[tbs_m]", "mL")).toBe(15);
    expect(convertValue(1, "[tsp_us]", "mL")).toBe(4.92892159375);
    expect(convertValue(1, "[tbs_us]", "mL")).toBe(14.78676478125);
    expect(convertValue(1, "milligram", "ug")).toBe(1000);
    expect(convertValue(1, "microl", "mL")).toBe(0.001);
  });

  it("returns an IU supply quantity consumable directly by its own semantics API", () => {
    const dosage = parseSig("20 iu once").fhir[0]!;
    const calculation = calculateTotalUnits({
      dosage, from: new Date("2026-01-01T00:00:00Z"),
      durationValue: 1, durationUnit: "d", timeZone: "UTC"
    });
    expect(calculation).toMatchObject({ totalUnits: 20, unit: "[iU]" });
    expect(getDoseUnitSemantics(calculation.unit)).toMatchObject({ unit: "IU", kind: "biologic_unit" });
  });
});
