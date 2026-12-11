import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig,
  importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

describe("Fronted measurement and selected administration", () => {
  it.each([
    ["If SBP > 100. Take 2 tablets at bedtime, otherwise hold", "gt"],
    ["Only if SBP > 100. 2 tablets daily", "gt"],
    ["If SBP < 100 mmHg. Take 2 tablets daily", "lt"],
    ["ถ้า SBP < 100. กิน 2 เม็ด วันละครั้ง", "lt"]
  ])("keeps the threshold off the dose and evaluates the actual comparison in %s", (source, operation) => {
    const result = parseSig(source);
    for (const view of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation, value: 100 });
      expect(members[0].asNeeded).not.toBe(true);
      for (const sbp of [90, 100, 110]) {
        const eligible = operation === "lt" ? sbp < 100 : sbp > 100;
        const query = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z", timeZone: "UTC",
          limit: 2, durationValue: 2, durationUnit: "d" as const,
          evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(predicate, { sbp }) };
        expect(nextDueDosesDetailed(input, query)).toHaveLength(eligible ? 2 : 0);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(eligible ? 4 : 0);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an independent sentence outside the selected measurement", () => {
    const p = parseSig("If SBP > 100. Give 2 tablets. Take 3 tablets");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([2, 3]);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", value: 100 });
      expect(members[1].predicate).toBeUndefined();
    }
  });

  it("supports a registered withholding head after a measured positive action", () => {
    const p = parseSig("Only if SBP > 100, take 2 tabs, otherwise defer", { instructionActionMap: {
      defer: { code: "institution-defer-dose", semanticClass: "course", display: "Defer",
        procedural: true, argumentParser: "object-duration", realizer: "object-duration",
        argumentParserConfig: { medicationConditionEffect: "withhold" } }
    } });
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity?.value).toBe(2);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", value: 100 });
      expect(members[0].syntax?.instructionGraph?.relations).toContainEqual(
        expect.objectContaining({ kind: "unless", toActionIndex: 0 }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("defer");
    }
  });
});
