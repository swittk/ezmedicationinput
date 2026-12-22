import { describe, expect, it } from "vitest";
import { calculateTotalUnits, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const at = "2026-12-04T00:00:00Z";
const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 18, durationValue: 7, durationUnit: "d" as const };
const target = "1 drop in right eye at 08:00 and 20:00";
const warning = "Withhold " + target + " for 4 doses within 7 days";
const tablet = "Take 2 tablets at 11:40 for 2 days";

function views(text: string, options?: ParseOptions) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(d => JSON.parse(JSON.stringify(d)));
}

describe("coordinated clock positions on a measured withholding target", () => {
  it.each([warning, "Omit " + target, "Skip " + target + " for 7 days, maximum 1 dose per day",
    "Hold " + target + " for 7 days", "Withhold 1 puff in left nostril at 20:00 and 08:00 for 7 days",
    warning.replace("08:00 and 20:00", "06:40, 13:50 and 21:10")])("does not administer the object of %s", text => {
    for (const d of views(text)) {
      const c = importCanonicalCourse(d);
      expect(c.instruction).toBe(text);
      expect(c.stages.some(s => s.administrations.some(a => a.amounts?.length))).toBe(false);
      expect(nextDueDoses(d, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: d, ...query })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it("keeps both original Clock arguments on the same warning", () => {
    for (const d of views(warning)) {
      const c = importCanonicalCourse(d);
      const f = c.stages.flatMap(s => s.administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []))
        .find(a => a.predicate.semanticClass === "withhold-administration");
      expect(f?.args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "object", text: "1 drop" }),
        expect.objectContaining({ role: "time", normalized: "08:00:00" }),
        expect.objectContaining({ role: "time", normalized: "20:00:00" })]));
    }
  });

  it.each([tablet + ". " + warning, warning + ". " + tablet])("preserves the separate authorized tablets: %s", text => {
    for (const d of views(text)) {
      expect(nextDueDoses(d, query)).toEqual(["2026-12-04T11:40:00+00:00", "2026-12-05T11:40:00+00:00"]);
      expect(calculateTotalUnits({ dosage: d, ...query })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("uses the configured withholding authority rather than a verb spelling", () => {
    const text = warning.replace("Withhold", "Duturn");
    const definition = getMedicationInstructionAction("withhold-administration")!;
    const options = { instructionActionMap: { duturn: { ...definition, code: "clinic-duturn", display: "Duturn" } } };
    for (const d of views(text, options)) expect(nextDueDoses(d, query)).toEqual([]);
  });
});
